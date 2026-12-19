import { enTransaccion } from '../infraestructura/mysql/conexion.js';
import { actualizarDatosCliente } from '../infraestructura/mysql/clientesRepositorio.js';
import {
  actualizarTotal,
  borrarDetalle,
  buscarIdPedidoCliente,
  cantidadesReservadasPedido,
  contarPedidosCliente,
  insertarDetalle,
  insertarPedido,
  listarPedidosCliente,
  marcarCancelado,
  obtenerDetallePedido,
  obtenerPedidoParaActualizar,
  pedidosPendientesDeConversacion,
} from '../infraestructura/mysql/pedidosRepositorio.js';
import { guardarPedidoEnCurso } from '../infraestructura/mysql/conversacionesRepositorio.js';
import { descontarStock, listarProductosPorPrecio, obtenerProductosPorIds, reponerStock } from '../infraestructura/mysql/productosRepositorio.js';
import { guardarSolicitud } from '../infraestructura/mysql/solicitudesRepositorio.js';
import { buscarCandidatosProductos } from './baseConocimiento.js';
import { ErrorNegocio } from '../compartido/errores.js';
import { ESTADO_PEDIDO, agruparItems, armarResumen, detalleParaGuardar, exigirPendiente, validarDatosEntrega } from '../dominio/pedido.js';
import { medir } from '../compartido/tiempos.js';

const aVista = (p) => ({
  producto_id: p.id,
  nombre: p.nombre,
  descripcion: p.descripcion,
  precio: p.precio,
  stock_disponible: p.stock,
  unidad: p.unidad,
});

export async function buscarProductos(consulta) {
  const candidatos = await buscarCandidatosProductos(consulta);
  const productos = await medir('mysql', () => obtenerProductosPorIds(candidatos.map((c) => c.id)));
  const porId = new Map(productos.map((p) => [p.id, p]));
  return candidatos
    .filter((c) => porId.has(c.id))
    .map((c) => ({ ...aVista(porId.get(c.id)), similitud: c.similitud, coincide_por_palabras: c.por_palabras }));
}

export async function productosPorPrecio(descendente) {
  return (await medir('mysql', () => listarProductosPorPrecio(descendente))).map(aVista);
}

export async function verificarDisponibilidad(items, { clienteId = null, codigoPedido = null } = {}) {
  const agrupados = agruparItems(items);
  const productos = await obtenerProductosPorIds(agrupados.map((i) => i.productoId));
  if (codigoPedido && clienteId) {
    const reservadas = await cantidadesReservadasPedido(codigoPedido, clienteId);
    for (const p of productos) p.stock += reservadas.get(p.id) ?? 0;
  }
  return armarResumen(agrupados, new Map(productos.map((p) => [p.id, p])));
}

export async function actualizarPedidoEnCurso(conversacionId, items, { clienteId, codigoPedido = null }) {
  const resumen = await verificarDisponibilidad(items, { clienteId, codigoPedido });
  const lineas = resumen.lineas.filter((l) => l.nombre);
  await guardarPedidoEnCurso(conversacionId, lineas.length ? { ...resumen, lineas, codigo_pedido: codigoPedido } : null);
  return resumen;
}

async function buscarPedidoRepetido(conexion, conversacionId, agrupados) {
  const pedidas = new Map(agrupados.map((i) => [i.productoId, i.cantidad]));
  for (const pedido of await pedidosPendientesDeConversacion(conexion, conversacionId)) {
    const detalle = await obtenerDetallePedido(conexion, pedido.id);
    if (detalle.length === pedidas.size && detalle.every((d) => pedidas.get(d.producto_id) === d.cantidad)) return pedido;
  }
  return null;
}

async function guardarLineas(conexion, pedidoId, resumen) {
  await insertarDetalle(conexion, pedidoId, detalleParaGuardar(resumen));
  for (const linea of resumen.lineas) {
    const descontado = await descontarStock(conexion, linea.producto_id, linea.cantidad_solicitada);
    if (!descontado) throw new ErrorNegocio(`Sin stock suficiente de ${linea.nombre}.`);
  }
}

export async function registrarPedido({ clienteId, conversacionId, nombre, celular, direccion, items }) {
  const entrega = validarDatosEntrega({ nombre, celular, direccion });
  const agrupados = agruparItems(items);

  return enTransaccion(async (conexion) => {
    const repetido = await buscarPedidoRepetido(conexion, conversacionId, agrupados);
    if (repetido) return { codigo_pedido: repetido.codigo, estado: ESTADO_PEDIDO.PENDIENTE, total: repetido.total, ya_registrado: true };

    const productos = await obtenerProductosPorIds(agrupados.map((i) => i.productoId), { conexion, bloquear: true });
    const resumen = armarResumen(agrupados, new Map(productos.map((p) => [p.id, p])));
    if (!resumen.todo_disponible) {
      throw new ErrorNegocio('No hay stock suficiente para todo el pedido. Revisa los detalles por producto.', resumen);
    }

    const { id, codigo } = await insertarPedido(conexion, {
      clienteId,
      conversacionId,
      ...entrega,
      total: resumen.total,
    });

    await guardarLineas(conexion, id, resumen);

    await actualizarDatosCliente(conexion, clienteId, entrega);

    return {
      codigo_pedido: codigo,
      estado: ESTADO_PEDIDO.PENDIENTE,
      total: resumen.total,
      items: resumen.lineas.map((l) => ({
        nombre: l.nombre,
        cantidad: l.cantidad_solicitada,
        precio_unitario: l.precio_unitario,
        subtotal: l.subtotal,
      })),
    };
  });
}

const PEDIDOS_EN_HISTORIAL = 5;

export async function consultarPedidos({ clienteId, codigo }) {
  return listarPedidosCliente(clienteId, { codigo, limite: 20 });
}

export async function consultarHistorial({ clienteId }) {
  const [ultimos, [primero], conteo] = await Promise.all([
    listarPedidosCliente(clienteId, { limite: PEDIDOS_EN_HISTORIAL }),
    listarPedidosCliente(clienteId, { limite: 1, desdeElPrimero: true }),
    contarPedidosCliente(clienteId),
  ]);
  const pedidos = ultimos.reverse();
  if (pedidos.length > 0) pedidos.at(-1).es_el_ultimo_que_hizo = true;
  if (pedidos.length < conteo.total) return { conteo, primer_pedido: primero, pedidos };
  if (pedidos.length > 0) pedidos[0].es_el_primero_que_hizo = true;
  return { conteo, pedidos };
}

async function bloquearPedidoPendiente(conexion, clienteId, codigo) {
  return exigirPendiente(await obtenerPedidoParaActualizar(conexion, codigo, clienteId), codigo);
}

async function devolverStockDelPedido(conexion, pedidoId, otrosIds = []) {
  const detalle = await obtenerDetallePedido(conexion, pedidoId);
  await obtenerProductosPorIds([...detalle.map((l) => l.producto_id), ...otrosIds], { conexion, bloquear: true });
  for (const linea of detalle) {
    await reponerStock(conexion, linea.producto_id, linea.cantidad);
  }
}

export async function cancelarPedido({ clienteId, codigo, motivo }) {
  return enTransaccion(async (conexion) => {
    const pedido = await bloquearPedidoPendiente(conexion, clienteId, codigo);
    await devolverStockDelPedido(conexion, pedido.id);
    await marcarCancelado(conexion, pedido.id, motivo?.trim() || null);
    return { codigo_pedido: codigo, estado: ESTADO_PEDIDO.CANCELADO };
  });
}

export async function modificarPedido({ clienteId, codigo, items }) {
  const agrupados = agruparItems(items);
  return enTransaccion(async (conexion) => {
    const pedido = await bloquearPedidoPendiente(conexion, clienteId, codigo);
    const ids = agrupados.map((i) => i.productoId);
    await devolverStockDelPedido(conexion, pedido.id, ids);

    const productos = await obtenerProductosPorIds(ids, { conexion, bloquear: true });
    const resumen = armarResumen(agrupados, new Map(productos.map((p) => [p.id, p])));
    if (!resumen.todo_disponible) {
      throw new ErrorNegocio('No hay stock suficiente para el pedido modificado. No se hizo ningún cambio.', resumen);
    }

    await borrarDetalle(conexion, pedido.id);
    await guardarLineas(conexion, pedido.id, resumen);
    await actualizarTotal(conexion, pedido.id, resumen.total);

    return {
      codigo_pedido: codigo,
      estado: ESTADO_PEDIDO.PENDIENTE,
      total: resumen.total,
      items: resumen.lineas.map((l) => ({ nombre: l.nombre, cantidad: l.cantidad_solicitada, subtotal: l.subtotal })),
    };
  });
}

export async function registrarSolicitud({ clienteId, tipo, codigoPedido, descripcion }) {
  let pedidoId = null;
  if (codigoPedido) {
    pedidoId = await buscarIdPedidoCliente(codigoPedido, clienteId);
    if (!pedidoId) throw new ErrorNegocio(`No encontré el pedido ${codigoPedido} entre los pedidos de este cliente.`);
  }
  const codigo = await guardarSolicitud({ clienteId, pedidoId, tipo, descripcion: descripcion.trim() });
  return { codigo_solicitud: codigo, estado: 'abierta' };
}
