import { DEFINICIONES_HERRAMIENTAS, validarArgumentos } from './herramientas/index.js';
import { ErrorNegocio } from '../../compartido/errores.js';
import { medir } from '../../compartido/tiempos.js';

const ROLES = { usuario: 'user', asistente: 'assistant', sistema: 'developer' };

export function historialAEntrada(mensajes) {
  return mensajes.map((m) => ({ role: ROLES[m.rol], content: m.contenido }));
}

// Con store:false, el razonamiento solo se puede reenviar si viene cifrado.
function prepararParaReenvio(items) {
  return items.filter((i) => i.type !== 'reasoning' || i.encrypted_content);
}

async function ejecutarLlamada(llamada, ejecutores, logger) {
  let argumentos;
  try {
    argumentos = JSON.parse(llamada.arguments || '{}');
  } catch {
    return { ok: false, error: 'Los argumentos no son JSON válido.' };
  }

  const validacion = validarArgumentos(llamada.name, argumentos);
  if (!validacion.ok) return validacion;

  try {
    return await ejecutores[llamada.name](validacion.datos);
  } catch (error) {
    if (error instanceof ErrorNegocio) {
      return { ok: false, error: error.message, detalles: error.detalles };
    }
    logger?.error({ err: error, herramienta: llamada.name }, 'Falló la ejecución de una herramienta');
    return { ok: false, error: 'Error técnico al consultar el sistema. Pide disculpas y sugiere intentar más tarde.' };
  }
}

async function conversarConModelo({
  openai,
  modelo,
  esfuerzoRazonamiento,
  verbosidad,
  instrucciones,
  datosTurno,
  indicacion,
  historial,
  ejecutores,
  maxPasos = 6,
  logger,
}, llamadasRealizadas) {
  // Pegados a las instrucciones, los datos anulan la caché de OpenAI; al final, desplazan a la conversación.
  const entrada = historialAEntrada(historial).toSpliced(1, 0, { role: 'developer', content: datosTurno });
  if (indicacion) entrada.push({ role: 'developer', content: `Indicación para su último mensaje: ${indicacion}` });
  const usarRazonamiento = Boolean(esfuerzoRazonamiento);

  for (let paso = 1; paso <= maxPasos; paso++) {
    const ultimoPaso = paso === maxPasos;
    const respuesta = await medir('openai_modelo', () => openai.responses.create({
      model: modelo,
      instructions: instrucciones,
      input: entrada,
      tools: DEFINICIONES_HERRAMIENTAS,
      tool_choice: ultimoPaso ? 'none' : 'auto',
      parallel_tool_calls: true,
      store: false,
      ...(verbosidad && { text: { verbosity: verbosidad } }),
      ...(usarRazonamiento && {
        reasoning: { effort: esfuerzoRazonamiento },
        include: ['reasoning.encrypted_content'],
      }),
    }));

    const llamadas = respuesta.output.filter((i) => i.type === 'function_call');
    if (llamadas.length === 0) {
      return { texto: (respuesta.output_text ?? '').trim(), llamadas: llamadasRealizadas, pasos: paso };
    }

    entrada.push(...prepararParaReenvio(respuesta.output));

    const resultados = await Promise.all(llamadas.map((l) => ejecutarLlamada(l, ejecutores, logger)));

    llamadas.forEach((llamada, i) => {
      entrada.push({ type: 'function_call_output', call_id: llamada.call_id, output: JSON.stringify(resultados[i]) });
      llamadasRealizadas.push({ nombre: llamada.name, argumentos: llamada.arguments, resultado: resultados[i] });
    });
  }

  return { texto: '', llamadas: llamadasRealizadas, pasos: maxPasos };
}

export async function ejecutarAgente(opciones) {
  const llamadas = [];
  try {
    return await conversarConModelo(opciones, llamadas);
  } catch (error) {
    error.llamadas = llamadas;
    throw error;
  }
}
