import { z } from 'zod';
import { actualizarPedidoEnCurso } from '../../pedidosServicio.js';
import { codigoValido, esquemaItems, funcion, itemsValidos } from './esquemas.js';
import { notaDeVerificacion } from './confirmaciones.js';

export const definicion = funcion(
  'verificar_disponibilidad',
  'Verifica el stock de todos los productos juntos, calcula subtotales y total y lo guarda como pedido en curso, sin registrarlo. Úsala antes de mostrar cualquier resumen, cuando cambien productos o cantidades, o para dar el total de productos que recomendaste.',
  {
    items: esquemaItems,
    codigo_pedido: {
      type: ['string', 'null'],
      description: 'Código del pedido pendiente que se va a modificar (su stock reservado cuenta como disponible), o null si es un pedido nuevo.',
    },
  },
);

export const validador = z.object({ items: itemsValidos, codigo_pedido: codigoValido.nullable().optional() });

export async function ejecutar({ items, codigo_pedido }, { clienteId, conversacionId }) {
  const codigoPedido = codigo_pedido ?? null;
  const resumen = await actualizarPedidoEnCurso(conversacionId, items, { clienteId, codigoPedido });
  const nota = await notaDeVerificacion({ conversacionId, clienteId, resumen, codigoPedido });
  return nota ? { ...resumen, nota } : resumen;
}
