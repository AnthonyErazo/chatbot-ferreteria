import { consultarPedidos, verificarDisponibilidad } from '../../pedidosServicio.js';
import { mensajesSinResponder, ultimoMensajeAsistente } from '../../../infraestructura/mysql/mensajesRepositorio.js';
import { formatearSoles as soles } from '../../../compartido/texto.js';
import { afirma } from '../intencion.js';

export const SIN_CONFIRMAR = {
  ok: false,
  error: 'El cliente aún no confirmó. Muestra el resumen y espera su confirmación explícita.',
};

export const RESUMEN_DISTINTO = {
  ok: false,
  error: 'El cliente no vio el total de estos productos en tu último mensaje. Muestra el resumen con cada producto, su subtotal y el total, y espera su confirmación.',
};

export const FALTA_AFIRMAR = {
  ok: false,
  error: 'El último mensaje del cliente no dice que confirma. Muestra el total y la dirección, pregunta "¿Confirmas el pedido?" y espera su respuesta.',
};

export const CANCELACION_SIN_PREGUNTAR = {
  ok: false,
  error: 'Todavía no le preguntaste si anula este pedido. Pregunta "¿Confirmas que anulo el pedido ...?" con el código, qué lleva y el total, y espera su respuesta.',
};

// El modelo puede afirmar que el cliente confirmó; el código exige que el total se haya mostrado de verdad.
export async function clienteVioElTotal(conversacionId, items, opciones = {}) {
  const { total, todo_disponible: hayStock } = await verificarDisponibilidad(items, opciones);
  if (!hayStock) return true;
  return (await ultimoMensajeAsistente(conversacionId)).includes(soles(total));
}

// Ni dar los datos de entrega ni repetir el pedido es confirmarlo.
export async function faltaAfirmar(conversacionId, items, opciones = {}) {
  if (afirma(await mensajesSinResponder(conversacionId))) return false;
  return (await verificarDisponibilidad(items, opciones)).todo_disponible;
}

export async function notaDeVerificacion({ conversacionId, clienteId, resumen, codigoPedido }) {
  if (!resumen.todo_disponible) return null;
  if (!codigoPedido) {
    const cantidades = new Map(resumen.lineas.map((l) => [l.producto_id, l.cantidad_solicitada]));
    const contenido = (await consultarPedidos({ clienteId })).find(
      (p) => p.estado === 'pendiente' && p.items.every((i) => cantidades.get(i.producto_id) >= i.cantidad),
    );
    if (contenido) {
      return `Esta lista incluye todo el pedido pendiente ${contenido.codigo}. Si el cliente quiere cambiar ese pedido, repite la verificación con codigo_pedido "${contenido.codigo}". Si quiere uno aparte, sigue.`;
    }
  }
  if ((await ultimoMensajeAsistente(conversacionId)).includes(soles(resumen.total))) {
    return `El cliente ya vio este total. Si su último mensaje lo confirma, llama ahora a ${codigoPedido ? 'modificar_pedido' : 'registrar_pedido'} sin volver a preguntar.`;
  }
  return null;
}

export async function faltaPreguntarCancelacion(conversacionId, clienteId, codigo) {
  const [pedido] = await consultarPedidos({ clienteId, codigo });
  if (pedido?.estado !== 'pendiente') return false;
  const ultimo = (await ultimoMensajeAsistente(conversacionId)).toUpperCase();
  // "¿Quieres pagarlo o anularlo?" no cuenta como pedir confirmación.
  return !(ultimo.includes(codigo) && /CANCEL|ANUL/.test(ultimo) && !/PAGAR/.test(ultimo));
}
