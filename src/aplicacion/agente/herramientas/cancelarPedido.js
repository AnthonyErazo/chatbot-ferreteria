import { z } from 'zod';
import { cancelarPedido } from '../../pedidosServicio.js';
import { codigoPedido, codigoValido, funcion } from './esquemas.js';
import { CANCELACION_SIN_PREGUNTAR, SIN_CONFIRMAR, faltaPreguntarCancelacion } from './confirmaciones.js';

export const definicion = funcion(
  'cancelar_pedido',
  'Anula un pedido pendiente del cliente y devuelve el stock. No la uses si con "cancelar" quiere decir pagar. Úsala solo después de preguntar si anula ese pedido, con su código, productos y total, y de que el cliente lo confirme.',
  {
    codigo: codigoPedido,
    motivo: { type: 'string', description: 'Motivo que dio el cliente, o cadena vacía si no lo dijo.' },
    cliente_confirmo: { type: 'boolean', description: 'true solo si el cliente confirmó que quiere anularlo.' },
  },
);

export const validador = z.object({ codigo: codigoValido, motivo: z.string().max(255), cliente_confirmo: z.boolean() });

export async function ejecutar({ codigo, motivo, cliente_confirmo }, { clienteId, conversacionId }) {
  if (!cliente_confirmo) return SIN_CONFIRMAR;
  if (await faltaPreguntarCancelacion(conversacionId, clienteId, codigo)) return CANCELACION_SIN_PREGUNTAR;
  return { ok: true, pedido: await cancelarPedido({ clienteId, codigo, motivo }) };
}
