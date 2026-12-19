import { z } from 'zod';
import { buscarEnFaq } from '../../baseConocimiento.js';
import { funcion } from './esquemas.js';

export const definicion = funcion(
  'buscar_informacion',
  'Busca en las preguntas frecuentes de la ferretería: servicios, entrega a domicilio, métodos de pago, horarios, requisitos para pedir y qué conviene usar para un trabajo. Úsala ante cualquier duda de ese tipo, salvo para qué sirve un producto ya encontrado: eso está en su descripción. Si piden una recomendación para un trabajo, úsala junto con buscar_para_proyecto para ofrecer lo que sí hay en el catálogo.',
  { consulta: { type: 'string', description: 'La duda del cliente reformulada como una pregunta clara y completa.' } },
);

export const validador = z.object({ consulta: z.string().trim().min(2).max(300) });

export async function ejecutar({ consulta }) {
  const resultados = await buscarEnFaq(consulta);
  return resultados.length
    ? { resultados }
    : { resultados: [], nota: 'No hay información sobre esto en la base de conocimiento.' };
}
