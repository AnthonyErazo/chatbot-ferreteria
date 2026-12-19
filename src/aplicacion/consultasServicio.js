import { pool } from '../infraestructura/mysql/conexion.js';
import { qdrant } from '../infraestructura/qdrant/cliente.js';
import { buscarClientePorExterno } from '../infraestructura/mysql/clientesRepositorio.js';
import { listarMensajesCliente } from '../infraestructura/mysql/mensajesRepositorio.js';
import { listarProductos } from '../infraestructura/mysql/productosRepositorio.js';
import { listarPedidos, obtenerPedidoPorCodigo } from '../infraestructura/mysql/pedidosRepositorio.js';
import { listarConsultasPendientes } from '../infraestructura/mysql/consultasRepositorio.js';
import { listarSolicitudesAbiertas } from '../infraestructura/mysql/solicitudesRepositorio.js';
import { ErrorNoEncontrado } from '../compartido/errores.js';

// Pide una fila de más para saber si hay otra página sin contar toda la tabla.
async function paginar(listar, { pagina, limite, ...filtros }) {
  const filas = await listar({ ...filtros, limite: limite + 1, desde: (pagina - 1) * limite });
  return { filas: filas.slice(0, limite), paginacion: { pagina, limite, hay_mas: filas.length > limite } };
}

export async function historialDeCliente(canal, idExterno, opciones) {
  const cliente = await buscarClientePorExterno(canal, idExterno);
  if (!cliente) throw new ErrorNoEncontrado('Cliente no encontrado');
  const { filas, paginacion } = await paginar((rango) => listarMensajesCliente(cliente.id, rango), opciones);
  return { cliente, mensajes: filas.reverse(), paginacion };
}

export async function pedidoPorCodigo(codigo) {
  const pedido = await obtenerPedidoPorCodigo(codigo);
  if (!pedido) throw new ErrorNoEncontrado('Pedido no encontrado');
  return pedido;
}

export const paginaDeProductos = (opciones) => paginar(listarProductos, opciones);
export const paginaDePedidos = (opciones) => paginar(listarPedidos, opciones);
export const paginaDeConsultasPendientes = (opciones) => paginar(listarConsultasPendientes, opciones);
export const paginaDeSolicitudes = (opciones) => paginar(listarSolicitudesAbiertas, opciones);

async function revisar(fn) {
  try {
    return (await fn()) === 'error' ? 'error' : 'ok';
  } catch {
    return 'error';
  }
}

export async function estadoDelSistema(cola) {
  const [mysql, vectorial, estadoCola] = await Promise.all([
    revisar(() => pool.query('SELECT 1')),
    revisar(() => qdrant.getCollections()),
    revisar(() => cola?.estado() ?? 'ok'),
  ]);
  const ok = [mysql, vectorial, estadoCola].every((e) => e === 'ok');
  return { ok, estado: ok ? 'ok' : 'degradado', mysql, qdrant: vectorial, cola: `${cola?.tipo ?? 'sin cola'}: ${estadoCola}` };
}
