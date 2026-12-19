import { z } from 'zod';
import { registrarConsultaPendiente } from '../../../infraestructura/mysql/consultasRepositorio.js';
import { funcion } from './esquemas.js';

export const definicion = funcion(
  'registrar_consulta_pendiente',
  'Anota una duda sobre la ferretería que tus otras herramientas no respondieron, para que el equipo la conteste luego. Úsala justo antes de responder con la frase de "no cuento con la información". No la uses para productos que no están en el catálogo, para trabajos o proyectos (ahí sugiere productos) ni si la descripción del producto ya da a entender la respuesta (por ejemplo, "para carpintería" responde si sirve para madera).',
  { pregunta: { type: 'string', description: 'La duda del cliente reformulada como una pregunta clara y completa.' } },
);

export const validador = z.object({ pregunta: z.string().trim().min(3).max(500) });

export async function ejecutar({ pregunta }, { clienteId, conversacionId }) {
  await registrarConsultaPendiente({ clienteId, conversacionId, pregunta });
  return { ok: true, nota: 'Anotada. Responde al cliente exactamente con la frase de "no cuento con la información".' };
}
