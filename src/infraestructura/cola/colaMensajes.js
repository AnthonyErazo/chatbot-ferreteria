import { Queue, UnrecoverableError, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';

const NOMBRE_COLA = 'mensajes-entrantes';
const clavePendientes = (psid) => `chatbot:pendientes:${psid}`;
const claveLote = (psid) => `chatbot:lote:${psid}`;

export function crearColaMensajes({ procesar, esperaMs = env.ESPERA_AGRUPACION_MS }) {
  return env.REDIS_URL ? colaRedis({ procesar, esperaMs }) : colaMemoria({ procesar, esperaMs });
}

function colaMemoria({ procesar, esperaMs }) {
  const pendientes = new Map();
  const enCurso = new Map();

  async function vaciar(psid) {
    await enCurso.get(psid);
    const entrada = pendientes.get(psid);
    if (!entrada) return;
    pendientes.delete(psid);
    const turno = procesar(psid, entrada.mensajes)
      .catch((error) => logger.error({ err: error, psid }, 'Error al procesar mensajes de la cola'))
      .finally(() => enCurso.delete(psid));
    enCurso.set(psid, turno);
    await turno;
  }

  return {
    tipo: 'memoria',
    async agregar({ psid, mid, texto, audioUrl }) {
      const entrada = pendientes.get(psid) ?? { mensajes: [] };
      clearTimeout(entrada.temporizador);
      entrada.mensajes.push({ mid, texto, audioUrl });
      entrada.temporizador = setTimeout(() => vaciar(psid), esperaMs);
      pendientes.set(psid, entrada);
    },
    async estado() {
      return 'ok';
    },
    async cerrar() {
      for (const { temporizador } of pendientes.values()) clearTimeout(temporizador);
      await Promise.all(enCurso.values());
    },
  };
}

function colaRedis({ procesar, esperaMs }) {
  const conexion = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const conexionWorker = conexion.duplicate();
  const cola = new Queue(NOMBRE_COLA, { connection: conexion });

  async function atenderLote(psid, opciones) {
    const crudos = await conexion.lrange(claveLote(psid), 0, -1);
    if (crudos.length === 0) return;
    await procesar(psid, crudos.map((c) => JSON.parse(c)), opciones);
    await conexion.del(claveLote(psid));
  }

  const worker = new Worker(
    NOMBRE_COLA,
    async (trabajo) => {
      const { psid } = trabajo.data;
      try {
        // Un lote que sigue aquí es de un turno que falló o se cortó.
        await atenderLote(psid, { reintento: true });
        if (await conexion.exists(clavePendientes(psid))) {
          await conexion.rename(clavePendientes(psid), claveLote(psid));
          await atenderLote(psid, { reintento: false });
        }
      } catch (error) {
        const esElUltimo = trabajo.attemptsMade + 1 >= trabajo.opts.attempts;
        if (error.definitivo || esElUltimo) await conexion.del(claveLote(psid));
        throw error.definitivo ? new UnrecoverableError(error.message) : error;
      }
    },
    { connection: conexionWorker, concurrency: env.COLA_CONCURRENCIA, lockDuration: 15_000, stalledInterval: 5_000 },
  );
  worker.on('failed', (trabajo, error) =>
    logger.error({ err: error, psid: trabajo?.data?.psid, intento: trabajo?.attemptsMade }, 'Falló un turno de la cola'),
  );

  return {
    tipo: 'redis',
    async agregar({ psid, mid, texto, audioUrl }) {
      await conexion.rpush(clavePendientes(psid), JSON.stringify({ mid, texto, audioUrl }));
      await cola.add(
        'turno',
        { psid },
        {
          delay: esperaMs,
          deduplication: { id: psid, reschedule: true, keepLastIfActive: true },
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: 1000,
          removeOnFail: 5000,
        },
      );
    },
    async estado() {
      return (await conexion.ping()) === 'PONG' ? 'ok' : 'error';
    },
    async cerrar() {
      await worker.close();
      await cola.close();
      await Promise.all([conexion.quit(), conexionWorker.quit()]);
    },
  };
}
