import crypto from 'node:crypto';
import { env } from '../../../config/env.js';
import { ErrorNoAutorizado } from '../../../compartido/errores.js';

export function exigirApiKey(req, _res, next) {
  const recibida = Buffer.from(req.get('x-api-key') ?? '');
  const esperada = Buffer.from(env.API_KEY);
  if (recibida.length !== esperada.length || !crypto.timingSafeEqual(recibida, esperada)) {
    return next(new ErrorNoAutorizado('API key inválida o ausente'));
  }
  next();
}
