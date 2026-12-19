import { toFile } from 'openai';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { openai } from './cliente.js';

export const PREFIJO_AUDIO = '[Nota de voz transcrita]';
export const AUDIO_NO_ENTENDIDO = '[Nota de voz que no se pudo escuchar]';

export function hostPermitido(url, hosts = env.META_HOSTS_ADJUNTOS) {
  let destino;
  try {
    destino = new URL(url);
  } catch {
    return false;
  }
  const nombre = destino.hostname.toLowerCase();
  const esLocal = ['localhost', '127.0.0.1'].includes(nombre);
  if (destino.protocol !== 'https:' && !(esLocal && hosts.includes(nombre))) return false;
  return hosts.some((h) => nombre === h || nombre.endsWith(`.${h}`));
}

async function descargar(url) {
  if (!hostPermitido(url)) throw new Error(`Host de adjunto no permitido: ${new URL(url).hostname}`);
  const maxBytes = env.MAX_AUDIO_MB * 1024 * 1024;
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!respuesta.ok) throw new Error(`No se pudo descargar el audio (HTTP ${respuesta.status})`);
  if (Number(respuesta.headers.get('content-length') ?? 0) > maxBytes) throw new Error('Audio demasiado grande');
  const datos = Buffer.from(await respuesta.arrayBuffer());
  if (datos.length > maxBytes) throw new Error('Audio demasiado grande');
  return datos;
}

// OpenAI rechaza el audio si la extensión no coincide con el contenido.
export function detectarFormatoAudio(datos, url = '') {
  const inicio = (n) => datos.subarray(0, n).toString('latin1');
  if (inicio(3) === 'ID3' || (datos[0] === 0xff && (datos[1] & 0xe0) === 0xe0)) return 'mp3';
  if (inicio(4) === 'OggS') return 'ogg';
  if (inicio(4) === 'RIFF' && datos.subarray(8, 12).toString('latin1') === 'WAVE') return 'wav';
  if (inicio(4) === 'fLaC') return 'flac';
  if (datos.subarray(4, 8).toString('latin1') === 'ftyp') return 'mp4';
  if (datos[0] === 0x1a && datos[1] === 0x45 && datos[2] === 0xdf && datos[3] === 0xa3) return 'webm';
  return extensionAudio(url);
}

export function extensionAudio(url) {
  try {
    const coincidencia = new URL(url).pathname.match(/\.([a-z0-9]{2,5})$/i);
    return coincidencia ? coincidencia[1].toLowerCase() : 'mp4';
  } catch {
    return 'mp4';
  }
}

export async function transcribirAudio(url) {
  try {
    const datos = await descargar(url);
    const archivo = await toFile(datos, `nota-de-voz.${detectarFormatoAudio(datos, url)}`);
    const resultado = await openai.audio.transcriptions.create({ model: env.OPENAI_TRANSCRIPTION_MODEL, file: archivo });
    const texto = (resultado.text ?? '').trim();
    return texto || null;
  } catch (error) {
    logger.warn({ err: error }, 'No se pudo transcribir la nota de voz');
    return null;
  }
}

export async function prepararMensajes(mensajes, { transcribir = transcribirAudio, maxCaracteres = 1000 } = {}) {
  return Promise.all(
    mensajes.map(async (m) => {
      if (!m.audioUrl) return { mid: m.mid, texto: m.texto };
      const texto = await transcribir(m.audioUrl);
      return { mid: m.mid, texto: texto ? `${PREFIJO_AUDIO} ${texto}`.slice(0, maxCaracteres) : AUDIO_NO_ENTENDIDO };
    }),
  );
}
