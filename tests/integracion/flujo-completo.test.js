// Usa la base <MYSQL_DATABASE>_pruebas (ver tests/preparar-integracion.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { conversacion, datosDelTurno, iniciarSimuladores, resultadosHerramientas } from './simuladores.js';

const sim = await iniciarSimuladores();
Object.assign(process.env, {
  OPENAI_BASE_URL: `${sim.url}/v1`,
  META_GRAPH_URL: sim.url,
  UMBRAL_SIMILITUD_FAQ: '0.1',
  UMBRAL_SIMILITUD_PRODUCTOS: '0.1',
  QDRANT_COLECCION_FAQ: 'faq_prueba',
  QDRANT_COLECCION_PRODUCTOS: 'productos_prueba',
  MAX_MENSAJES_CONTEXTO: '6',
  META_HOSTS_ADJUNTOS: '127.0.0.1',
});

const { SALUDO_INICIAL, FRASE_SIN_INFORMACION } = await import('../../src/dominio/respuestasFijas.js');
const { procesarMensaje } = await import('../../src/aplicacion/conversacionServicio.js');
const { pool } = await import('../../src/infraestructura/mysql/conexion.js');
const { crearApp } = await import('../../src/interfaces/http/app.js');
const { crearColaMensajes } = await import('../../src/infraestructura/cola/colaMensajes.js');
const { atenderTurno } = await import('../../src/interfaces/messenger/webhookControlador.js');
const cola = crearColaMensajes({ procesar: atenderTurno, esperaMs: 300 });

let servidor;
let base;

before(async () => {
  const ejecutar = promisify(execFile);
  await ejecutar(process.execPath, ['scripts/inicializar-db.js', '--reset'], { env: process.env });
  await ejecutar(process.execPath, ['scripts/indexar-vectores.js'], { env: process.env });
  servidor = crearApp({ messengerHabilitado: true, cola }).listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  servidor?.close();
  await cola.cerrar();
  await pool.end();
  await sim.cerrar();
});

const consultar = async (sql, params = []) => (await pool.query(sql, params))[0];

test('primer contacto: responde con el saludo exacto', async () => {
  sim.estado.guion.push(() => SALUDO_INICIAL);
  const r = await procesarMensaje({ canal: 'api', idExterno: 'cliente-saludo', texto: 'hola' });
  assert.deepEqual(r.respuestas, [SALUDO_INICIAL]);

  assert.match(datosDelTurno(sim.estado.peticionesModelo.at(-1)), /Primer contacto: sí/);
});

test('primer contacto con consulta: el sistema antepone el saludo', async () => {
  sim.estado.guion.push(() => 'Atendemos de lunes a sábado de 8:00 a.m. a 6:00 p.m.');
  const r = await procesarMensaje({ canal: 'api', idExterno: 'cliente-horario', texto: 'a qué hora abren?' });
  assert.equal(r.respuestas[0], SALUDO_INICIAL);
  assert.equal(r.respuestas.length, 2);
});

test('la búsqueda semántica encuentra la pregunta frecuente correcta', async () => {
  let resultados;
  sim.estado.guion.push(() => [{ name: 'buscar_informacion', args: { consulta: '¿Qué métodos de pago aceptan?' } }]);
  sim.estado.guion.push((peticion) => {
    resultados = resultadosHerramientas(peticion)[0].resultados;
    return 'Aceptamos transferencias, Yape y Plin.';
  });
  await procesarMensaje({ canal: 'api', idExterno: 'cliente-pagos', texto: 'como puedo pagar' });
  assert.match(resultados[0].respuesta, /Yape/);
});

test('pedido de varios productos: verifica stock, registra y descuenta en una transacción', async () => {
  const cliente = 'cliente-pedido';
  let ids = {};

  sim.estado.guion.push(() => [
    { name: 'buscar_productos', args: { consulta: 'cemento portland' } },
    { name: 'buscar_productos', args: { consulta: 'fierro corrugado' } },
  ]);
  sim.estado.guion.push((peticion) => {
    const [cemento, fierro] = resultadosHerramientas(peticion).map((r) => r.productos[0]);
    ids = { cemento: cemento.producto_id, fierro: fierro.producto_id };
    assert.match(cemento.nombre, /Cemento/);
    assert.match(fierro.nombre, /Fierro/);
    return [{ name: 'verificar_disponibilidad', args: { items: [{ producto_id: ids.cemento, cantidad: 2 }, { producto_id: ids.fierro, cantidad: 3 }] } }];
  });
  let resumen;
  sim.estado.guion.push((peticion) => {
    resumen = resultadosHerramientas(peticion).at(-1);
    return 'Total: S/ 153.00. ¿Me das tu nombre, celular y dirección?';
  });
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'quiero 2 cementos y 3 fierros' });
  assert.equal(resumen.total, 153);
  assert.equal(resumen.todo_disponible, true);

  let pedido;
  sim.estado.guion.push((peticion) => {
    assert.ok(peticion.input.some((m) => m.role === 'assistant' && /153/.test(m.content)));
    assert.match(datosDelTurno(peticion), new RegExp(`producto_id ${ids.cemento}: 2 x Cemento`));
    assert.match(datosDelTurno(peticion), /Total: S\/ 153\.00/);
    assert.match(datosDelTurno(peticion), new RegExp(`Productos ya encontrados[\\s\\S]*producto_id ${ids.fierro}: Fierro[^\\n]*Varilla de acero`));
    return [{
      name: 'registrar_pedido',
      args: {
        nombre_completo: 'Ana Torres', celular: '+51 987 654 321', direccion: 'Av. Túpac Amaru 210, Rímac',
        items: [{ producto_id: ids.cemento, cantidad: 2 }, { producto_id: ids.fierro, cantidad: 3 }], cliente_confirmo: true,
      },
    }];
  });
  sim.estado.guion.push((peticion) => {
    pedido = resultadosHerramientas(peticion)[0];
    assert.match(pedido.metodos_pago, /Yape/);
    return `Listo, tu pedido ${pedido.pedido.codigo_pedido} fue registrado.`;
  });
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'sí, confirmo. Ana Torres, 987654321, Av. Túpac Amaru 210, Rímac' });

  assert.equal(pedido.ok, true);
  assert.match(pedido.pedido.codigo_pedido, /^PED-\d{6}$/);
  const [fila] = await consultar('SELECT total, celular_contacto FROM pedidos WHERE codigo = ?', [pedido.pedido.codigo_pedido]);
  assert.equal(Number(fila.total), 153);
  assert.equal(fila.celular_contacto, '987654321');
  const stock = await consultar('SELECT id, stock FROM productos WHERE id IN (?, ?) ORDER BY id', [ids.cemento, ids.fierro]);
  assert.deepEqual(stock.map((s) => s.stock), [8, 7]);
  const [datosCliente] = await consultar("SELECT nombre, direccion FROM clientes WHERE id_externo = ?", [cliente]);
  assert.equal(datosCliente.nombre, 'Ana Torres');
  const auditoria = await consultar("SELECT contenido FROM mensajes WHERE rol = 'herramienta' AND contenido = 'registrar_pedido'");
  assert.equal(auditoria.length, 1);

  sim.estado.guion.push(() => '¿Usamos los mismos datos de entrega?');
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'quiero otro pedido' });
  const ultima = sim.estado.peticionesModelo.at(-1);
  assert.match(datosDelTurno(ultima), /nombre: Ana Torres/);
  assert.match(datosDelTurno(ultima), new RegExp(`Pedidos recientes del cliente[\\s\\S]*${pedido.pedido.codigo_pedido} \\(el último que hizo\\), pendiente, total S/ 153\\.00: 2 x Cemento[^\\n]*producto_id ${ids.cemento}`));
  assert.equal(conversacion(ultima).length, 1);
  const conversaciones = await consultar(
    "SELECT estado FROM conversaciones c JOIN clientes cl ON cl.id = c.cliente_id WHERE cl.id_externo = ? ORDER BY c.id",
    [cliente],
  );
  assert.deepEqual(conversaciones.map((c) => c.estado), ['cerrada', 'activa']);
});

test('postventa: consulta, modifica y cancela su pedido; reclamo como solicitud', async () => {
  const cliente = 'cliente-pedido';
  const [llave] = await consultar("SELECT id FROM productos WHERE sku = 'CIN-MET-5M'");
  const [cemento] = await consultar("SELECT id FROM productos WHERE sku = 'CEM-PORT-I-425'");
  const resultados = [];
  const guardar = (p) => { resultados.push(...resultadosHerramientas(p)); return 'ok'; };

  sim.estado.guion.push(() => [{ name: 'consultar_mis_pedidos', args: { codigo: null } }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: '¿cómo va mi pedido?' });
  const codigo = resultados[0].pedidos[0].codigo;
  assert.equal(resultados[0].pedidos.length, 1);
  assert.equal(resultados[0].pedidos[0].items.length, 2);
  assert.ok(resultados[0].pedidos[0].items.every((i) => Number.isInteger(i.producto_id)));

  resultados.length = 0;
  sim.estado.guion.push(() => [{ name: 'cancelar_pedido', args: { codigo, motivo: '', cliente_confirmo: true } }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: 'intruso', texto: 'cancela el pedido' });
  assert.equal(resultados[0].ok, false);

  const cambio = [{ producto_id: cemento.id, cantidad: 1 }, { producto_id: llave.id, cantidad: 2 }];
  resultados.length = 0;
  sim.estado.guion.push(() => [{ name: 'modificar_pedido', args: { codigo, items: cambio, cliente_confirmo: true } }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'mejor 1 cemento y 2 cintas' });
  assert.equal(resultados[0].ok, false);
  assert.match(resultados[0].error, /total/);

  sim.estado.guion.push(() => 'Quedaría 1 cemento y 2 cintas. Total: S/ 62.50. ¿Confirmas?');
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'muéstrame cómo queda' });
  resultados.length = 0;
  sim.estado.guion.push(() => [{
    name: 'modificar_pedido',
    args: { codigo, items: cambio, cliente_confirmo: true },
  }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'confirmo' });
  assert.equal(resultados[0].ok, true);
  assert.equal(resultados[0].pedido.total, 62.5);
  const stock = Object.fromEntries((await consultar('SELECT sku, stock FROM productos')).map((p) => [p.sku, p.stock]));
  assert.equal(stock['CEM-PORT-I-425'], 9);
  assert.equal(stock['FIE-CORR-12-9'], 10);
  assert.equal(stock['CIN-MET-5M'], 6);

  resultados.length = 0;
  const diezCementos = [{ producto_id: cemento.id, cantidad: 10 }];
  sim.estado.guion.push(() => [
    { name: 'verificar_disponibilidad', args: { items: diezCementos, codigo_pedido: codigo } },
    { name: 'verificar_disponibilidad', args: { items: diezCementos, codigo_pedido: null } },
  ], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'y si mejor son 10 cementos?' });
  assert.equal(resultados[0].todo_disponible, true);
  assert.equal(resultados[1].todo_disponible, false);

  sim.estado.guion.push(() => `¿Confirmas que cancelo el pedido ${codigo}?`);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'ya no lo quiero' });
  resultados.length = 0;
  sim.estado.guion.push(() => [{ name: 'cancelar_pedido', args: { codigo, motivo: 'ya no lo necesito', cliente_confirmo: true } }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'sí, cancélalo' });
  sim.estado.guion.push(() => [{ name: 'cancelar_pedido', args: { codigo, motivo: '', cliente_confirmo: true } }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'cancélalo otra vez' });
  assert.equal(resultados[0].ok, true);
  assert.equal(resultados[1].ok, false);
  const [{ total }] = await consultar("SELECT SUM(stock) AS total FROM productos WHERE sku IN ('CEM-PORT-I-425', 'CIN-MET-5M')");
  assert.equal(Number(total), 18);

  resultados.length = 0;
  sim.estado.guion.push(() => [{
    name: 'registrar_solicitud',
    args: { tipo: 'reclamo', codigo_pedido: codigo, descripcion: 'El cliente indica que lo llamaron tarde.' },
  }], guardar);
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'quiero hacer un reclamo' });
  assert.match(resultados[0].solicitud.codigo_solicitud, /^SOL-\d{6}$/);
});

test('búsqueda híbrida: encuentra por palabra exacta (marca) aunque no esté en la consulta semántica', async () => {
  const { buscarProductosPorPalabras } = await import('../../src/infraestructura/mysql/productosRepositorio.js');
  const [taladro] = await consultar("SELECT id FROM productos WHERE sku = 'TAL-PERC-12-710'");
  assert.deepEqual(await buscarProductosPorPalabras('¿tienen algo marca Truper?'), [taladro.id]);
  const [cinta] = await consultar("SELECT id FROM productos WHERE sku = 'CIN-MET-5M'");
  assert.deepEqual(await buscarProductosPorPalabras('una wincha'), [cinta.id]);
});

test('conversación larga: cada mensaje llega al modelo en el resumen o en el contexto', async () => {
  const cliente = 'cliente-largo';
  for (let i = 1; i <= 5; i++) {
    sim.estado.guion.push(() => `respuesta ${i}`);
    await procesarMensaje({ canal: 'api', idExterno: cliente, texto: `mensaje ${i}` });
  }
  await new Promise((r) => setTimeout(r, 200));
  const [conv] = await consultar(
    'SELECT resumen FROM conversaciones c JOIN clientes cl ON cl.id = c.cliente_id WHERE cl.id_externo = ?',
    [cliente],
  );
  assert.match(conv.resumen, /RESUMEN/);
  sim.estado.guion.push(() => 'ok');
  await procesarMensaje({ canal: 'api', idExterno: cliente, texto: 'mensaje 6' });
  const ultima = sim.estado.peticionesModelo.at(-1);
  assert.match(datosDelTurno(ultima), /Resumen de lo hablado antes: RESUMEN/);
  const enContexto = ultima.input.map((m) => m.content);
  const enResumen = sim.estado.resumenesPedidos.join('\n');
  for (let i = 1; i <= 6; i++) {
    assert.ok(enContexto.includes(`mensaje ${i}`) || enResumen.includes(`Cliente: mensaje ${i}`), `se perdió el mensaje ${i}`);
  }
  assert.ok(conversacion(ultima).length <= 7);
});

test('no registra pedidos sin stock suficiente ni sin confirmación', async () => {
  const [llave] = await consultar("SELECT id FROM productos WHERE sku = 'LLA-STI-14'");
  const resultados = [];
  const args = { nombre_completo: 'Luis Pérez', celular: '912345678', direccion: 'Jr. Lampa 123, Lima', items: [{ producto_id: llave.id, cantidad: 2 }] };
  sim.estado.guion.push(() => [
    { name: 'registrar_pedido', args: { ...args, cliente_confirmo: true } },
    { name: 'registrar_pedido', args: { ...args, items: [{ producto_id: llave.id, cantidad: 1 }], cliente_confirmo: false } },
  ]);
  sim.estado.guion.push((peticion) => {
    resultados.push(...resultadosHerramientas(peticion));
    return 'Solo tenemos 1 llave disponible.';
  });
  await procesarMensaje({ canal: 'api', idExterno: 'cliente-sin-stock', texto: 'quiero 2 llaves stillson' });

  assert.equal(resultados[0].ok, false);
  assert.match(resultados[0].error, /stock/i);
  assert.equal(resultados[1].ok, false);
  const [{ total }] = await consultar("SELECT COUNT(*) AS total FROM pedidos WHERE nombre_contacto = 'Luis Pérez'");
  assert.equal(Number(total), 0);
  const [{ stock }] = await consultar('SELECT stock FROM productos WHERE id = ?', [llave.id]);
  assert.equal(stock, 1);
});

test('si no hay información, anota la consulta con su herramienta y usa la frase indicada (sin duplicar)', async () => {
  sim.estado.guion.push(() => [{ name: 'registrar_consulta_pendiente', args: { pregunta: '¿Emiten factura electrónica?' } }]);
  sim.estado.guion.push(() => FRASE_SIN_INFORMACION);
  const { respuestas } = await procesarMensaje({ canal: 'api', idExterno: 'cliente-sin-info', texto: 'emiten factura electronica?' });
  assert.ok(respuestas.at(-1).includes(FRASE_SIN_INFORMACION));
  let pendientes = await consultar('SELECT pregunta FROM consultas_pendientes');
  assert.deepEqual(pendientes.map((p) => p.pregunta), ['¿Emiten factura electrónica?']);

  sim.estado.guion.push(() => 'Por ahora no cuento con la informacion que solicitas, pero la consultaré.');
  await procesarMensaje({ canal: 'api', idExterno: 'cliente-sin-info', texto: 'y hacen envios a provincia?' });
  pendientes = await consultar('SELECT pregunta FROM consultas_pendientes ORDER BY id');
  assert.deepEqual(pendientes.map((p) => p.pregunta), ['¿Emiten factura electrónica?', 'y hacen envios a provincia?']);
});

test('Messenger: si escribe mientras se prepara la respuesta, no se descarta nada y lo nuevo se responde en un segundo turno', async () => {
  const enviar = (mid, texto) => {
    const cuerpo = JSON.stringify({
      object: 'page',
      entry: [{ messaging: [{ sender: { id: 'PSID-APURADO' }, recipient: { id: 'PAGE' }, timestamp: Date.now(), message: { mid, text: texto } }] }],
    });
    const firma = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET).update(cuerpo).digest('hex');
    return fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': firma }, body: cuerpo });
  };
  const hasta = async (condicion) => {
    for (let i = 0; i < 200 && !condicion(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(condicion(), 'no llegó a tiempo');
  };
  const enviadosAntes = sim.estado.enviadosMessenger.length;
  const peticionesAntes = sim.estado.peticionesModelo.length;
  let segundoEnviado;
  sim.estado.guion.push(() => { segundoEnviado = enviar('apurado-2', 'cuánto cuesta la bolsa?'); return 'Sí, tenemos cemento.'; });
  let entrada;
  sim.estado.guion.push((peticion) => { entrada = conversacion(peticion); return 'Está a S/ 28.50.'; });
  await enviar('apurado-1', 'tienen cemento?');
  await hasta(() => entrada && sim.estado.enviadosMessenger.length >= enviadosAntes + 3);
  await segundoEnviado;

  assert.equal(sim.estado.peticionesModelo.length - peticionesAntes, 2);
  assert.equal(entrada.length, 3);
  assert.match(entrada[1].content, /Sí, tenemos cemento\./);
  assert.equal(entrada[2].content, 'cuánto cuesta la bolsa?');
  sim.estado.enviadosMessenger.splice(enviadosAntes);
});

test('Messenger: mensajes seguidos se agrupan en un turno, se responde por la Send API y se ignoran reenvíos', async () => {
  const enviar = (mid, texto) => {
    const cuerpo = JSON.stringify({
      object: 'page',
      entry: [{ messaging: [{ sender: { id: 'PSID-1' }, recipient: { id: 'PAGE' }, timestamp: Date.now(), message: { mid, text: texto } }] }],
    });
    const firma = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET).update(cuerpo).digest('hex');
    return fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': firma }, body: cuerpo });
  };
  const esperarEnvios = async (n) => {
    for (let i = 0; i < 100 && sim.estado.enviadosMessenger.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  };

  let entradaModelo;
  sim.estado.guion.push((peticion) => { entradaModelo = conversacion(peticion); return 'Sí, tenemos cemento a S/ 28.50.'; });
  const llamadasAntes = sim.estado.peticionesModelo.length;

  assert.equal((await enviar('mid.1', 'hola')).status, 200);
  assert.equal((await enviar('mid.2', 'quería saber')).status, 200);
  assert.equal((await enviar('mid.3', 'el precio del cemento')).status, 200);
  await esperarEnvios(2);

  assert.equal(sim.estado.peticionesModelo.length, llamadasAntes + 1);
  assert.deepEqual(entradaModelo.map((m) => m.content), ['hola', 'quería saber', 'el precio del cemento']);
  assert.deepEqual(sim.estado.enviadosMessenger.map((m) => m.message.text), [SALUDO_INICIAL, 'Sí, tenemos cemento a S/ 28.50.']);

  assert.equal((await enviar('mid.2', 'quería saber')).status, 200);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(sim.estado.peticionesModelo.length, llamadasAntes + 1);
  assert.equal(sim.estado.enviadosMessenger.length, 2);
});

test('Messenger: nota de voz + texto seguidos se transcriben y se responden en un solo turno', async () => {
  const enviar = (message) => {
    const cuerpo = JSON.stringify({
      object: 'page',
      entry: [{ messaging: [{ sender: { id: 'PSID-VOZ' }, recipient: { id: 'PAGE' }, timestamp: Date.now(), message }] }],
    });
    const firma = 'sha256=' + crypto.createHmac('sha256', process.env.META_APP_SECRET).update(cuerpo).digest('hex');
    return fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': firma }, body: cuerpo });
  };
  const audio = (mid, dicho, url = `${sim.url}/adjuntos/${encodeURIComponent(dicho)}`) =>
    enviar({ mid, attachments: [{ type: 'audio', payload: { url } }] });

  let entradaModelo;
  sim.estado.guion.push((peticion) => { entradaModelo = conversacion(peticion); return 'Claro, te ayudo con el cemento.'; });
  const enviadosAntes = sim.estado.enviadosMessenger.length;
  const llamadasAntes = sim.estado.peticionesModelo.length;

  await audio('mid.voz.1', 'hola buenas quiero cemento');
  await enviar({ mid: 'mid.voz.2', text: 'son 2 bolsas' });
  await audio('mid.voz.3', 'x', 'http://169.254.169.254/latest/meta-data');
  for (let i = 0; i < 100 && sim.estado.enviadosMessenger.length < enviadosAntes + 2; i++) await new Promise((r) => setTimeout(r, 50));

  assert.equal(sim.estado.peticionesModelo.length, llamadasAntes + 1);
  assert.equal(sim.estado.transcripciones, 1);
  assert.deepEqual(entradaModelo.map((m) => m.content), [
    '[Nota de voz transcrita] hola buenas quiero cemento',
    'son 2 bolsas',
    '[Nota de voz que no se pudo escuchar]',
  ]);
  assert.match(sim.estado.peticionesModelo.at(-1).instructions, /Nota de voz transcrita/);
});

test('la guarda de salida reemplaza respuestas con código antes de enviarlas', async () => {
  const { FRASE_FUERA_DE_ALCANCE } = await import('../../src/dominio/respuestasFijas.js');
  sim.estado.guion.push(() => 'Claro:\n```python\nprint(2 * 42.5)\n```');
  const r = await procesarMensaje({ canal: 'api', idExterno: 'cliente-codigo', texto: 'hazme un script en python' });
  assert.equal(r.respuestas.at(-1), FRASE_FUERA_DE_ALCANCE);
  const [ultimo] = await consultar(
    "SELECT m.contenido FROM mensajes m JOIN conversaciones c ON c.id = m.conversacion_id JOIN clientes cl ON cl.id = c.cliente_id WHERE cl.id_externo = 'cliente-codigo' AND m.rol = 'asistente' ORDER BY m.id DESC LIMIT 1",
  );
  assert.ok(ultimo.contenido.endsWith(FRASE_FUERA_DE_ALCANCE));
});

test('API REST: chat, historial y pedidos', async () => {
  const cabeceras = { 'content-type': 'application/json', 'x-api-key': process.env.API_KEY };
  sim.estado.guion.push(() => SALUDO_INICIAL);
  const chat = await fetch(`${base}/api/v1/chat`, { method: 'POST', headers: cabeceras, body: JSON.stringify({ usuario_id: 'web-1', mensaje: 'buenas' }) });
  assert.deepEqual(await chat.json(), { respuestas: [SALUDO_INICIAL] });

  const historial = await (await fetch(`${base}/api/v1/clientes/web-1/historial`, { headers: cabeceras })).json();
  assert.deepEqual(historial.mensajes.map((m) => m.rol), ['usuario', 'asistente']);

  const pedidos = await (await fetch(`${base}/api/v1/pedidos`, { headers: cabeceras })).json();
  assert.equal(pedidos.pedidos.length, 1);

  const pedir = async (ruta) => (await fetch(`${base}/api/v1/${ruta}`, { headers: cabeceras })).json();
  const primera = await pedir('productos?limite=4');
  const tercera = await pedir('productos?limite=4&pagina=3');
  assert.deepEqual(primera.paginacion, { pagina: 1, limite: 4, hay_mas: true });
  assert.deepEqual([tercera.productos.length, tercera.paginacion.hay_mas], [2, false]);
  assert.equal((await pedir('clientes/web-1/historial?limite=1')).mensajes[0].rol, 'asistente');
  for (const ruta of ['consultas-pendientes', 'solicitudes']) assert.equal((await pedir(ruta)).paginacion.limite, 50);
  const excesivo = await fetch(`${base}/api/v1/productos?limite=5000`, { headers: cabeceras });
  assert.equal(excesivo.status, 400);

  const salud = await (await fetch(`${base}/health`)).json();
  assert.equal(salud.estado, 'ok');
  assert.match(salud.cola, /: ok$/);
});
