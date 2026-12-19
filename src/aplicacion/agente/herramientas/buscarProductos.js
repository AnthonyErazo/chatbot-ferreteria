import { z } from 'zod';
import { buscarProductos, productosPorPrecio } from '../../pedidosServicio.js';
import { nombraElProducto } from '../../../dominio/producto.js';
import { funcion } from './esquemas.js';

const ORDENES = ['parecido', 'menor_precio', 'mayor_precio'];
const POR_PRECIO = {
  menor_precio: (a, b) => a.precio - b.precio,
  mayor_precio: (a, b) => b.precio - a.precio,
};

export const definicion = funcion(
  'buscar_productos',
  'Busca UN producto del catálogo por nombre o descripción y devuelve los más parecidos con producto_id, precio y stock. Úsala cuando el cliente nombre o describa un producto que aún no tiene producto_id en los datos del turno; para varios productos, haz una llamada por cada uno a la vez. Para un trabajo o proyecto usa buscar_para_proyecto. Puede devolver parecidos que no sirven: ofrece solo los que encajen. Si no hay coincidencias, ese producto no está en stock. Para saber qué es lo más barato o lo más caro de toda la tienda, usa consulta null con el orden por precio.',
  {
    consulta: { type: ['string', 'null'], description: 'Nombre común y corregido de un solo producto, por ejemplo "cinta métrica 5 metros", o null para toda la tienda.' },
    orden: { type: 'string', enum: ORDENES, description: 'parecido, salvo que pida lo más barato o lo más caro.' },
  },
);

export const validador = z
  .object({ consulta: z.string().trim().min(2).max(150).nullable(), orden: z.enum(ORDENES).default('parecido') })
  .refine((a) => a.consulta || a.orden !== 'parecido', { message: 'consulta es obligatoria si no ordenas por precio' });

async function encontrar(consulta, orden) {
  if (!consulta) return productosPorPrecio(orden === 'mayor_precio');
  const productos = await buscarProductos(consulta);
  return orden === 'parecido' ? productos : productos.toSorted(POR_PRECIO[orden]);
}

function notaDeBusqueda(consulta, productos) {
  if (!consulta) return 'Es de toda la tienda. Si preguntó por un tipo de producto, busca otra vez con su nombre.';
  const conEseNombre = productos.filter((p) => nombraElProducto(consulta, p.nombre));
  if (conEseNombre.length === 0) return 'Ninguno se llama así. Si no sirven para lo mismo, di que no lo tenemos en stock por ahora; no lo anotes como consulta pendiente.';
  const disponible = conEseNombre.find((p) => p.stock_disponible > 0);
  return disponible ? `Sí hay: ${disponible.nombre}. No digas que no lo tenemos; si no sirve para lo que pide, explica por qué.` : null;
}

export async function ejecutar({ consulta, orden }) {
  const productos = await encontrar(consulta, orden);
  const nota = notaDeBusqueda(consulta, productos);
  return nota ? { productos, nota } : { productos };
}
