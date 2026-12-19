import { sinTildes } from '../../compartido/texto.js';
import { sugerenciaAludida } from './sugerencias.js';

// En Perú "cancelar" es pagar o anular: lo que se decide por las palabras no se deja al modelo.
const SOLO_SALUDO = /^([\s,.!¡¿?]*(hola|ola|holi|hey|oe|oye|buenas|buenos? dias?|tardes|noches|que tal|como estas?)\b)+[\s,.!?\p{Extended_Pictographic}]*$/u;
const MEDIO_DE_PAGO = /yape|plin|transf|deposit|efectivo/;
const VERBO_PAGAR = /\b(cancelo|cancelar(lo|la)?|pago|pagar(lo|la)?|yapeo|yapear(te|les?)?|transfiero|deposito)\b/;
const PAGAR_PEDIDO = /\bpagar(lo|la| (mi|el|ese|este) pedido)\b/;
const ORDEN_DE_ANULAR = /(?<!\b(no|se) )\b(cancela|cancelal[oa]|cancelame|anula|anulal[oa])\b/;
const CANCELAR_AMBIGUO = /\bcancelar(lo|la)?\b/;
const YA_ESTA_CLARO = /^\W*si\b|\bno (lo |la )?(quiero|necesito)\b|\bno cancelar|\banul|\bpagar|\bcuando\b|\bentrega/;
const CONFIRMA = /(?<!\bno )\bconfirmo\b/;
const AFIRMA = /\b(sip?|confirm\w*|ok|okey|okay|dale|listo|claro|correcto|conforme|perfecto|de acuerdo|de una|esta bien|asi es|registr\w*|proced\w*|hazlo|mandal[oa]|cambial[oa])\b|[👍👌✅]/u;
const AFIRMA_A_SECAS = /^\W*(ya|va|bueno|bien)( (pues|pe|ps|esta))?\W*$/m;
const CELULAR = /9\d{8}/;
const PIDE_A_DONDE_PAGAR = [
  /(numero|cuenta)[^.?!]{0,30}(yape|plin|transf|deposit|pagar|cancelar)/,
  /(yape|plin|transf|deposit|pagar|cancelar)[^.?!]{0,30}(numero|cuenta)/,
  /donde[^.?!]{0,30}(yape|plin|transf|deposit|pag|cancel)/,
];

const DATOS_DEL_PEDIDO = 'da el código, el total y los métodos de pago de su pedido pendiente';

const simplificar = (texto) => sinTildes(texto).toLowerCase();
const incluyeNumeroDePago = (metodosPago) => /\d{6,}/.test((metodosPago ?? '').replace(/[\s-]/g, ''));

export function afirma(texto) {
  const t = simplificar(texto);
  return AFIRMA.test(t) || AFIRMA_A_SECAS.test(t);
}

export function quierePagar(texto) {
  const t = simplificar(texto);
  return PAGAR_PEDIDO.test(t) || (MEDIO_DE_PAGO.test(t) && VERBO_PAGAR.test(t));
}

export function pideDatoDePagoQueFalta(texto, metodosPago) {
  const t = simplificar(texto);
  return PIDE_A_DONDE_PAGAR.some((patron) => patron.test(t)) && !incluyeNumeroDePago(metodosPago);
}

export function indicacionDelTurno(texto, datosTurno = {}) {
  const { metodosPago = null, pedidosRecientes = [], pedidoEnCurso = null } = datosTurno;
  const t = simplificar(texto);
  const tienePendiente = pedidosRecientes.some((p) => p.estado === 'pendiente');

  if (SOLO_SALUDO.test(t)) {
    return 'Solo saluda: salúdalo y pregunta en qué lo ayudas, sin usar herramientas ni retomar temas anteriores.';
  }
  if (pideDatoDePagoQueFalta(texto, metodosPago)) {
    const antes = tienePendiente ? ` Antes ${DATOS_DEL_PEDIDO}.` : '';
    return `Pide a dónde pagar y no tenemos ese dato: llama a registrar_consulta_pendiente y usa la frase exacta de <sin_informacion>.${antes}`;
  }
  if (pedidoEnCurso && CONFIRMA.test(t) && CELULAR.test(t.replace(/[\s-]/g, ''))) {
    return 'Ya confirmó y dio sus datos: si están completos, registra el pedido ahora, sin volver a preguntar.';
  }
  const aludida = sugerenciaAludida(texto, datosTurno);
  if (aludida) return `Se refiere a esta sugerencia tuya, no a las otras: ${aludida}. Nombra lo que le sugeriste y pregunta cuántos quiere.`;
  if (!tienePendiente) return null;
  if (quierePagar(texto)) return `Quiere pagar: ${DATOS_DEL_PEDIDO}. No ofrezcas anular ni repitas la respuesta a una duda anterior.`;
  if (ORDEN_DE_ANULAR.test(t)) return 'Con "cancelar" ordena anular, no pagar: no le preguntes cuál de las dos.';
  if (CANCELAR_AMBIGUO.test(t) && !YA_ESTA_CLARO.test(t)) {
    return 'No queda claro si "cancelar" es pagar o anular: pregunta solo "¿Quieres pagar tu pedido o anularlo?", sin pedir que confirme la anulación.';
  }
  return null;
}
