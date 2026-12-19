import { z } from 'zod';

export const codigoPedido = { type: 'string', description: 'Código del pedido, por ejemplo PED-000012.' };

export const esquemaItems = {
  type: 'array',
  description: 'Productos con su cantidad.',
  items: {
    type: 'object',
    properties: {
      producto_id: { type: 'integer', description: 'producto_id devuelto por buscar_productos o que figura en los datos del turno.' },
      cantidad: { type: 'number', description: 'Cantidad tal como la pidió el cliente, sin redondear: "medio fierro" es 0.5 y "media docena" es 6. "Fierro de media" es la medida 1/2", no la cantidad.' },
    },
    required: ['producto_id', 'cantidad'],
    additionalProperties: false,
  },
};

const UNIDADES_ENTERAS = 'debe ser entera: dile al cliente que no vendemos fracciones de ese producto y pregunta cuántas unidades enteras quiere, sin redondear por él';

export const itemsValidos = z.array(
  z.object({ producto_id: z.number().int().positive(), cantidad: z.number().int(UNIDADES_ENTERAS).positive().max(1000) }),
).min(1).max(20);

export const codigoValido = z.string().trim().toUpperCase().max(20);

export function funcion(name, description, properties) {
  return {
    type: 'function',
    name,
    description,
    strict: true,
    parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
  };
}
