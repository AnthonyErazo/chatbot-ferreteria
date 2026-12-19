import { env } from '../config/env.js';
import { buscarConversacionActiva, buscarUltimaConversacion, crearConversacion } from '../infraestructura/mysql/conversacionesRepositorio.js';
import { ultimosMensajes } from '../infraestructura/mysql/mensajesRepositorio.js';
import { actualizarPedidoEnCurso } from './pedidosServicio.js';

const MENSAJES_ARRASTRADOS = 6;
const MAX_CARACTERES_MENSAJE = 200;
const MAX_CARACTERES_RESUMEN = 800;

export function resumirAnterior({ estado, resumen }, mensajes) {
  if (mensajes.length === 0) return null;
  const dialogo = mensajes
    .map((m) => `${m.rol === 'usuario' ? 'Cliente' : 'Asistente'}: ${m.contenido.replace(/\s+/g, ' ').slice(0, MAX_CARACTERES_MENSAJE)}`)
    .join(' / ');
  const cierre = estado === 'cerrada' ? 'terminó con un pedido registrado' : 'quedó sin terminar';
  return `Conversación anterior, ${cierre}. ${resumen ? `${resumen.slice(-MAX_CARACTERES_RESUMEN)} ` : ''}Últimos mensajes: ${dialogo}`;
}

export async function abrirConversacion(clienteId) {
  const activa = await buscarConversacionActiva(clienteId, env.CONVERSACION_EXPIRA_HORAS);
  if (activa) return activa;

  const anterior = await buscarUltimaConversacion(clienteId, env.CONVERSACION_ARRASTRE_DIAS);
  if (!anterior) return crearConversacion(clienteId);

  const resumen = resumirAnterior(anterior, await ultimosMensajes(anterior.id, MENSAJES_ARRASTRADOS));
  const conversacionId = await crearConversacion(clienteId, resumen);
  const pedido = anterior.estado === 'activa' ? anterior.pedido_en_curso : null;
  if (pedido) {
    const items = pedido.lineas.map((l) => ({ producto_id: l.producto_id, cantidad: l.cantidad_solicitada }));
    await actualizarPedidoEnCurso(conversacionId, items, { clienteId, codigoPedido: pedido.codigo_pedido });
  }
  return conversacionId;
}
