import { z } from 'zod';
import { obtenerMetodosDePago } from '../../baseConocimiento.js';
import { registrarPedido } from '../../pedidosServicio.js';
import { obtenerPedidoEnCurso } from '../../../infraestructura/mysql/conversacionesRepositorio.js';
import { esquemaItems, funcion, itemsValidos } from './esquemas.js';
import { FALTA_AFIRMAR, RESUMEN_DISTINTO, SIN_CONFIRMAR, clienteVioElTotal, faltaAfirmar } from './confirmaciones.js';

export const definicion = funcion(
  'registrar_pedido',
  'Registra un pedido nuevo y descuenta el stock. Úsala en el mismo turno en que el cliente confirma el resumen que ya vio, con productos, total, nombre, celular y dirección. Para cambiar un pedido existente usa modificar_pedido.',
  {
    nombre_completo: { type: 'string', description: 'Nombre y apellido del cliente.' },
    celular: { type: 'string', description: 'Celular peruano de 9 dígitos.' },
    direccion: { type: 'string', description: 'Dirección de entrega completa.' },
    items: esquemaItems,
    cliente_confirmo: { type: 'boolean', description: 'true solo si el cliente confirmó el resumen en su último mensaje.' },
  },
);

export const validador = z.object({
  nombre_completo: z.string().max(120),
  celular: z.string().max(20),
  direccion: z.string().max(255),
  items: itemsValidos,
  cliente_confirmo: z.boolean(),
});

export async function ejecutar({ nombre_completo, celular, direccion, items, cliente_confirmo }, { clienteId, conversacionId }) {
  if (!cliente_confirmo) return SIN_CONFIRMAR;
  const enCurso = await obtenerPedidoEnCurso(conversacionId);
  if (enCurso?.codigo_pedido) {
    return { ok: false, error: `Estos productos son un cambio del pedido ${enCurso.codigo_pedido}. Usa modificar_pedido con ese código.` };
  }
  if (!(await clienteVioElTotal(conversacionId, items))) return RESUMEN_DISTINTO;
  if (await faltaAfirmar(conversacionId, items)) return FALTA_AFIRMAR;
  const pedido = await registrarPedido({ clienteId, conversacionId, nombre: nombre_completo, celular, direccion, items });
  // El pedido ya existe: un fallo aquí no debe reportarse como registro fallido.
  const metodosPago = await obtenerMetodosDePago().catch(() => null);
  return { ok: true, pedido, ...(metodosPago && { metodos_pago: metodosPago }) };
}
