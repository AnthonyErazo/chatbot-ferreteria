import { z } from 'zod';
import { modificarPedido } from '../../pedidosServicio.js';
import { guardarPedidoEnCurso } from '../../../infraestructura/mysql/conversacionesRepositorio.js';
import { codigoPedido, codigoValido, esquemaItems, funcion, itemsValidos } from './esquemas.js';
import { FALTA_AFIRMAR, RESUMEN_DISTINTO, SIN_CONFIRMAR, clienteVioElTotal, faltaAfirmar } from './confirmaciones.js';

export const definicion = funcion(
  'modificar_pedido',
  'Reemplaza la lista completa de productos de un pedido pendiente (se envía la lista final, no lo que se suma) y recalcula el total. Antes verifica la lista con verificar_disponibilidad indicando el codigo_pedido y muestra el nuevo resumen. Úsala en el mismo turno en que el cliente lo confirma.',
  { codigo: codigoPedido, items: esquemaItems, cliente_confirmo: { type: 'boolean', description: 'true solo si el cliente confirmó el nuevo resumen.' } },
);

export const validador = z.object({ codigo: codigoValido, items: itemsValidos, cliente_confirmo: z.boolean() });

export async function ejecutar({ codigo, items, cliente_confirmo }, { clienteId, conversacionId }) {
  if (!cliente_confirmo) return SIN_CONFIRMAR;
  const delPedido = { clienteId, codigoPedido: codigo };
  if (!(await clienteVioElTotal(conversacionId, items, delPedido))) return RESUMEN_DISTINTO;
  if (await faltaAfirmar(conversacionId, items, delPedido)) return FALTA_AFIRMAR;
  const pedido = await modificarPedido({ clienteId, codigo, items });
  await guardarPedidoEnCurso(conversacionId, null);
  return { ok: true, pedido };
}
