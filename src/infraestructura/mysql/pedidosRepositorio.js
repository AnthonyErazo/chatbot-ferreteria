import { pool } from './conexion.js';

export async function insertarPedido(conexion, pedido) {
  const [resultado] = await conexion.execute(
    `INSERT INTO pedidos (cliente_id, conversacion_id, nombre_contacto, celular_contacto, direccion_entrega, total)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [pedido.clienteId, pedido.conversacionId, pedido.nombre, pedido.celular, pedido.direccion, pedido.total],
  );
  const id = resultado.insertId;
  const codigo = `PED-${String(id).padStart(6, '0')}`;
  await conexion.execute('UPDATE pedidos SET codigo = ? WHERE id = ?', [codigo, id]);
  return { id, codigo };
}

export async function insertarDetalle(conexion, pedidoId, items) {
  const valores = items.map((i) => [pedidoId, i.productoId, i.cantidad, i.precioUnitario, i.subtotal]);
  await conexion.query(
    'INSERT INTO pedido_detalle (pedido_id, producto_id, cantidad, precio_unitario, subtotal) VALUES ?',
    [valores],
  );
}

export async function listarPedidos({ estado, limite, desde = 0 }) {
  const filtros = estado ? 'WHERE p.estado = ?' : '';
  const params = estado ? [estado, limite, desde] : [limite, desde];
  const [filas] = await pool.query(
    `SELECT p.codigo, p.estado, p.total, p.nombre_contacto, p.creado_en, c.canal
       FROM pedidos p JOIN clientes c ON c.id = p.cliente_id
       ${filtros}
      ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    params,
  );
  return filas;
}

export async function obtenerPedidoPorCodigo(codigo) {
  const [pedidos] = await pool.execute(
    `SELECT id, codigo, estado, total, nombre_contacto, celular_contacto, direccion_entrega, creado_en
       FROM pedidos WHERE codigo = ?`,
    [codigo],
  );
  const pedido = pedidos[0];
  if (!pedido) return null;
  const [detalle] = await pool.execute(
    `SELECT pr.nombre, d.cantidad, d.precio_unitario, d.subtotal
       FROM pedido_detalle d JOIN productos pr ON pr.id = d.producto_id
      WHERE d.pedido_id = ?`,
    [pedido.id],
  );
  const { id, ...resto } = pedido;
  return { ...resto, items: detalle };
}

export async function listarPedidosCliente(clienteId, { codigo = null, limite = 5, desdeElPrimero = false } = {}) {
  const filtroCodigo = codigo ? 'AND p.codigo = ?' : '';
  const params = codigo ? [clienteId, codigo, limite] : [clienteId, limite];
  const [pedidos] = await pool.query(
    `SELECT p.id, p.codigo, p.estado, p.total, p.direccion_entrega, p.creado_en
       FROM pedidos p WHERE p.cliente_id = ? ${filtroCodigo}
      ORDER BY p.id ${desdeElPrimero ? 'ASC' : 'DESC'} LIMIT ?`,
    params,
  );
  if (pedidos.length === 0) return [];
  const [detalle] = await pool.query(
    `SELECT d.pedido_id, d.producto_id, pr.nombre, d.cantidad, d.subtotal
       FROM pedido_detalle d JOIN productos pr ON pr.id = d.producto_id
      WHERE d.pedido_id IN (?)`,
    [pedidos.map((p) => p.id)],
  );
  return pedidos.map(({ id, ...p }) => ({
    ...p,
    items: detalle.filter((d) => d.pedido_id === id).map(({ pedido_id, ...d }) => d),
  }));
}

export async function contarPedidosCliente(clienteId) {
  const [filas] = await pool.execute('SELECT estado, COUNT(*) AS cantidad FROM pedidos WHERE cliente_id = ? GROUP BY estado', [clienteId]);
  const porEstado = Object.fromEntries(filas.map((f) => [f.estado, f.cantidad]));
  return { total: filas.reduce((suma, f) => suma + f.cantidad, 0), por_estado: porEstado };
}

export async function pedidosPendientesDeConversacion(conexion, conversacionId) {
  await conexion.execute('SELECT id FROM conversaciones WHERE id = ? FOR UPDATE', [conversacionId]);
  const [filas] = await conexion.execute(
    "SELECT id, codigo, total FROM pedidos WHERE conversacion_id = ? AND estado = 'pendiente'",
    [conversacionId],
  );
  return filas;
}

export async function obtenerPedidoParaActualizar(conexion, codigo, clienteId) {
  const [filas] = await conexion.execute(
    'SELECT id, codigo, estado, total FROM pedidos WHERE codigo = ? AND cliente_id = ? FOR UPDATE',
    [codigo, clienteId],
  );
  return filas[0] ?? null;
}

export async function obtenerDetallePedido(conexion, pedidoId) {
  const [filas] = await conexion.execute(
    'SELECT producto_id, cantidad FROM pedido_detalle WHERE pedido_id = ? ORDER BY producto_id',
    [pedidoId],
  );
  return filas;
}

export async function marcarCancelado(conexion, pedidoId, motivo) {
  await conexion.execute(
    "UPDATE pedidos SET estado = 'cancelado', motivo_cancelacion = ? WHERE id = ?",
    [motivo, pedidoId],
  );
}

export async function borrarDetalle(conexion, pedidoId) {
  await conexion.execute('DELETE FROM pedido_detalle WHERE pedido_id = ?', [pedidoId]);
}

export async function actualizarTotal(conexion, pedidoId, total) {
  await conexion.execute('UPDATE pedidos SET total = ? WHERE id = ?', [total, pedidoId]);
}

export async function cantidadesReservadasPedido(codigo, clienteId) {
  const [filas] = await pool.execute(
    `SELECT d.producto_id, d.cantidad FROM pedido_detalle d JOIN pedidos p ON p.id = d.pedido_id
      WHERE p.codigo = ? AND p.cliente_id = ? AND p.estado = 'pendiente'`,
    [codigo, clienteId],
  );
  return new Map(filas.map((f) => [f.producto_id, f.cantidad]));
}

export async function buscarIdPedidoCliente(codigo, clienteId) {
  const [filas] = await pool.execute('SELECT id FROM pedidos WHERE codigo = ? AND cliente_id = ?', [codigo, clienteId]);
  return filas[0]?.id ?? null;
}
