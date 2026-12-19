import { env, messengerConfigurado } from './config/env.js';
import { logger } from './config/logger.js';
import { pool } from './infraestructura/mysql/conexion.js';
import { crearApp } from './interfaces/http/app.js';
import { crearColaMensajes } from './infraestructura/cola/colaMensajes.js';
import { atenderTurno } from './interfaces/messenger/webhookControlador.js';

const cola = crearColaMensajes({ procesar: atenderTurno });
const app = crearApp({ cola });
const servidor = app.listen(env.PORT, () => {
  logger.info(`Chatbot escuchando en http://localhost:${env.PORT} (modelo ${env.OPENAI_MODEL}, cola ${cola.tipo})`);
  if (!messengerConfigurado) logger.warn('Messenger no está configurado: solo funciona la API /api/v1/chat');
});

async function apagar(senal) {
  logger.info(`Recibida ${senal}, cerrando...`);
  servidor.close(async () => {
    await cola.cerrar().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', apagar);
process.on('SIGTERM', apagar);
process.on('unhandledRejection', (error) => logger.error({ err: error }, 'Promesa rechazada sin manejar'));
