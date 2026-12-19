import { sinTildes } from '../compartido/texto.js';

const SINONIMOS = { wincha: 'cinta', huincha: 'cinta', varilla: 'fierro', bombilla: 'foco' };

function raiz(palabra) {
  const base = sinTildes(palabra).toLowerCase().replace(/e?s$/, '');
  return SINONIMOS[base] ?? base;
}

// "guantes de trabajo" nombra a los guantes; "sellador para tubo de fierro" no nombra al fierro.
export function nombraElProducto(consulta, nombre) {
  const [loPedido] = consulta.split(/\s(?:para|en|con)\s/i);
  return loPedido.split(/\s+/).map(raiz).includes(raiz(nombre.split(' ')[0]));
}
