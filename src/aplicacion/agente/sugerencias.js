import { sinTildes } from '../../compartido/texto.js';

const POSICIONES = [
  [/\b(lo|del|de lo) primer[oa]?\b/, () => 0],
  [/\b(lo|del|de lo) segund[oa]\b/, () => 1],
  [/\b(lo|del|de lo) tercer[oa]?\b/, () => 2],
  [/\b(lo|del|de lo) ultimo\b/, (total) => total - 1],
];
const LO_ANTERIOR = /\blo (de antes|anterior)\b/;
const HABLA_DE_UN_PEDIDO = /pedido|cancel|anul|pag/;

// Cada elemento reúne los productos de una respuesta; se reconocen por su precio en el texto.
export function sugerenciasEnOrden(filas) {
  const sugerencias = new Set();
  let turno = [];
  for (const fila of filas) {
    turno.push(fila);
    if (fila.rol !== 'asistente') continue;
    const esCompra = turno.some((f) => f.contenido === 'verificar_disponibilidad');
    const nombres = turno
      .flatMap((f) => f.metadatos?.resultado?.productos ?? [])
      .filter((p) => fila.contenido.includes(Number(p.precio).toFixed(2)))
      .map((p) => p.nombre);
    if (nombres.length && !esCompra) sugerencias.add([...new Set(nombres)].join(', '));
    turno = [];
  }
  return [...sugerencias];
}

export function sugerenciaAludida(texto, { sugerencias = [], pedidoEnCurso = null }) {
  const t = sinTildes(texto).toLowerCase();
  if (sugerencias.length < 2 || HABLA_DE_UN_PEDIDO.test(t)) return null;
  // Con un pedido en curso, "lo de antes" es una versión anterior del pedido.
  if (LO_ANTERIOR.test(t)) return pedidoEnCurso ? null : sugerencias.at(-2);
  const posicion = POSICIONES.find(([patron]) => patron.test(t))?.[1](sugerencias.length);
  return sugerencias[posicion] ?? null;
}
