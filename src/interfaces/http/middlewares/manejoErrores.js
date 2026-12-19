import { randomUUID } from 'node:crypto';
import { env } from '../../../config/env.js';
import { logger } from '../../../config/logger.js';
import { AppError } from '../../../compartido/errores.js';

export function idPeticion(req, res, next) {
  req.id = req.get('x-request-id') ?? randomUUID();
  res.set('x-request-id', req.id);
  next();
}

export function rutaNoEncontrada(req, res) {
  res.status(404).json({ error: { codigo: 'NO_ENCONTRADO', mensaje: `Ruta ${req.method} ${req.path} no existe` } });
}

export function manejarErrores(error, req, res, _next) {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { codigo: 'JSON_INVALIDO', mensaje: 'El cuerpo no es JSON válido' } });
  }

  if (error instanceof AppError) {
    if (error.estado >= 500) logger.error({ err: error, reqId: req.id }, error.message);
    else logger.warn({ codigo: error.codigo, reqId: req.id, ruta: req.path }, error.message);
    return res.status(error.estado).json({
      error: { codigo: error.codigo, mensaje: error.message, detalles: error.detalles },
    });
  }

  logger.error({ err: error, reqId: req.id, ruta: req.path }, 'Error no controlado');
  return res.status(500).json({
    error: {
      codigo: 'ERROR_INTERNO',
      mensaje: 'Ocurrió un error inesperado',
      ...(env.NODE_ENV !== 'production' && { detalle: error.message }),
      reqId: req.id,
    },
  });
}
