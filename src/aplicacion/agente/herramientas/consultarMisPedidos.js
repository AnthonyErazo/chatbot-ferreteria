import { z } from 'zod';
import { consultarHistorial, consultarPedidos } from '../../pedidosServicio.js';
import { codigoValido, funcion } from './esquemas.js';

export const definicion = funcion(
  'consultar_mis_pedidos',
  'Devuelve los últimos pedidos del cliente, del más antiguo al más nuevo, con código, estado, total y productos, y cuántos tiene en total y por estado. Úsala cuando pida su historial, cuántos pedidos hizo, cuáles canceló o cuál fue el primero, o cuando hable de un pedido que no figura en los datos del turno. Al mostrar el historial, pon un pedido por línea y usa el conteo.',
  { codigo: { type: ['string', 'null'], description: 'Código de un pedido específico, o null para ver los últimos.' } },
);

export const validador = z.object({ codigo: codigoValido.nullable() });

export async function ejecutar({ codigo }, { clienteId }) {
  const historial = codigo ? { pedidos: await consultarPedidos({ clienteId, codigo }) } : await consultarHistorial({ clienteId });
  const { pedidos, conteo } = historial;
  if (pedidos.length === 0) return { pedidos, nota: 'El cliente no tiene pedidos registrados con esos datos.' };
  if (!conteo || conteo.total === pedidos.length) return historial;
  return { ...historial, nota: `Si pide su historial, empieza con "Tienes ${conteo.total} pedidos, estos son los ${pedidos.length} últimos:" y al final ofrece buscar otro si te pasa el código.` };
}
