import express from 'express';
import helmet from 'helmet';
import { messengerConfigurado } from '../../config/env.js';
import { crearRutas } from './rutas.js';
import { idPeticion, manejarErrores, rutaNoEncontrada } from './middlewares/manejoErrores.js';

export function crearApp({ messengerHabilitado = messengerConfigurado, cola } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(idPeticion);
  app.use(
    express.json({
      limit: '200kb',
      // La firma de Meta se calcula sobre los bytes exactos.
      verify: (req, _res, buffer) => {
        req.cuerpoCrudo = buffer;
      },
    }),
  );

  app.use(crearRutas({ messengerHabilitado, cola }));
  app.use(rutaNoEncontrada);
  app.use(manejarErrores);
  return app;
}
