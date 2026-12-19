import { z } from 'zod';
import { procesarMensaje } from '../../aplicacion/conversacionServicio.js';
import * as consultas from '../../aplicacion/consultasServicio.js';

export const esquemaChat = z.object({
  usuario_id: z.string().trim().min(1).max(64),
  mensaje: z.string().trim().min(1).max(1000),
});

export const esquemaUsuario = z.object({ usuarioId: z.string().trim().min(1).max(64) });
export const esquemaCodigo = z.object({ codigo: z.string().regex(/^PED-\d{6,}$/) });
export const esquemaPagina = z.object({
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
  limite: z.coerce.number().int().min(1).max(100).default(50),
});
export const esquemaFiltroPedidos = esquemaPagina.extend({
  estado: z.enum(['pendiente', 'confirmado', 'entregado', 'cancelado']).optional(),
});

export async function chat(req, res) {
  const { usuario_id, mensaje } = req.validado.body;
  const { respuestas } = await procesarMensaje({ canal: 'api', idExterno: usuario_id, texto: mensaje });
  res.json({ respuestas });
}

export async function historial(req, res) {
  res.json(await consultas.historialDeCliente('api', req.validado.params.usuarioId, req.validado.query));
}

export async function productos(req, res) {
  const { filas, paginacion } = await consultas.paginaDeProductos(req.validado.query);
  res.json({ productos: filas, paginacion });
}

export async function pedidos(req, res) {
  const { filas, paginacion } = await consultas.paginaDePedidos(req.validado.query);
  res.json({ pedidos: filas, paginacion });
}

export async function pedido(req, res) {
  res.json({ pedido: await consultas.pedidoPorCodigo(req.validado.params.codigo) });
}

export async function consultasPendientes(req, res) {
  const { filas, paginacion } = await consultas.paginaDeConsultasPendientes(req.validado.query);
  res.json({ consultas: filas, paginacion });
}

export async function solicitudes(req, res) {
  const { filas, paginacion } = await consultas.paginaDeSolicitudes(req.validado.query);
  res.json({ solicitudes: filas, paginacion });
}

export function crearSalud(cola) {
  return async function salud(_req, res) {
    const { ok, ...estado } = await consultas.estadoDelSistema(cola);
    res.status(ok ? 200 : 503).json(estado);
  };
}
