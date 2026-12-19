import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { dividirTexto } from '../../compartido/texto.js';

const URL_SEND_API = () => `${env.META_GRAPH_URL}/${env.META_GRAPH_VERSION}/me/messages`;

// Permiso, token, política o cliente no disponible: insistir no sirve y puede alargar un bloqueo.
const CODIGOS_DEFINITIVOS = new Set([10, 190, 200, 368, 551]);

async function llamarSendApi(cuerpo, intento = 1) {
  const url = `${URL_SEND_API()}?access_token=${encodeURIComponent(env.META_PAGE_ACCESS_TOKEN)}`;
  const respuesta = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10_000),
  });

  if (respuesta.ok) return;

  const detalle = await respuesta.json().catch(() => ({}));
  if ((respuesta.status >= 500 || respuesta.status === 429) && intento < 2) {
    await new Promise((r) => setTimeout(r, 800));
    return llamarSendApi(cuerpo, intento + 1);
  }
  logger.error({ estado: respuesta.status, error: detalle?.error }, 'Error en la Send API de Messenger');
  const error = new Error(`Send API respondió ${respuesta.status}`);
  error.definitivo = CODIGOS_DEFINITIVOS.has(detalle?.error?.code);
  throw error;
}

export async function enviarTexto(psid, texto) {
  for (const parte of dividirTexto(texto, 1900)) {
    await llamarSendApi({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: parte } });
  }
}

export async function enviarAccion(psid, accion) {
  try {
    await llamarSendApi({ recipient: { id: psid }, sender_action: accion });
  } catch {
  }
}
