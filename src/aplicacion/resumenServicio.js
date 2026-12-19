import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { INSTRUCCIONES_RESUMEN } from './agente/prompt.js';
import { openai } from '../infraestructura/openai/cliente.js';
import { guardarResumen, obtenerConversacion } from '../infraestructura/mysql/conversacionesRepositorio.js';
import { mensajesFueraDeContexto } from '../infraestructura/mysql/mensajesRepositorio.js';

export async function actualizarResumenSiHaceFalta(conversacionId) {
  try {
    const conversacion = await obtenerConversacion(conversacionId);
    const pendientes = await mensajesFueraDeContexto(
      conversacionId,
      env.MAX_MENSAJES_CONTEXTO,
      conversacion.resumen_hasta_id ?? 0,
    );
    if (pendientes.length === 0) return false;

    const transcripcion = pendientes
      .map((m) => `${m.rol === 'usuario' ? 'Cliente' : 'Asistente'}: ${m.contenido}`)
      .join('\n');
    const respuesta = await openai.responses.create({
      model: env.OPENAI_MODEL,
      instructions: INSTRUCCIONES_RESUMEN,
      input: `Resumen anterior: ${conversacion.resumen || 'ninguno'}\n\nMensajes nuevos:\n${transcripcion}`,
      store: false,
      ...(env.OPENAI_REASONING_EFFORT && { reasoning: { effort: 'low' } }),
    });

    const resumen = (respuesta.output_text ?? '').trim();
    if (!resumen) return false;
    await guardarResumen(conversacionId, resumen, pendientes.at(-1).id);
    logger.info({ conversacionId, mensajes: pendientes.length }, 'Resumen de conversación actualizado');
    return true;
  } catch (error) {
    logger.warn({ err: error, conversacionId }, 'No se pudo actualizar el resumen');
    return false;
  }
}
