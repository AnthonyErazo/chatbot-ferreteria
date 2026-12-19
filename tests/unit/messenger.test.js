import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { firmaValida } from '../../src/interfaces/messenger/firma.js';
import { interpretarEvento } from '../../src/interfaces/messenger/webhookControlador.js';
import { crearApp } from '../../src/interfaces/http/app.js';

const firmar = (cuerpo) => 'sha256=' + crypto.createHmac('sha256', 'secreto-app').update(cuerpo).digest('hex');

test('firmaValida acepta la firma correcta y rechaza las alteradas', () => {
  const cuerpo = Buffer.from('{"object":"page"}');
  assert.equal(firmaValida(cuerpo, firmar(cuerpo), 'secreto-app'), true);
  assert.equal(firmaValida(Buffer.from('{"object":"otro"}'), firmar(cuerpo), 'secreto-app'), false);
  assert.equal(firmaValida(cuerpo, 'sha256=abc', 'secreto-app'), false);
  assert.equal(firmaValida(cuerpo, undefined, 'secreto-app'), false);
});

test('interpretarEvento entiende texto, notas de voz, adjuntos, postbacks y descarta ecos', () => {
  assert.deepEqual(interpretarEvento({ sender: { id: '1' }, message: { mid: 'm1', text: ' hola ' } }), {
    psid: '1', mid: 'm1', texto: 'hola',
  });
  assert.deepEqual(interpretarEvento({ sender: { id: '1' }, message: { mid: 'm2', attachments: [{}] } }), {
    psid: '1', mid: 'm2', adjunto: true,
  });
  assert.deepEqual(
    interpretarEvento({ sender: { id: '1' }, message: { mid: 'm3', attachments: [{ type: 'audio', payload: { url: 'https://cdn.fbsbx.com/a.mp4' } }] } }),
    { psid: '1', mid: 'm3', audioUrl: 'https://cdn.fbsbx.com/a.mp4' },
  );
  const archivo = (url) => ({ sender: { id: '1' }, message: { mid: 'm4', attachments: [{ type: 'file', payload: { url } }] } });
  assert.equal(interpretarEvento(archivo('https://cdn.fbsbx.com/v/t59/nota-de-voz.m4a?_nc=1')).audioUrl, 'https://cdn.fbsbx.com/v/t59/nota-de-voz.m4a?_nc=1');
  assert.deepEqual(interpretarEvento(archivo('https://cdn.fbsbx.com/v/t59/factura.pdf')), { psid: '1', mid: 'm4', adjunto: true });
  assert.equal(interpretarEvento({ sender: { id: '1' }, postback: { payload: 'GET_STARTED' } }).texto, 'Hola');
  assert.equal(interpretarEvento({ sender: { id: '1' }, message: { is_echo: true, text: 'x' } }), null);
  assert.equal(interpretarEvento({ sender: { id: '1' }, read: { watermark: 1 } }), null);
});

let servidor;
let base;
before(async () => {
  servidor = crearApp({ messengerHabilitado: true }).listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => servidor.close());

test('GET /webhook devuelve el challenge solo con el token correcto', async () => {
  const ok = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=token-verificacion&hub.challenge=123`);
  assert.equal(ok.status, 200);
  assert.equal(await ok.text(), '123');
  const mal = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=otro&hub.challenge=123`);
  assert.equal(mal.status, 403);
});

test('POST /webhook rechaza peticiones sin firma válida', async () => {
  const cuerpo = JSON.stringify({ object: 'page', entry: [] });
  const sinFirma = await fetch(`${base}/webhook`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: cuerpo });
  assert.equal(sinFirma.status, 401);
  const conFirma = await fetch(`${base}/webhook`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': firmar(cuerpo) },
    body: cuerpo,
  });
  assert.equal(conFirma.status, 200);
});

test('la API interna exige API key y valida el cuerpo', async () => {
  const sinClave = await fetch(`${base}/api/v1/chat`, { method: 'POST' });
  assert.equal(sinClave.status, 401);
  const invalido = await fetch(`${base}/api/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': 'clave-de-prueba-1234567890' },
    body: JSON.stringify({ mensaje: '' }),
  });
  assert.equal(invalido.status, 400);
  const cuerpo = await invalido.json();
  assert.equal(cuerpo.error.codigo, 'VALIDACION');
});
