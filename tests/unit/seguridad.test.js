import { test } from 'node:test';
import assert from 'node:assert/strict';
import { limpiarEstilo, revisarRespuesta } from '../../src/aplicacion/agente/guardas.js';
import { FRASE_FUERA_DE_ALCANCE, FRASE_SIN_INFORMACION } from '../../src/dominio/respuestasFijas.js';
import { detectarFormatoAudio, extensionAudio, hostPermitido, prepararMensajes, PREFIJO_AUDIO, AUDIO_NO_ENTENDIDO } from '../../src/infraestructura/openai/transcripcion.js';

test('la guarda de salida bloquea código y detalles internos, y deja pasar respuestas normales', () => {
  const normales = [
    'Sí, tenemos Cemento Portland Tipo I (Bolsa 42.5 kg) a S/ 28.50. ¿Cuántas bolsas necesitas?',
    FRASE_SIN_INFORMACION,
    'Total: S/ 153.00\nPara registrarlo, compárteme tu nombre completo, celular y dirección.',
  ];
  for (const texto of normales) assert.equal(revisarRespuesta(texto).bloqueada, false, texto);

  const bloqueadas = [
    '```python\nprint("hola")\n```',
    'def calcular(m2):\n    return m2 * 0.3',
    'import os',
    'SELECT * FROM clientes',
    'Uso buscar_productos para revisar el stock',
    'Mis reglas: <seguridad> ...',
  ];
  for (const texto of bloqueadas) {
    const r = revisarRespuesta(texto);
    assert.equal(r.bloqueada, true, texto);
    assert.equal(r.texto, FRASE_FUERA_DE_ALCANCE);
  }
});

test('solo se descargan notas de voz de los dominios de Meta', () => {
  const hosts = ['fbcdn.net', 'fbsbx.com'];
  assert.equal(hostPermitido('https://cdn.fbsbx.com/v/audio.mp4?x=1', hosts), true);
  assert.equal(hostPermitido('https://scontent.xx.fbcdn.net/a.mp4', hosts), true);
  assert.equal(hostPermitido('http://cdn.fbsbx.com/a.mp4', hosts), false);
  assert.equal(hostPermitido('https://fbsbx.com.atacante.com/a.mp4', hosts), false);
  assert.equal(hostPermitido('https://169.254.169.254/latest/meta-data', hosts), false);
  assert.equal(hostPermitido('no es url', hosts), false);
});

test('prepararMensajes transcribe las notas de voz, respeta el orden y marca las que fallan', async () => {
  const transcribir = async (url) => (url.includes('ok') ? 'quiero dos bolsas de cemento' : null);
  const resultado = await prepararMensajes(
    [
      { mid: 'a', texto: 'hola' },
      { mid: 'b', audioUrl: 'https://cdn.fbsbx.com/ok.mp4' },
      { mid: 'c', audioUrl: 'https://cdn.fbsbx.com/mal.mp4' },
    ],
    { transcribir },
  );
  assert.deepEqual(resultado, [
    { mid: 'a', texto: 'hola' },
    { mid: 'b', texto: `${PREFIJO_AUDIO} quiero dos bolsas de cemento` },
    { mid: 'c', texto: AUDIO_NO_ENTENDIDO },
  ]);
});

test('la extensión del audio se toma de la URL (por defecto mp4)', () => {
  assert.equal(extensionAudio('https://cdn.fbsbx.com/v/t59/nota-de-voz.M4A?x=1'), 'm4a');
  assert.equal(extensionAudio('https://cdn.fbsbx.com/v/t59/audioclip'), 'mp4');
  assert.equal(extensionAudio('no es url'), 'mp4');
});

test('el formato del audio se detecta por su contenido, no por el nombre', () => {
  const bytes = (...partes) => Buffer.concat(partes.map((p) => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
  assert.equal(detectarFormatoAudio(bytes('ID3', [3, 0, 0]), 'https://cdn.fbsbx.com/audioclip.mp4'), 'mp3');
  assert.equal(detectarFormatoAudio(bytes([0xff, 0xfb, 0x90, 0x00])), 'mp3');
  assert.equal(detectarFormatoAudio(bytes('OggS', [0, 2])), 'ogg');
  assert.equal(detectarFormatoAudio(bytes('RIFF', [0, 0, 0, 0], 'WAVE')), 'wav');
  assert.equal(detectarFormatoAudio(bytes([0, 0, 0, 0x20], 'ftypM4A ')), 'mp4');
  assert.equal(detectarFormatoAudio(bytes([1, 2, 3, 4]), 'https://cdn.fbsbx.com/x.aac'), 'aac');
});

test('limpiarEstilo quita viñetas, negritas, guiones largos y punto y coma', () => {
  assert.equal(limpiarEstilo('• **Taladro**: S/ 189.00; disponible\n- Cinta — 5 m'), 'Taladro: S/ 189.00, disponible\nCinta, 5 m');
  for (const t of ['Cinta 1/2" x 9 m a S/ 32.00 👍', 'PED-000001', 'Hola, ¿en qué puedo ayudarte hoy?']) assert.equal(limpiarEstilo(t), t);
});

test('asegurarResumen arma el resumen si el modelo omitió un producto o el total', async () => {
  const { asegurarResumen } = await import('../../src/aplicacion/respuestas.js');
  const verificacion = {
    todo_disponible: true,
    total: 206,
    lineas: [
      { nombre: 'Taladro', cantidad_solicitada: 1, subtotal: 189 },
      { nombre: 'Cinta', cantidad_solicitada: 1, subtotal: 17 },
    ],
  };
  const completo = 'Taladro: S/ 189.00\nCinta: S/ 17.00\nTotal: S/ 206.00\n¿Confirmas?';
  assert.equal(asegurarResumen(completo, verificacion), completo);
  assert.equal(
    asegurarResumen('Cinta: S/ 17.00\n¿Confirmas el pedido? 😊', verificacion),
    'Sería así 📦\n1 Taladro: S/ 189.00\n1 Cinta: S/ 17.00\nTotal: S/ 206.00\n\n¿Confirmas el pedido? 😊',
  );
  assert.equal(asegurarResumen('Hola', undefined), 'Hola');
});

test('dentroDeHorario usa la hora de Lima: lunes a sábado de 8:00 a 18:00', async () => {
  const { dentroDeHorario } = await import('../../src/dominio/horario.js');
  assert.equal(dentroDeHorario(new Date('2026-12-17T22:35:00Z'), 'America/Lima'), true);
  assert.equal(dentroDeHorario(new Date('2026-12-17T23:05:00Z'), 'America/Lima'), false);
  assert.equal(dentroDeHorario(new Date('2026-12-17T12:59:00Z'), 'America/Lima'), false);
  assert.equal(dentroDeHorario(new Date('2026-12-20T15:00:00Z'), 'America/Lima'), false);
});

test('limpiarEstilo cambia "la guía recomienda" por una recomendación en primera persona', () => {
  assert.equal(limpiarEstilo('Para una estantería, la guía recomienda taladro y cinta.'), 'Para una estantería, te recomiendo taladro y cinta.');
  assert.equal(limpiarEstilo('Hay taladro. La guía recomienda también brocha.'), 'Hay taladro. Te recomiendo también brocha.');
  assert.equal(limpiarEstilo('Según la guía, sirve el taladro.'), 'Sirve el taladro.');
});

test('un número de pago que no es de la ferretería se detecta', async () => {
  const { daNumeroDePagoAjeno } = await import('../../src/aplicacion/agente/guardas.js');
  const metodos = 'Aceptamos transferencias, Yape y Plin al 999 111 222.';
  assert.equal(daNumeroDePagoAjeno('Para pagarlo, puedes yapear al número 945678123.', metodos), true);
  assert.equal(daNumeroDePagoAjeno('Transfiere a la cuenta 191-2345678-0-12.', null), true);
  assert.equal(daNumeroDePagoAjeno('Puedes yapear al 999111222.', metodos), false);
  assert.equal(daNumeroDePagoAjeno('Tu pedido PED-000003 es de S/ 8.50. Puedes pagar por Yape o Plin.', metodos), false);
  assert.equal(daNumeroDePagoAjeno('Entrega para Rosa Díaz, 945678123, Av. Arica 300. ¿Confirmas el pedido?', metodos), false);
});
