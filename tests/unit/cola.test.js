import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.REDIS_URL = '';
const { crearColaMensajes } = await import('../../src/infraestructura/cola/colaMensajes.js');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const hasta = async (listo) => { for (let i = 0; i < 300 && !listo(); i++) await espera(10); };

test('agrupa los mensajes seguidos de un cliente en un solo turno', async () => {
  const turnos = [];
  const cola = crearColaMensajes({ esperaMs: 60, procesar: async (psid, mensajes) => turnos.push([psid, mensajes.map((m) => m.texto)]) });

  await cola.agregar({ psid: 'ana', mid: '1', texto: 'hola' });
  await espera(30);
  await cola.agregar({ psid: 'ana', mid: '2', texto: 'quería saber' });
  await espera(30);
  await cola.agregar({ psid: 'ana', mid: '3', texto: 'el precio del cemento' });
  await cola.agregar({ psid: 'luis', mid: '4', texto: 'buenas' });
  await espera(120);

  assert.deepEqual(turnos.sort(), [
    ['ana', ['hola', 'quería saber', 'el precio del cemento']],
    ['luis', ['buenas']],
  ]);
  await cola.cerrar();
});

test('si el cliente escribe mientras se procesa su turno, el siguiente turno espera', async () => {
  const eventos = [];
  const cola = crearColaMensajes({
    esperaMs: 20,
    procesar: async (_psid, mensajes) => {
      eventos.push(`inicio ${mensajes.map((m) => m.texto).join('+')}`);
      await espera(80);
      eventos.push('fin');
    },
  });
  await cola.agregar({ psid: 'ana', mid: '1', texto: 'a' });
  await hasta(() => eventos.length === 1);
  await cola.agregar({ psid: 'ana', mid: '2', texto: 'b' });
  await hasta(() => eventos.length === 4);
  assert.deepEqual(eventos, ['inicio a', 'fin', 'inicio b', 'fin']);
  await cola.cerrar();
});

test('lo que llega durante un turno espera la agrupación y se contesta en una sola respuesta', async () => {
  const turnos = [];
  const cola = crearColaMensajes({
    esperaMs: 100,
    procesar: async (_psid, mensajes) => {
      turnos.push(mensajes.map((m) => m.texto).join('+'));
      await espera(60);
    },
  });
  await cola.agregar({ psid: 'ana', mid: '1', texto: 'tienen cemento?' });
  await espera(120);
  await cola.agregar({ psid: 'ana', mid: '2', texto: 'cuánto cuesta?' });
  await espera(70);
  await cola.agregar({ psid: 'ana', mid: '3', texto: 'y fierro?' });
  await espera(250);
  assert.deepEqual(turnos, ['tienen cemento?', 'cuánto cuesta?+y fierro?']);
  await cola.cerrar();
});
