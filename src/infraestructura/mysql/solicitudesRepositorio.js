import { enTransaccion, pool } from './conexion.js';

const QUEJAS = ['reclamo', 'devolucion'];

// Sin código de pedido, lo que el cliente agrega el mismo día va a la solicitud abierta.
async function buscarSolicitudAbierta(conexion, { clienteId, pedidoId, tipo }) {
  const tipos = !pedidoId && QUEJAS.includes(tipo) ? QUEJAS : [tipo];
  const [filas] = await conexion.query(
    `SELECT id, codigo, descripcion FROM solicitudes
      WHERE cliente_id = ? AND tipo IN (?) AND estado = 'abierta'
        AND (pedido_id = ? OR ((pedido_id IS NULL OR ? IS NULL) AND creado_en > NOW() - INTERVAL 1 DAY))
      ORDER BY pedido_id <=> ? DESC, id DESC LIMIT 1`,
    [clienteId, tipos, pedidoId, pedidoId, pedidoId],
  );
  return filas[0] ?? null;
}

async function ampliarSolicitud(conexion, solicitud, { pedidoId, descripcion }) {
  const completa = solicitud.descripcion.includes(descripcion) ? solicitud.descripcion : `${solicitud.descripcion}\n${descripcion}`;
  await conexion.execute('UPDATE solicitudes SET descripcion = ?, pedido_id = COALESCE(pedido_id, ?) WHERE id = ?', [completa, pedidoId, solicitud.id]);
  return solicitud.codigo;
}

async function crearSolicitud(conexion, { clienteId, pedidoId, tipo, descripcion }) {
  const [{ insertId }] = await conexion.execute(
    'INSERT INTO solicitudes (cliente_id, pedido_id, tipo, descripcion) VALUES (?, ?, ?, ?)',
    [clienteId, pedidoId, tipo, descripcion],
  );
  const codigo = `SOL-${String(insertId).padStart(6, '0')}`;
  await conexion.execute('UPDATE solicitudes SET codigo = ? WHERE id = ?', [codigo, insertId]);
  return codigo;
}

export async function guardarSolicitud(datos) {
  return enTransaccion(async (conexion) => {
    await conexion.execute('SELECT id FROM clientes WHERE id = ? FOR UPDATE', [datos.clienteId]);
    const abierta = await buscarSolicitudAbierta(conexion, datos);
    return abierta ? ampliarSolicitud(conexion, abierta, datos) : crearSolicitud(conexion, datos);
  });
}

export async function listarSolicitudesCliente(clienteId, limite = 3) {
  const [filas] = await pool.query(
    `SELECT s.codigo, s.tipo, s.estado, s.descripcion, p.codigo AS codigo_pedido
       FROM solicitudes s LEFT JOIN pedidos p ON p.id = s.pedido_id
      WHERE s.cliente_id = ? AND s.estado <> 'cerrada' ORDER BY s.id DESC LIMIT ?`,
    [clienteId, limite],
  );
  return filas;
}

export async function listarSolicitudesAbiertas({ limite, desde = 0 }) {
  const [filas] = await pool.query(
    `SELECT s.codigo, s.tipo, s.descripcion, s.estado, s.creado_en, p.codigo AS codigo_pedido
       FROM solicitudes s LEFT JOIN pedidos p ON p.id = s.pedido_id
      WHERE s.estado <> 'cerrada' ORDER BY s.id DESC LIMIT ? OFFSET ?`,
    [limite, desde],
  );
  return filas;
}
