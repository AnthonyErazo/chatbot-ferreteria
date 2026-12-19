import { z } from 'zod';
import { buscarProductos } from '../../pedidosServicio.js';
import { nombraElProducto } from '../../../dominio/producto.js';
import { funcion } from './esquemas.js';

const MINIMO_DE_PRODUCTOS = 2;
const MAXIMO_DE_PARECIDOS = 2;
const PASOS = {
  medir: 'cinta métrica',
  proteger: 'guantes de seguridad',
  perforar: 'taladro',
  unir: 'clavos',
  ajustar: 'llave para tuberías',
  acabado: 'pintura',
};

export const definicion = funcion(
  'buscar_para_proyecto',
  'Busca de una vez lo que sirve para un trabajo, arreglo o proyecto del cliente. Úsala siempre que cuente qué va a hacer o pregunte qué usar. Si va a reparar una tubería o un caño, llena siempre "ajustar". Devuelve los productos en stock con su precio y lo que no se encontró.',
  {
    materiales: { type: 'array', items: { type: 'string' }, description: 'Uno a cinco materiales principales, cada uno con su nombre común, por ejemplo "cemento".' },
    ...Object.fromEntries(Object.entries(PASOS).map(([paso, ejemplo]) => [
      paso,
      { type: ['string', 'null'], description: `Un solo producto para ese paso, por ejemplo "${ejemplo}". Usa null solo si el trabajo no tiene ese paso.` },
    ])),
  },
);

const busqueda = z.string().trim().min(2).max(100);

export const validador = z.object({
  materiales: z.array(busqueda).max(5),
  ...Object.fromEntries(Object.keys(PASOS).map((paso) => [paso, busqueda.nullable()])),
});

async function buscar(necesidad) {
  const productos = (await buscarProductos(necesidad)).filter((p) => p.stock_disponible > 0);
  const exactos = productos.filter((p) => nombraElProducto(necesidad, p.nombre));
  return { necesidad, exactos, parecidos: exactos.length ? [] : productos.slice(0, MAXIMO_DE_PARECIDOS) };
}

const nombres = (productos) => productos.map((p) => p.nombre).join(', ');

function notaDeProyecto(exactos, basicos) {
  const hay = exactos.length ? `Sí hay: ${nombres(exactos)}. No digas que falta nada de eso. ` : '';
  const otros = basicos.length ? `También hay: ${nombres(basicos)}. Sugiere los que sirvan en este trabajo. ` : '';
  return `${hay}${otros}Primera frase: los productos que ayudan en algún paso del trabajo, con su precio y para qué. Última frase: lo que falta, solo si está en no_encontrado.`;
}

const sinRepetir = (productos) => [...new Map(productos.map((p) => [p.producto_id, p])).values()];

export async function ejecutar({ materiales, ...pasos }) {
  const necesidades = [...new Set([...materiales, ...Object.values(pasos).filter(Boolean)])];
  const resultados = await Promise.all(necesidades.map(buscar));
  const exactos = sinRepetir(resultados.flatMap((r) => r.exactos));

  // El modelo a veces deja pasos vacíos y se queda sin nada que sugerir.
  const pasosVacios = exactos.length < MINIMO_DE_PRODUCTOS ? Object.keys(PASOS).filter((paso) => !pasos[paso]) : [];
  const basicos = (await Promise.all(pasosVacios.map((paso) => buscar(PASOS[paso])))).flatMap((r) => r.exactos);

  return {
    productos: sinRepetir([...exactos, ...basicos, ...resultados.flatMap((r) => r.parecidos)]),
    no_encontrado: resultados.filter((r) => r.exactos.length === 0).map((r) => r.necesidad),
    nota: notaDeProyecto(exactos, basicos),
  };
}
