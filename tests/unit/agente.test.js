import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ejecutarAgente } from '../../src/aplicacion/agente/agente.js';
import { validarArgumentos } from '../../src/aplicacion/agente/herramientas/index.js';
import { aplicarSaludoInicial, contieneFraseSinInformacion } from '../../src/aplicacion/respuestas.js';
import { describirTurno } from '../../src/aplicacion/agente/prompt.js';
import { FRASE_SIN_INFORMACION, SALUDO_INICIAL } from '../../src/dominio/respuestasFijas.js';

function openaiFalso(guion) {
  const peticiones = [];
  return {
    peticiones,
    responses: {
      create: async (peticion) => {
        peticiones.push(structuredClone(peticion));
        return guion.shift();
      },
    },
  };
}

const llamada = (name, args, call_id) => ({ type: 'function_call', id: `fc_${call_id}`, call_id, name, arguments: JSON.stringify(args) });
const texto = (t) => ({ output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: t }] }], output_text: t });

test('el agente ejecuta las herramientas que pide el modelo y devuelve el texto final', async () => {
  const openai = openaiFalso([
    { output: [llamada('buscar_productos', { consulta: 'cemento' }, 'c1'), llamada('buscar_informacion', { consulta: '¿horario?' }, 'c2')] },
    texto('Sí, tenemos cemento a S/ 28.50.'),
  ]);
  const usadas = [];
  const ejecutores = {
    buscar_productos: async (a) => { usadas.push(['buscar_productos', a]); return { productos: [{ producto_id: 1 }] }; },
    buscar_informacion: async (a) => { usadas.push(['buscar_informacion', a]); return { resultados: [] }; },
  };

  const r = await ejecutarAgente({ openai, modelo: 'm', instrucciones: 'i', datosTurno: 'datos', historial: [{ rol: 'usuario', contenido: 'cemento?' }], ejecutores });

  assert.equal(r.texto, 'Sí, tenemos cemento a S/ 28.50.');
  assert.equal(r.pasos, 2);
  assert.equal(usadas.length, 2);
  const salidas = openai.peticiones[1].input.filter((i) => i.type === 'function_call_output');
  assert.deepEqual(salidas.map((s) => s.call_id), ['c1', 'c2']);
  assert.equal(openai.peticiones[1].input.filter((i) => i.type === 'function_call').length, 2);
});

test('los datos del turno van después del primer mensaje y no tocan las instrucciones', async () => {
  const openai = openaiFalso([texto('ok')]);
  const historial = [{ rol: 'usuario', contenido: 'hola' }, { rol: 'asistente', contenido: 'Hola' }, { rol: 'usuario', contenido: 'cemento?' }, { rol: 'usuario', contenido: 'y clavos' }];
  await ejecutarAgente({ openai, modelo: 'm', instrucciones: 'i', datosTurno: 'datos', indicacion: 'pregunta', historial, ejecutores: {} });
  const [{ instructions, input }] = openai.peticiones;
  assert.equal(instructions, 'i');
  assert.deepEqual(input.map((m) => m.content), ['hola', 'datos', 'Hola', 'cemento?', 'y clavos', 'Indicación para su último mensaje: pregunta']);
});

test('los argumentos inválidos no llegan al ejecutor y el modelo recibe el error', async () => {
  const openai = openaiFalso([
    { output: [llamada('verificar_disponibilidad', { items: [{ producto_id: 1, cantidad: -3 }] }, 'c1')] },
    texto('¿Cuántas unidades necesitas?'),
  ]);
  let ejecutado = false;
  const r = await ejecutarAgente({
    openai, modelo: 'm', instrucciones: 'i', datosTurno: 'datos', historial: [],
    ejecutores: { verificar_disponibilidad: async () => { ejecutado = true; } },
  });
  assert.equal(ejecutado, false);
  assert.match(JSON.stringify(r.llamadas[0].resultado), /Argumentos inválidos/);
});

test('en el último paso se fuerza una respuesta de texto (sin bucles infinitos)', async () => {
  const guion = [
    { output: [llamada('buscar_informacion', { consulta: 'abc' }, 'c1')] },
    { output: [llamada('buscar_informacion', { consulta: 'abc' }, 'c2')] },
    texto('Respuesta final'),
  ];
  const openai = openaiFalso(guion);
  const r = await ejecutarAgente({
    openai, modelo: 'm', instrucciones: 'i', datosTurno: 'datos', historial: [], maxPasos: 3,
    ejecutores: { buscar_informacion: async () => ({ resultados: [] }) },
  });
  assert.equal(openai.peticiones[2].tool_choice, 'none');
  assert.equal(r.texto, 'Respuesta final');
});

test('el razonamiento sin cifrar no se reenvía (store:false)', async () => {
  const openai = openaiFalso([
    { output: [{ type: 'reasoning', id: 'rs_1', summary: [] }, llamada('buscar_informacion', { consulta: 'pagos' }, 'c1')] },
    texto('ok'),
  ]);
  await ejecutarAgente({
    openai, modelo: 'm', instrucciones: 'i', datosTurno: 'datos', historial: [],
    ejecutores: { buscar_informacion: async () => ({ resultados: [] }) },
  });
  assert.ok(openai.peticiones[1].input.every((i) => i.type !== 'reasoning'));
});

test('validarArgumentos rechaza herramientas desconocidas', () => {
  assert.equal(validarArgumentos('borrar_todo', {}).ok, false);
  assert.equal(validarArgumentos('buscar_productos', { consulta: 'taladro' }).ok, true);
});

test('el saludo inicial se agrega solo en el primer contacto', () => {
  assert.deepEqual(aplicarSaludoInicial(SALUDO_INICIAL, true), [SALUDO_INICIAL]);
  assert.deepEqual(aplicarSaludoInicial('Sí, tenemos cemento.', true), [SALUDO_INICIAL, 'Sí, tenemos cemento.']);
  assert.deepEqual(aplicarSaludoInicial('Sí, tenemos cemento.', false), ['Sí, tenemos cemento.']);
});

test('no se saluda dos veces cuando el modelo también empieza con "Hola"', () => {
  assert.deepEqual(aplicarSaludoInicial('Hola, tenemos cemento a S/ 28.50.', true), [SALUDO_INICIAL, 'Tenemos cemento a S/ 28.50.']);
  assert.deepEqual(aplicarSaludoInicial('¡Hola! ', true), [SALUDO_INICIAL]);
  assert.deepEqual(aplicarSaludoInicial('Holanda no es un producto.', true), [SALUDO_INICIAL, 'Holanda no es un producto.']);
});

test('la frase de "sin información" se reconoce aunque cambien tildes o signos', () => {
  assert.equal(contieneFraseSinInformacion(FRASE_SIN_INFORMACION), true);
  assert.equal(contieneFraseSinInformacion('Por ahora no cuento con la informacion que solicitas; la consultaré.'), true);
  assert.equal(contieneFraseSinInformacion('Sí, tenemos cemento.'), false);
});

test('el pedido en curso llega en los datos del turno con sus producto_id', () => {
  const pedidoEnCurso = {
    lineas: [{ producto_id: 7, nombre: 'Cemento', cantidad_solicitada: 2, precio_unitario: 28.5, subtotal: 57, disponible: true }],
    total: 57,
    todo_disponible: true,
  };
  const base = { ahora: 'hoy', primerContacto: false, cliente: {} };
  assert.match(describirTurno({ ...base, pedidoEnCurso }), /producto_id 7: 2 x Cemento .*S\/ 57\.00[\s\S]*Total: S\/ 57\.00/);
  assert.match(describirTurno(base), /Pedido en curso: ninguno/);
  assert.match(describirTurno(base), /Pedidos recientes del cliente \(estado actual, del más antiguo al más nuevo\): ninguno/);
  const pedidosRecientes = [{ codigo: 'PED-000002', estado: 'pendiente', total: 15.8, items: [{ producto_id: 4, nombre: 'Foco LED', cantidad: 2 }] }];
  assert.match(describirTurno({ ...base, pedidosRecientes }), /PED-000002 \(el último que hizo\), pendiente, total S\/ 15\.80: 2 x Foco LED \(producto_id 4\)/);
  const anterior = { ...pedidosRecientes[0], codigo: 'PED-000001' };
  assert.match(describirTurno({ ...base, pedidosRecientes: [...pedidosRecientes, anterior] }), /PED-000001, pendiente[\s\S]*PED-000002 \(el último que hizo\)/);
  const productosVistos = [{ producto_id: 3, nombre: 'Clavo de acero', precio: 9.9, descripcion: 'Clavos para carpintería.' }];
  assert.match(describirTurno({ ...base, productosVistos }), /producto_id 3: Clavo de acero \(S\/ 9\.90\)\. Clavos para carpintería\./);
});

test('registrar_consulta_pendiente valida la pregunta', () => {
  assert.equal(validarArgumentos('registrar_consulta_pendiente', { pregunta: '¿Emiten factura?' }).ok, true);
  assert.equal(validarArgumentos('registrar_consulta_pendiente', { pregunta: '' }).ok, false);
});

test('un producto se reconoce por su nombre, en plural, sin tildes o con su sinónimo', async () => {
  const { nombraElProducto } = await import('../../src/dominio/producto.js');
  for (const consulta of ['cinta metrica', 'wincha de 5 metros', 'Cintas']) assert.ok(nombraElProducto(consulta, 'Cinta Métrica de 5 metros'), consulta);
  assert.ok(nombraElProducto('guantes de trabajo', 'Guantes de Seguridad de Nitrilo (par)'));
  assert.equal(nombraElProducto('sellador para tubo de fierro', 'Fierro Corrugado 1/2"'), false);
  assert.equal(nombraElProducto('broca para concreto', 'Taladro Percutor 1/2"'), false);
});

test('no se aceptan fracciones de un producto ni búsquedas vacías', () => {
  const verificar = (cantidad) => validarArgumentos('verificar_disponibilidad', { items: [{ producto_id: 2, cantidad }], codigo_pedido: null });
  assert.match(verificar(0.5).error, /no vendemos fracciones/);
  assert.equal(verificar(6).ok, true);
  assert.equal(validarArgumentos('buscar_productos', { consulta: null, orden: 'parecido' }).ok, false);
  assert.equal(validarArgumentos('buscar_productos', { consulta: null, orden: 'menor_precio' }).ok, true);
});

test('si falta el número para pagar se usa la frase obligatoria', async () => {
  const { asegurarFraseSinInformacion: asegurar } = await import('../../src/aplicacion/respuestas.js');
  assert.equal(
    asegurar('El total es S/ 8.50. Aceptamos Yape y Plin, pero no tengo aquí los datos de destino, consultaré y te responderé. 😊'),
    `El total es S/ 8.50. Aceptamos Yape y Plin. ${FRASE_SIN_INFORMACION}`,
  );
  for (const igual of [
    `Aceptamos Yape. ${FRASE_SIN_INFORMACION}`,
    'Para el pago con Yape todavía no tengo tu número de celular, ¿me lo pasas?',
    'Puedes pagar por Yape, Plin o transferencia 😊',
  ]) assert.equal(asegurar(igual), igual);
});

test('"cancelar" se interpreta por las palabras del mensaje', async () => {
  const { indicacionDelTurno } = await import('../../src/aplicacion/agente/intencion.js');
  const metodosPago = 'Aceptamos transferencias, Yape y Plin.';
  const ver = (texto, estado = 'pendiente', metodos = metodosPago) => indicacionDelTurno(texto, { metodosPago: metodos, pedidosRecientes: [{ estado }] });
  for (const t of ['listo cancelo con plin entonces', 'o sea pagarlo', 'quiero cancelar mi pedido con yape']) assert.match(ver(t), /^Quiere pagar/, t);
  for (const t of ['cancela mi pedido', 'ya no lo quiero, cancélalo']) assert.match(ver(t), /anular, no pagar/, t);
  for (const t of ['¿a dónde tengo que yapear?', 'a q numero te yapeo?', '¿cuál es la cuenta para pagar?']) assert.match(ver(t), /registrar_consulta_pendiente/, t);
  for (const t of ['no cancela nada', '¿cuándo se cancela?', 'sí, cancelar', '¿puedo cancelar cuando me lo traigan?', 'ya no lo quiero, quiero cancelar', '¿dónde está mi pedido?', 'cuánto cuesta el foco']) assert.equal(ver(t), null, t);
  for (const t of ['quiero cancelar mi pedido', 'cancelar pues', 'mejor quiero cancelar mi último pedido', '¿cómo hago para cancelarlo?']) assert.match(ver(t), /No queda claro/, t);
  assert.equal(ver('cancelo con plin', 'cancelado'), null);
  assert.equal(ver('a q numero te yapeo?', 'cancelado', 'Yape al 999 111 222'), null);
});

test('confirmar junto con los datos registra sin volver a preguntar', async () => {
  const { indicacionDelTurno } = await import('../../src/aplicacion/agente/intencion.js');
  const ver = (texto, pedidoEnCurso = { lineas: [] }) => indicacionDelTurno(texto, { pedidoEnCurso });
  assert.match(ver('sí, confirmo. Luis Pérez, 912 345 678, Jr. Lampa 123'), /^Ya confirmó/);
  for (const t of ['Luis Pérez, 912345678, Jr. Lampa 123', 'sí, confirmo', 'no confirmo, 912345678']) assert.equal(ver(t), null, t);
  assert.equal(ver('confirmo, 912345678', null), null);
});

test('"lo del primero" se resuelve con el orden de las sugerencias', async () => {
  const { indicacionDelTurno } = await import('../../src/aplicacion/agente/intencion.js');
  const { sugerenciasEnOrden } = await import('../../src/aplicacion/agente/sugerencias.js');
  const busqueda = (...productos) => ({ rol: 'herramienta', contenido: 'buscar_para_proyecto', metadatos: { resultado: { productos } } });
  const respuesta = (contenido) => ({ rol: 'asistente', contenido, metadatos: null });
  const [taladro, pintura, brocha, foco] = [['Taladro', 189], ['Pintura', 45], ['Brocha', 8.5], ['Foco', 7.9]].map(([nombre, precio]) => ({ nombre, precio }));
  const sugerencias = sugerenciasEnOrden([
    respuesta('Hola'),
    busqueda(taladro, foco), respuesta('El taladro a S/ 189.00.'),
    busqueda(pintura, brocha), respuesta('Pintura a S/ 45.00 y brocha a S/ 8.50.'),
    busqueda(foco), { rol: 'herramienta', contenido: 'verificar_disponibilidad' }, respuesta('Quedaría así: S/ 7.90'),
  ]);
  assert.deepEqual(sugerencias, ['Taladro', 'Pintura, Brocha']);
  const ver = (texto, lista = sugerencias) => indicacionDelTurno(texto, { sugerencias: lista });
  for (const t of ['dame lo del primero', 'quiero lo primero q me dijiste', 'mejor lo de antes']) assert.match(ver(t), /las otras: Taladro\./, t);
  for (const t of ['dame lo del segundo', 'ya, lo último']) assert.match(ver(t), /las otras: Pintura, Brocha\./, t);
  for (const t of ['dame lo del tercero', 'anula lo del primero', 'primero dime el precio', 'el primero']) assert.equal(ver(t), null, t);
  assert.equal(ver('dame lo del primero', ['Taladro']), null);
  assert.equal(indicacionDelTurno('mejor lo de antes', { sugerencias, pedidoEnCurso: { lineas: [] } }), null);
});

test('un saludo solo no retoma la conversación anterior', async () => {
  const { indicacionDelTurno } = await import('../../src/aplicacion/agente/intencion.js');
  for (const t of ['hola, buenas', 'Buenas tardes!', 'ola 😊', 'hola\nqué tal?', 'buenos días']) assert.match(indicacionDelTurno(t), /^Solo saluda/, t);
  for (const t of ['hola, quiero 2 focos', 'buenas brochas tienen?', 'hola cancela mi pedido', 'sí']) assert.equal(indicacionDelTurno(t), null, t);
});

test('al pagar siempre salen el código, el total y los métodos', async () => {
  const { ajustarRespuesta } = await import('../../src/aplicacion/respuestas.js');
  const pedido = { codigo: 'PED-000009', total: '8.50', estado: 'pendiente' };
  const metodosPago = 'Aceptamos transferencias, Yape y Plin.';
  const ajustar = (texto, mensaje, cambios = {}) =>
    ajustarRespuesta(texto, { mensaje, llamadas: [], pedidosRecientes: [pedido], pedidoEnCurso: null, metodosPago, ...cambios }).texto;
  const datos = `Tu pedido PED-000009 es por S/ 8.50. ${metodosPago}`;

  assert.equal(ajustar('Puedes pagar con Plin.', 'cancelo con plin'), datos);
  assert.equal(ajustar(`Aceptamos Plin. ${FRASE_SIN_INFORMACION}`, 'cancelo con plin'), datos);
  assert.equal(ajustar(datos, '¿a dónde yapeo?'), `${datos} ${FRASE_SIN_INFORMACION}`);
  assert.equal(ajustar('Atendemos hasta las 6.', 'cancelo con plin, ¿hasta qué hora atienden?'), `${datos} Atendemos hasta las 6.`);
  const completa = 'Tu PED-000009 es por S/ 8.50: Plin, Yape o transferencia 😊';
  assert.equal(ajustar(completa, 'cancelo con plin'), completa);
  for (const cambios of [{ pedidosRecientes: [pedido, pedido] }, { pedidosRecientes: [] }, { pedidoEnCurso: { total: 5 } }]) {
    assert.equal(ajustar('¿Cuál pagas?', 'cancelo con plin', cambios), '¿Cuál pagas?');
  }
});

test('un proyecto recibe los productos que el modelo buscó y no mencionó', async () => {
  const { asegurarSugerencia } = await import('../../src/aplicacion/respuestas.js');
  const productos = [{ nombre: 'Cinta Métrica', precio: 17 }, { nombre: 'Taladro', precio: 189 }];
  const llamadaCon = (argumentos) => [{ nombre: 'buscar_para_proyecto', argumentos: JSON.stringify(argumentos), resultado: { productos } }];
  const llamadas = llamadaCon({ materiales: ['ángulos'], medir: 'wincha', perforar: 'taladro' });
  assert.equal(asegurarSugerencia('No encontré perfiles.', llamadas), 'Para ese trabajo te pueden ayudar: Cinta Métrica (S/ 17.00), Taladro (S/ 189.00). No encontré perfiles.');
  assert.equal(asegurarSugerencia('Te sirve el taladro a S/ 189.00.', llamadas), 'Te sirve el taladro a S/ 189.00.');
  assert.equal(asegurarSugerencia('¿Cuántos taladros quieres?', llamadas), '¿Cuántos taladros quieres?');
  assert.equal(asegurarSugerencia('No tenemos enchufes.', llamadaCon({ materiales: ['enchufe'], medir: null })), 'No tenemos enchufes.');
  assert.equal(asegurarSugerencia('¿Cuántos quieres?', []), '¿Cuántos quieres?');
});

test('una lectura se reintenta una sola vez', async () => {
  const { reintentarUnaVez } = await import('../../src/compartido/reintento.js');
  let intentos = 0;
  assert.equal(await reintentarUnaVez(async () => { if (++intentos === 1) throw new Error('conexión cerrada'); return 'ok'; }), 'ok');
  intentos = 0;
  await assert.rejects(reintentarUnaVez(async () => { intentos++; throw new Error('caído'); }));
  assert.equal(intentos, 2);
});

test('confirma con palabras propias, no al repetir el pedido ni al dar sus datos', async () => {
  const { afirma } = await import('../../src/aplicacion/agente/intencion.js');
  for (const t of ['sí', 'si pe', 'ya pues', 'Ya', 'dale', 'ok', 'está bien', 'perfecto', 'sí, confirmo. Ana Torres, 987654321', '👍']) {
    assert.equal(afirma(t), true, t);
  }
  for (const t of ['quiero 1 brocha, con mis mismos datos de entrega', 'ya dame 1 brocha', 'Luis Pérez, 912345678, Jr. Lampa 123', 'una brocha por favor']) {
    assert.equal(afirma(t), false, t);
  }
});

test('el resumen de la conversación anterior es breve', async () => {
  const { resumirAnterior } = await import('../../src/aplicacion/conversacionActiva.js');
  const mensajes = Array.from({ length: 6 }, () => ({ rol: 'usuario', contenido: 'x'.repeat(1000) }));
  assert.equal(resumirAnterior({ estado: 'activa', resumen: null }, []), null);
  assert.ok(resumirAnterior({ estado: 'activa', resumen: 'y'.repeat(5000) }, mensajes).length < 2300);
});
