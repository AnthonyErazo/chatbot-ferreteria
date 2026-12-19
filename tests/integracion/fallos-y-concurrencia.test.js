import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { conversacion, datosDelTurno, iniciarSimuladores, resultadosHerramientas } from './simuladores.js';

const sim = await iniciarSimuladores();
Object.assign(process.env, {
  OPENAI_BASE_URL: `${sim.url}/v1`,
  META_GRAPH_URL: sim.url,
  QDRANT_COLECCION_FAQ: 'faq_prueba',
  QDRANT_COLECCION_PRODUCTOS: 'productos_prueba',
});

const { procesarMensaje } = await import('../../src/aplicacion/conversacionServicio.js');
const { registrarPedido, cancelarPedido, consultarPedidos, modificarPedido, registrarSolicitud } = await import('../../src/aplicacion/pedidosServicio.js');
const { obtenerOCrearCliente } = await import('../../src/infraestructura/mysql/clientesRepositorio.js');
const { abrirConversacion } = await import('../../src/aplicacion/conversacionActiva.js');
const { pool } = await import('../../src/infraestructura/mysql/conexion.js');
const { crearColaMensajes } = await import('../../src/infraestructura/cola/colaMensajes.js');
const { atenderTurno } = await import('../../src/interfaces/messenger/webhookControlador.js');

const consultar = async (sql, params = []) => (await pool.query(sql, params))[0];
const escribir = (idExterno, texto) => procesarMensaje({ canal: 'api', idExterno, texto });
const entrega = { nombre_completo: 'Rosa Díaz', celular: '987654321', direccion: 'Av. Lima 123, Lima' };
let productos;

async function hasta(condicion, ms = 15_000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (await condicion()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail('no llegó a tiempo');
}

async function nuevoCliente(idExterno) {
  const { id } = await obtenerOCrearCliente('api', idExterno);
  return { clienteId: id, conversacionId: await abrirConversacion(id), nombre: 'Rosa Díaz', celular: '987654321', direccion: 'Av. Lima 123, Lima' };
}

before(async () => {
  await promisify(execFile)(process.execPath, ['scripts/inicializar-db.js', '--reset'], { env: process.env });
  await pool.query('UPDATE productos SET stock = 1000');
  productos = await consultar('SELECT id, precio FROM productos ORDER BY id LIMIT 4');
});

after(async () => {
  await pool.end();
  await sim.cerrar();
});

async function mostrarResumen(cliente) {
  const [p] = productos;
  sim.estado.guion.push(() => `Total: S/ ${p.precio.toFixed(2)}. ¿Confirmas?`);
  await escribir(cliente, 'quiero una bolsa');
  return { ...entrega, items: [{ producto_id: p.id, cantidad: 1 }], cliente_confirmo: true };
}

const pedidosDe = (cliente) =>
  consultar('SELECT p.codigo, p.estado FROM pedidos p JOIN clientes c ON c.id = p.cliente_id WHERE c.id_externo = ?', [cliente]);

test('si el modelo pide registrar dos veces en el mismo paso, se crea un solo pedido', async () => {
  const args = await mostrarResumen('doble');
  sim.estado.guion.push(() => [{ name: 'registrar_pedido', args }, { name: 'registrar_pedido', args }], () => 'Listo');
  await escribir('doble', 'confirmo');
  assert.equal((await pedidosDe('doble')).length, 1);
});

test('dar los datos de entrega no cuenta como confirmar el pedido', async () => {
  const { precio, id } = productos[0];
  const args = { ...entrega, items: [{ producto_id: id, cantidad: 1 }], cliente_confirmo: true };
  const registrar = () => [{ name: 'registrar_pedido', args }];
  const total = `Total: S/ ${precio.toFixed(2)}.`;

  sim.estado.guion.push(() => `${total} Pásame tu nombre, celular y dirección.`);
  await escribir('solo-datos', 'quiero una bolsa');
  sim.estado.guion.push(registrar, () => `${total} ¿Confirmas el pedido?`);
  await escribir('solo-datos', 'Luis Pérez, 912345678, Jr. Lampa 123, Lima');
  assert.equal((await pedidosDe('solo-datos')).length, 0);
  sim.estado.guion.push(registrar, () => 'Listo');
  await escribir('solo-datos', 'ya pues');
  assert.equal((await pedidosDe('solo-datos')).length, 1);
});

test('repetir el pedido no cuenta como confirmarlo', async () => {
  const args = await mostrarResumen('repite');
  const registrar = () => [{ name: 'registrar_pedido', args }];
  sim.estado.guion.push(registrar, () => `Total: S/ ${productos[0].precio.toFixed(2)}. ¿Confirmas el pedido?`);
  await escribir('repite', 'quiero una bolsa');
  assert.equal((await pedidosDe('repite')).length, 0);
  sim.estado.guion.push(registrar, () => 'Listo');
  await escribir('repite', 'sí');
  assert.equal((await pedidosDe('repite')).length, 1);
});

test('un resumen que Messenger rechazó no cuenta como visto: ni se registra el pedido ni el modelo lo recibe', async () => {
  const [{ id, precio }] = productos;
  const args = { ...entrega, items: [{ producto_id: id, cantidad: 1 }], cliente_confirmo: true };
  const resumen = `Total: S/ ${precio.toFixed(2)}. ¿Confirmas el pedido?`;
  const escribirPorMessenger = (mid, texto) => atenderTurno('PSID-BLOQUEO', [{ mid, texto }]);
  const registrar = () => [{ name: 'registrar_pedido', args }];

  sim.estado.guion.push(() => resumen);
  Object.assign(sim.estado, { fallosEnvio: 1, codigoFallo: 10 });
  await assert.rejects(escribirPorMessenger('bloqueo-1', 'quiero una bolsa'));

  let error;
  sim.estado.guion.push(registrar, (p) => {
    error = resultadosHerramientas(p)[0].error;
    assert.ok(!conversacion(p).some((m) => m.role === 'assistant'));
    return resumen;
  });
  await escribirPorMessenger('bloqueo-2', 'sí, quiero una bolsa');
  assert.match(error, /no vio el total/);
  assert.equal((await pedidosDe('PSID-BLOQUEO')).length, 0);

  sim.estado.guion.push(registrar, () => 'Listo');
  await escribirPorMessenger('bloqueo-3', 'sí');
  assert.equal((await pedidosDe('PSID-BLOQUEO')).length, 1);
});

const dejarPasar = (cliente, dias) =>
  consultar('UPDATE conversaciones v JOIN clientes c ON c.id = v.cliente_id SET v.ultima_actividad = v.ultima_actividad - INTERVAL ? DAY WHERE c.id_externo = ?', [dias, cliente]);

async function armarPedido(cliente) {
  const items = [{ producto_id: productos[0].id, cantidad: 2 }];
  sim.estado.guion.push(() => [{ name: 'verificar_disponibilidad', args: { items, codigo_pedido: null } }], () => 'Quedaría así. ¿Confirmas?');
  await escribir(cliente, 'quiero dos bolsas');
  return { ...entrega, items, cliente_confirmo: true };
}

test('al día siguiente retoma el pedido sin confirmar, con el precio actual', async () => {
  const { id, precio } = productos[0];
  const args = await armarPedido('retoma');
  await dejarPasar('retoma', 1);
  await consultar('UPDATE productos SET precio = precio + 1 WHERE id = ?', [id]);
  try {
    const total = `S/ ${((precio + 1) * 2).toFixed(2)}`;
    let resultado;
    sim.estado.guion.push(() => [{ name: 'registrar_pedido', args }], (p) => { resultado = resultadosHerramientas(p)[0]; return `Total: ${total}. ¿Confirmas?`; });
    await escribir('retoma', 'ya, confirmo');
    const datos = datosDelTurno(sim.estado.peticionesModelo.at(-1));
    assert.match(datos, /Conversación anterior, quedó sin terminar\.[^\n]*Cliente: quiero dos bolsas/);
    assert.ok(datos.includes(`Total: ${total}`));
    assert.match(resultado.error, /no vio el total/);
    sim.estado.guion.push(() => [{ name: 'registrar_pedido', args }], () => 'Listo');
    await escribir('retoma', 'sí');
    assert.equal((await pedidosDe('retoma')).length, 1);
  } finally {
    await consultar('UPDATE productos SET precio = ? WHERE id = ?', [precio, id]);
  }

  sim.estado.guion.push(() => 'Hola de nuevo');
  await escribir('retoma', 'hola');
  const despues = datosDelTurno(sim.estado.peticionesModelo.at(-1));
  assert.match(despues, /terminó con un pedido registrado/);
  assert.match(despues, /Pedido en curso: ninguno/);
});

test('pasados los días de arrastre no retoma nada', async () => {
  await armarPedido('olvida');
  await dejarPasar('olvida', 8);
  sim.estado.guion.push(() => 'Hola');
  await escribir('olvida', 'hola');
  const datos = datosDelTurno(sim.estado.peticionesModelo.at(-1));
  assert.match(datos, /Resumen de lo hablado antes: ninguno/);
  assert.match(datos, /Pedido en curso: ninguno/);
});

test('si OpenAI falla después de registrar, el cliente recibe su código y no se duplica el pedido', async () => {
  const args = await mostrarResumen('corte');
  sim.estado.guion.push(() => [{ name: 'registrar_pedido', args }], () => ({ estadoHttp: 400 }));
  const { respuestas } = await escribir('corte', 'confirmo');
  const [pedido] = await pedidosDe('corte');
  assert.ok(respuestas.at(-1).includes(pedido.codigo), respuestas.at(-1));
  const [{ estado }] = await consultar(
    'SELECT v.estado FROM conversaciones v JOIN clientes c ON c.id = v.cliente_id WHERE c.id_externo = ?', ['corte']);
  assert.equal(estado, 'cerrada');
});

test('no cancela si antes no se le preguntó al cliente por ese pedido', async () => {
  const datos = await nuevoCliente('cancela');
  const { codigo_pedido: codigo } = await registrarPedido({ ...datos, items: [{ producto_id: productos[0].id, cantidad: 1 }] });
  const resultados = [];
  const cancelar = () => [{ name: 'cancelar_pedido', args: { codigo, motivo: '', cliente_confirmo: true } }];
  const guardar = (texto) => (p) => { resultados.push(resultadosHerramientas(p).at(-1)); return texto; };

  sim.estado.guion.push(cancelar, guardar(`¿Quieres pagar tu pedido ${codigo} o anularlo?`));
  await escribir('cancela', 'quiero cancelar mi pedido');
  assert.equal(resultados[0].ok, false);
  sim.estado.guion.push(cancelar, guardar(`¿Confirmas que anulo el pedido ${codigo}?`));
  await escribir('cancela', 'sí');
  assert.equal(resultados[1].ok, false);
  sim.estado.guion.push(cancelar, guardar('Anulado'));
  await escribir('cancela', 'sí, anúlalo');
  assert.equal(resultados[2].ok, true);
});

test('la misma solicitud repetida en un turno se registra una sola vez', async () => {
  const args = { tipo: 'reclamo', codigo_pedido: null, descripcion: 'La brocha vino rota.' };
  sim.estado.guion.push(() => [{ name: 'registrar_solicitud', args }, { name: 'registrar_solicitud', args }], () => 'Anotado');
  await escribir('reclamo', 'la brocha vino rota');
  const [{ n }] = await consultar(
    'SELECT COUNT(*) n FROM solicitudes s JOIN clientes c ON c.id = s.cliente_id WHERE c.id_externo = ?', ['reclamo']);
  assert.equal(n, 1);
});

test('lo que el cliente agrega a un reclamo sin código va a la misma solicitud', async () => {
  const datos = await nuevoCliente('reclamo-sin-codigo');
  const { codigo_pedido: codigo } = await registrarPedido({ ...datos, items: [{ producto_id: productos[0].id, cantidad: 1 }] });
  const reclamar = (codigo_pedido, descripcion) => () => [{ name: 'registrar_solicitud', args: { tipo: 'reclamo', codigo_pedido, descripcion } }];
  for (const [pedido, texto] of [[null, 'El cemento llegó duro.'], [null, 'Dice que es una estafa.'], [codigo, 'Es de su pedido.']]) {
    sim.estado.guion.push(reclamar(pedido, texto), () => 'Anotado');
    await escribir('reclamo-sin-codigo', texto);
  }
  const filas = await consultar('SELECT descripcion, pedido_id FROM solicitudes WHERE cliente_id = ?', [datos.clienteId]);
  assert.equal(filas.length, 1);
  assert.ok(filas[0].pedido_id);
  assert.match(filas[0].descripcion, /duro[\s\S]*estafa[\s\S]*pedido/);
});

test('lo más barato y lo más caro salen del catálogo completo', async () => {
  const precios = (await consultar('SELECT precio FROM productos WHERE activo = 1 AND stock > 0')).map((p) => p.precio);
  const primero = async (orden) => {
    let r;
    sim.estado.guion.push(() => [{ name: 'buscar_productos', args: { consulta: null, orden } }], (p) => { r = resultadosHerramientas(p).at(-1); return 'ok'; });
    await escribir('precios', 'qué es lo más barato y lo más caro');
    return r.productos[0].precio;
  };
  assert.equal(await primero('menor_precio'), Math.min(...precios));
  assert.equal(await primero('mayor_precio'), Math.max(...precios));
});

test('un proyecto recibe lo que hay y solo lo que falta de verdad', async () => {
  let r;
  const args = { materiales: ['cemento', 'piedra chancada'], medir: 'cinta métrica', perforar: null, unir: null, ajustar: null, proteger: null, acabado: null };
  sim.estado.guion.push(() => [{ name: 'buscar_para_proyecto', args }], (p) => { r = resultadosHerramientas(p).at(-1); return 'ok'; });
  await escribir('proyecto', 'quiero hacer el piso de mi patio');
  assert.match(r.productos[0].nombre, /Cemento/);
  assert.ok(r.productos.some((p) => p.nombre.startsWith('Cinta')));
  assert.deepEqual(r.no_encontrado, ['piedra chancada']);
});

test('un segundo reclamo del mismo pedido se suma a la solicitud abierta y el modelo ve lo ya hecho', async () => {
  const datos = await nuevoCliente('reclamo-pedido');
  const { codigo_pedido: codigo } = await registrarPedido({ ...datos, items: [{ producto_id: productos[0].id, cantidad: 1 }] });
  const reclamar = (descripcion) => () => [{ name: 'registrar_solicitud', args: { tipo: 'reclamo', codigo_pedido: codigo, descripcion } }];
  sim.estado.guion.push(reclamar('Nadie lo llamó.'), () => 'Anotado');
  await escribir('reclamo-pedido', 'nadie me llamó');
  sim.estado.guion.push(reclamar('Pide que lo llamen hoy.'), () => 'Anotado');
  await escribir('reclamo-pedido', 'y mi reclamo?');

  const filas = await consultar('SELECT codigo, descripcion FROM solicitudes WHERE cliente_id = ?', [datos.clienteId]);
  assert.equal(filas.length, 1);
  assert.match(filas[0].descripcion, /Nadie lo llamó[\s\S]*Pide que lo llamen hoy/);
  const peticion = sim.estado.peticionesModelo.at(-1);
  const mensajes = conversacion(peticion);
  assert.match(datosDelTurno(peticion), new RegExp(`Solicitudes abiertas del cliente[\\s\\S]*${filas[0].codigo}, reclamo del pedido ${codigo}`));
  assert.deepEqual(mensajes.slice(0, 3).map((m) => m.role), ['user', 'developer', 'assistant']);
  assert.match(mensajes[1].content, new RegExp(`Operación completada.*${filas[0].codigo}`));
});

test('un cambio de un pedido no se puede registrar como pedido nuevo', async () => {
  const datos = await nuevoCliente('cambio');
  const [a, b] = productos;
  const { codigo_pedido: codigo } = await registrarPedido({ ...datos, items: [{ producto_id: a.id, cantidad: 1 }] });
  const items = [{ producto_id: a.id, cantidad: 1 }, { producto_id: b.id, cantidad: 1 }];
  const resultados = [];
  const guardar = (texto) => (p) => { resultados.push(resultadosHerramientas(p).at(-1)); return texto; };
  const total = `S/ ${(a.precio + b.precio).toFixed(2)}`;

  sim.estado.guion.push(() => [{ name: 'verificar_disponibilidad', args: { items, codigo_pedido: null } }], guardar('un momento'));
  await escribir('cambio', 'ponle otro producto a mi pedido');
  assert.match(resultados[0].nota, new RegExp(codigo));

  sim.estado.guion.push(() => [{ name: 'verificar_disponibilidad', args: { items, codigo_pedido: codigo } }], guardar(`Total: ${total}. ¿Confirmas?`));
  await escribir('cambio', 'sí, a ese');
  sim.estado.guion.push(
    () => [{ name: 'registrar_pedido', args: { ...entrega, items, cliente_confirmo: true } }],
    (p) => { guardar('')(p); return [{ name: 'modificar_pedido', args: { codigo, items, cliente_confirmo: true } }]; },
    guardar(`Listo, quedó en ${total}`),
  );
  const { respuestas } = await escribir('cambio', 'confirmo');
  assert.equal(resultados[2].ok, false);
  assert.equal(resultados[3].ok, true);
  assert.equal(respuestas.at(-1), `Listo, quedó en ${total}`);
  assert.equal((await pedidosDe('cambio')).length, 1);
});

test('el historial trae los cinco últimos pedidos, el primero y el conteo de todos', async () => {
  const datos = await nuevoCliente('historial');
  const codigos = [];
  for (let cantidad = 1; cantidad <= 7; cantidad++) {
    codigos.push((await registrarPedido({ ...datos, items: [{ producto_id: productos[0].id, cantidad }] })).codigo_pedido);
  }
  for (const i of [0, 1, 4]) await cancelarPedido({ clienteId: datos.clienteId, codigo: codigos[i], motivo: '' });
  let historial;
  sim.estado.guion.push(
    () => [{ name: 'consultar_mis_pedidos', args: { codigo: null } }],
    (p) => { historial = resultadosHerramientas(p)[0]; return 'Estos son'; },
  );
  await escribir('historial', 'mi historial');
  assert.deepEqual(historial.pedidos.map((p) => p.codigo), codigos.slice(-5));
  assert.deepEqual(historial.conteo, { total: 7, por_estado: { pendiente: 4, cancelado: 3 } });
  assert.equal(historial.primer_pedido.codigo, codigos[0]);
  assert.match(historial.nota, /Tienes 7 pedidos, estos son los 5 últimos/);
  assert.equal(historial.pedidos.at(-1).es_el_ultimo_que_hizo, true);
  assert.match(datosDelTurno(sim.estado.peticionesModelo.at(-1)), /solo 3 de los 7 que hizo/);

  const [antiguo] = await consultarPedidos({ clienteId: datos.clienteId, codigo: codigos[0] });
  assert.equal(antiguo.codigo, codigos[0]);
});

test('diez clientes compran a la vez la última unidad: solo uno la consigue', async () => {
  const { id } = productos[3];
  await consultar('UPDATE productos SET stock = 1 WHERE id = ?', [id]);
  const datos = await Promise.all(Array.from({ length: 10 }, (_, i) => nuevoCliente(`ultima-${i}`)));
  const r = await Promise.allSettled(datos.map((d) => registrarPedido({ ...d, items: [{ producto_id: id, cantidad: 1 }] })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.ok(r.filter((x) => x.status === 'rejected').every((x) => x.reason.name === 'ErrorNegocio'));
  assert.equal((await consultar('SELECT stock FROM productos WHERE id = ?', [id]))[0].stock, 0);
});

test('dos cancelaciones simultáneas devuelven el stock una sola vez', async () => {
  const { id } = productos[0];
  const stock = async () => (await consultar('SELECT stock FROM productos WHERE id = ?', [id]))[0].stock;
  const antes = await stock();
  const datos = await nuevoCliente('doble-cancelacion');
  const { codigo_pedido: codigo } = await registrarPedido({ ...datos, items: [{ producto_id: id, cantidad: 5 }] });
  const r = await Promise.allSettled([1, 2].map(() => cancelarPedido({ clienteId: datos.clienteId, codigo, motivo: '' })));
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(await stock(), antes);
});

test('registros, cambios y cancelaciones simultáneos no fallan ni descuadran el stock', async () => {
  const [a, b, c] = productos.map((p) => p.id);
  const suma = async () => Number((await consultar('SELECT SUM(stock) s FROM productos WHERE id IN (?)', [[a, b, c]]))[0].s);
  const antes = await suma();
  const ordenes = [[a, b, c], [c, b, a], [b, a, c], [c, a, b]];
  const datos = await Promise.all(Array.from({ length: 24 }, (_, i) => nuevoCliente(`cruce-${i}`)));
  const r = await Promise.allSettled(datos.map(async (d, i) => {
    const items = (orden) => orden.map((producto_id) => ({ producto_id, cantidad: 1 }));
    const { codigo_pedido: codigo } = await registrarPedido({ ...d, items: items(ordenes[i % 4]) });
    await modificarPedido({ clienteId: d.clienteId, codigo, items: items(ordenes[(i + 1) % 4].slice(0, 2)) });
    await cancelarPedido({ clienteId: d.clienteId, codigo, motivo: '' });
  }));
  assert.deepEqual(r.filter((x) => x.status === 'rejected').map((x) => x.reason.message), []);
  assert.equal(await suma(), antes);
});

test('si Messenger no acepta el envío, el reintento entrega la misma respuesta sin volver a llamar al modelo', { skip: !process.env.REDIS_URL }, async () => {
  const cola = crearColaMensajes({ procesar: atenderTurno, esperaMs: 100 });
  try {
    const llamadas = sim.estado.peticionesModelo.length;
    sim.estado.guion.push(() => 'Sí, tenemos cemento.');
    Object.assign(sim.estado, { fallosEnvio: 1, codigoFallo: null });
    await cola.agregar({ psid: 'PSID-REENVIO', mid: 'reenvio-1', texto: 'tienen cemento?' });
    await hasta(() => sim.estado.enviadosMessenger.some((m) => m.recipient.id === 'PSID-REENVIO'), 6000);
    assert.match(sim.estado.enviadosMessenger.at(-1).message.text, /tenemos cemento/);
    assert.equal(sim.estado.peticionesModelo.length, llamadas + 1);

    sim.estado.guion.push((p) => `Antes dije: ${conversacion(p).find((m) => m.role === 'assistant').content}`);
    await cola.agregar({ psid: 'PSID-REENVIO', mid: 'reenvio-2', texto: 'qué dijiste?' });
    await hasta(() => /Antes dije: [^]*cemento/.test(sim.estado.enviadosMessenger.at(-1).message.text));
  } finally {
    await cola.cerrar();
  }
});

test('si Meta restringe la página, no se insiste y el siguiente mensaje se atiende', { skip: !process.env.REDIS_URL }, async () => {
  const cola = crearColaMensajes({ procesar: atenderTurno, esperaMs: 100 });
  try {
    sim.estado.guion.push(() => 'Sí, tenemos clavos.');
    Object.assign(sim.estado, { fallosEnvio: 5, codigoFallo: 10 });
    await cola.agregar({ psid: 'PSID-RESTRINGIDO', mid: 'restringido-1', texto: 'tienen clavos?' });
    await hasta(() => sim.estado.fallosEnvio < 5);
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal(sim.estado.fallosEnvio, 4);

    sim.estado.fallosEnvio = 0;
    sim.estado.guion.push(() => 'Hola de nuevo');
    await cola.agregar({ psid: 'PSID-RESTRINGIDO', mid: 'restringido-2', texto: 'hola?' });
    await hasta(() => sim.estado.enviadosMessenger.some((m) => m.recipient.id === 'PSID-RESTRINGIDO'));
    assert.deepEqual(sim.estado.enviadosMessenger.filter((m) => m.recipient.id === 'PSID-RESTRINGIDO').map((m) => m.message.text), ['Hola de nuevo']);
  } finally {
    await cola.cerrar();
  }
});

test('una queja sin código de pedido no abre dos solicitudes el mismo día', async () => {
  const { id: clienteId } = await obtenerOCrearCliente('api', 'queja-doble');
  const pedir = (tipo) => registrarSolicitud({ clienteId, tipo, codigoPedido: null, descripcion: `Cementos duros (${tipo})` });
  const devolucion = await pedir('devolucion');
  assert.equal((await pedir('reclamo')).codigo_solicitud, devolucion.codigo_solicitud);
  assert.notEqual((await pedir('cambio')).codigo_solicitud, devolucion.codigo_solicitud);
});

test('si el proceso se corta a mitad de un turno, los mensajes no se pierden', { skip: !process.env.REDIS_URL }, async () => {
  const guion = `
    const { crearColaMensajes } = await import('./src/infraestructura/cola/colaMensajes.js');
    const cola = crearColaMensajes({ esperaMs: 50, procesar: async () => process.exit(1) });
    await cola.agregar({ psid: 'PSID-CORTE', mid: 'corte-1', texto: 'hola, tienen clavos?' });`;
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', guion], { env: process.env }).catch(() => {});
  sim.estado.guion.push((p) => `Leí: ${conversacion(p).at(-1).content}`);
  const cola = crearColaMensajes({ procesar: atenderTurno, esperaMs: 100 });
  try {
    await hasta(() => sim.estado.enviadosMessenger.some((m) => /tienen clavos/.test(m.message.text)), 50_000);
  } finally {
    await cola.cerrar();
  }
});
