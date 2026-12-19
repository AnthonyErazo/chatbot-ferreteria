import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: ['*.celular', '*.direccion', '*.access_token', 'req.headers.authorization', 'req.headers["x-api-key"]'],
    censor: '[oculto]',
  },
  transport: env.NODE_ENV === 'development' ? { target: 'pino-pretty', options: { colorize: true } } : undefined,
});
