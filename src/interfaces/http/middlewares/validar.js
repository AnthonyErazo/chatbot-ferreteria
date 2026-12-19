import { ErrorValidacion } from '../../../compartido/errores.js';

export const validar = (esquema, origen = 'body') => (req, _res, next) => {
  const resultado = esquema.safeParse(req[origen]);
  if (!resultado.success) {
    return next(
      new ErrorValidacion(
        'Datos de entrada inválidos',
        resultado.error.issues.map((i) => ({ campo: i.path.join('.'), mensaje: i.message })),
      ),
    );
  }
  req.validado = { ...(req.validado ?? {}), [origen]: resultado.data };
  next();
};
