import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { procesarMensaje } from '../../aplicacion/conversacionServicio.js';
import { registrarEntrega } from '../../infraestructura/mysql/mensajesRepositorio.js';
import { prepararMensajes } from '../../infraestructura/openai/transcripcion.js';
import { ErrorNoAutorizado } from '../../compartido/errores.js';
import { firmaValida } from './firma.js';
import { enviarAccion, enviarTexto } from '../../infraestructura/messenger/messengerCliente.js';

const MAX_CARACTERES = 1000;
const RESPUESTA_ADJUNTO =
  'Por ahora puedo leer mensajes de texto y escuchar notas de voz, pero no ver imágenes ni archivos. ¿Me cuentas tu consulta, por favor?';

export function verificarWebhook(req, res) {
  const modo = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const reto = req.query['hub.challenge'];
  if (modo === 'subscribe' && token && token === env.META_VERIFY_TOKEN) {
    logger.info('Webhook de Messenger verificado');
    return res.status(200).type('text/plain').send(String(reto));
  }
  return res.sendStatus(403);
}

export function validarFirmaMeta(req, _res, next) {
  if (!firmaValida(req.cuerpoCrudo, req.get('x-hub-signature-256'), env.META_APP_SECRET)) {
    return next(new ErrorNoAutorizado('Firma de Meta inválida'));
  }
  next();
}

const EXTENSIONES_AUDIO = /\.(m4a|mp3|mp4|mpeg|mpga|ogg|oga|opus|wav|webm|aac|flac)$/i;

function esArchivoDeAudio(adjunto) {
  if (adjunto.type !== 'file' || !adjunto.payload?.url) return false;
  try {
    return EXTENSIONES_AUDIO.test(new URL(adjunto.payload.url).pathname);
  } catch {
    return false;
  }
}

export function interpretarEvento(evento) {
  const psid = evento.sender?.id;
  if (!psid) return null;

  if (evento.message) {
    if (evento.message.is_echo) return null;
    const { mid, text, attachments } = evento.message;
    if (text?.trim()) return { psid, mid, texto: text.trim().slice(0, MAX_CARACTERES) };
    const audio = attachments?.find((a) => (a.type === 'audio' && a.payload?.url) || esArchivoDeAudio(a));
    if (audio) return { psid, mid, audioUrl: audio.payload.url };
    if (attachments?.length) return { psid, mid, adjunto: true };
    return null;
  }

  if (evento.postback) {
    const { payload, title, mid } = evento.postback;
    const texto = payload === 'GET_STARTED' ? 'Hola' : title || payload;
    return texto ? { psid, mid: mid ?? null, texto: String(texto).slice(0, MAX_CARACTERES) } : null;
  }

  return null;
}

async function entregar(psid, { respuestas, mensajeId }, { reintento }) {
  try {
    for (const respuesta of respuestas) await enviarTexto(psid, respuesta);
  } catch (error) {
    await registrarEntrega(mensajeId, false);
    throw error;
  }
  if (reintento) await registrarEntrega(mensajeId, true);
}

export async function atenderTurno(psid, mensajes, { reintento = false } = {}) {
  await enviarAccion(psid, 'typing_on');
  try {
    const textos = await prepararMensajes(mensajes, { maxCaracteres: MAX_CARACTERES });
    const turno = await procesarMensaje({
      canal: 'messenger',
      idExterno: psid,
      mensajes: textos,
      reintento,
    });
    if (!turno.duplicado) await entregar(psid, turno, { reintento });
  } finally {
    await enviarAccion(psid, 'typing_off');
  }
}

export function crearReceptorEventos(cola) {
  return async function recibirEventos(req, res) {
    const cuerpo = req.body;
    if (cuerpo?.object !== 'page') return res.sendStatus(404);

    const eventos = (cuerpo.entry ?? [])
      .flatMap((e) => e.messaging ?? [])
      .sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0))
      .map(interpretarEvento)
      .filter(Boolean);

    for (const evento of eventos) {
      if (evento.adjunto) {
        enviarTexto(evento.psid, RESPUESTA_ADJUNTO).catch((error) =>
          logger.error({ err: error }, 'No se pudo responder un adjunto'),
        );
      } else {
        await cola.agregar(evento);
      }
    }
    res.sendStatus(200);
  };
}
