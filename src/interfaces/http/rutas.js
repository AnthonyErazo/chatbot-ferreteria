import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import * as api from './apiControlador.js';
import { crearReceptorEventos, validarFirmaMeta, verificarWebhook } from '../messenger/webhookControlador.js';
import { exigirApiKey } from './middlewares/apiKey.js';
import { validar } from './middlewares/validar.js';

export function crearRutas({ messengerHabilitado, cola }) {
  const rutas = Router();

  rutas.get('/health', api.crearSalud(cola));

  if (messengerHabilitado) {
    rutas.get('/webhook', verificarWebhook);
    rutas.post('/webhook', validarFirmaMeta, crearReceptorEventos(cola));
  }

  const conPagina = validar(api.esquemaPagina, 'query');
  const v1 = Router();
  v1.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));
  v1.use(exigirApiKey);
  v1.post('/chat', validar(api.esquemaChat), api.chat);
  v1.get('/clientes/:usuarioId/historial', validar(api.esquemaUsuario, 'params'), conPagina, api.historial);
  v1.get('/productos', conPagina, api.productos);
  v1.get('/pedidos', validar(api.esquemaFiltroPedidos, 'query'), api.pedidos);
  v1.get('/pedidos/:codigo', validar(api.esquemaCodigo, 'params'), api.pedido);
  v1.get('/consultas-pendientes', conPagina, api.consultasPendientes);
  v1.get('/solicitudes', conPagina, api.solicitudes);
  rutas.use('/api/v1', v1);

  return rutas;
}
