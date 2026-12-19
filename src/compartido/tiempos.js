import { AsyncLocalStorage } from 'node:async_hooks';

const almacen = new AsyncLocalStorage();

export async function conTiempos(fn) {
  const tiempos = {};
  const resultado = await almacen.run(tiempos, fn);
  return { resultado, tiempos };
}

export async function medir(etiqueta, fn) {
  const tiempos = almacen.getStore();
  if (!tiempos) return fn();
  const inicio = performance.now();
  try {
    return await fn();
  } finally {
    const previo = tiempos[etiqueta] ?? { veces: 0, ms: 0 };
    tiempos[etiqueta] = { veces: previo.veces + 1, ms: Math.round(previo.ms + performance.now() - inicio) };
  }
}
