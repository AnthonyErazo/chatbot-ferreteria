import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dividirTexto } from '../../src/compartido/texto.js';
import { normalizarCelular } from '../../src/dominio/pedido.js';
import { crearColaPorClave } from '../../src/compartido/colaPorClave.js';

test('normalizarCelular acepta formatos comunes de celular peruano', () => {
  assert.equal(normalizarCelular('987654321'), '987654321');
  assert.equal(normalizarCelular('+51 987 654 321'), '987654321');
  assert.equal(normalizarCelular('987-654-321'), '987654321');
  assert.equal(normalizarCelular('12345678'), null);
  assert.equal(normalizarCelular('887654321'), null);
  assert.equal(normalizarCelular(undefined), null);
});

test('dividirTexto respeta el máximo y no pierde contenido', () => {
  const texto = Array.from({ length: 300 }, (_, i) => `palabra${i}`).join(' ');
  const partes = dividirTexto(texto, 200);
  assert.ok(partes.every((p) => p.length <= 200));
  assert.equal(partes.join(' '), texto);
  assert.deepEqual(dividirTexto('hola'), ['hola']);
});

test('la cola procesa en orden los trabajos de una misma clave', async () => {
  const encolar = crearColaPorClave();
  const orden = [];
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  await Promise.all([
    encolar('cliente-1', async () => { await espera(30); orden.push('a'); }),
    encolar('cliente-1', async () => { await espera(5); orden.push('b'); }),
    encolar('cliente-1', async () => { orden.push('c'); }),
  ]);
  assert.deepEqual(orden, ['a', 'b', 'c']);
});

test('un error en la cola no bloquea los siguientes trabajos', async () => {
  const encolar = crearColaPorClave();
  await assert.rejects(encolar('x', async () => { throw new Error('falla'); }));
  assert.equal(await encolar('x', async () => 'sigue'), 'sigue');
});

import { fusionarRRF } from '../../src/compartido/fusion.js';
import { palabrasClave } from '../../src/compartido/texto.js';

test('RRF prioriza lo que aparece arriba en ambas búsquedas', () => {
  const semantica = [3, 1, 2];
  const palabras = [1, 4];
  assert.deepEqual(fusionarRRF([semantica, palabras]), [1, 3, 4, 2]);
  assert.deepEqual(fusionarRRF([[], [7]]), [7]);
});

test('palabrasClave quita palabras vacías y signos', () => {
  assert.equal(palabrasClave('¿Cuánto cuesta el taladro Truper?'), 'taladro truper');
  assert.equal(palabrasClave('hola, quiero algo'), '');
});

test('conTiempos acumula lo que tarda cada servicio dentro del turno', async () => {
  const { conTiempos, medir } = await import('../../src/compartido/tiempos.js');
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const { resultado, tiempos } = await conTiempos(async () => {
    await medir('qdrant', () => esperar(20));
    await medir('qdrant', () => esperar(20));
    return medir('mysql', async () => 'listo');
  });
  assert.equal(resultado, 'listo');
  assert.equal(tiempos.qdrant.veces, 2);
  assert.ok(tiempos.qdrant.ms >= 35);
  assert.equal(tiempos.mysql.veces, 1);
  assert.equal(await medir('qdrant', async () => 5), 5);
});
