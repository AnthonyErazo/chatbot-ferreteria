import { z } from 'zod';
import { registrarSolicitud } from '../../pedidosServicio.js';
import { codigoValido, funcion } from './esquemas.js';

const TIPOS = ['reclamo', 'devolucion', 'cambio', 'otro'];

export const definicion = funcion(
  'registrar_solicitud',
  'Registra un reclamo, una devolución, un cambio de dirección o de un pedido que ya no está pendiente, u otro caso que debe atender una persona. Devuelve el código de solicitud para dárselo al cliente.',
  {
    tipo: { type: 'string', enum: TIPOS },
    codigo_pedido: { type: ['string', 'null'], description: 'Código del pedido relacionado, o null si no aplica.' },
    descripcion: { type: 'string', description: 'Resumen claro del problema con los datos que dio el cliente.' },
  },
);

export const validador = z.object({ tipo: z.enum(TIPOS), codigo_pedido: codigoValido.nullable(), descripcion: z.string().trim().min(5).max(1000) });

export async function ejecutar({ tipo, codigo_pedido, descripcion }, { clienteId }) {
  return { ok: true, solicitud: await registrarSolicitud({ clienteId, tipo, codigoPedido: codigo_pedido, descripcion }) };
}
