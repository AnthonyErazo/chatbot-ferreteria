import { pool } from './conexion.js';

export async function buscarConversacionActiva(clienteId, expiraHoras) {
  const [filas] = await pool.execute(
    `SELECT id FROM conversaciones
      WHERE cliente_id = ? AND estado = 'activa'
        AND ultima_actividad >= (UTC_TIMESTAMP() - INTERVAL ? MINUTE)
      ORDER BY ultima_actividad DESC LIMIT 1`,
    [clienteId, Math.round(expiraHoras * 60)],
  );
  return filas[0]?.id ?? null;
}

export async function buscarUltimaConversacion(clienteId, dias) {
  const [filas] = await pool.execute(
    `SELECT id, estado, resumen, pedido_en_curso FROM conversaciones
      WHERE cliente_id = ? AND ultima_actividad >= (UTC_TIMESTAMP() - INTERVAL ? HOUR)
      ORDER BY ultima_actividad DESC, id DESC LIMIT 1`,
    [clienteId, Math.round(dias * 24)],
  );
  return filas[0] ?? null;
}

export async function crearConversacion(clienteId, resumen = null) {
  const [resultado] = await pool.execute(
    'INSERT INTO conversaciones (cliente_id, resumen, iniciada_en, ultima_actividad) VALUES (?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())',
    [clienteId, resumen],
  );
  return resultado.insertId;
}

export async function registrarActividad(conversacionId) {
  await pool.execute('UPDATE conversaciones SET ultima_actividad = UTC_TIMESTAMP() WHERE id = ?', [conversacionId]);
}

export async function esPrimerContacto(clienteId) {
  const [filas] = await pool.execute(
    `SELECT 1 FROM mensajes m
       JOIN conversaciones c ON c.id = m.conversacion_id
      WHERE c.cliente_id = ? AND m.rol = 'asistente' LIMIT 1`,
    [clienteId],
  );
  return filas.length === 0;
}

export async function obtenerConversacion(conversacionId) {
  const [filas] = await pool.execute(
    'SELECT id, cliente_id, estado, resumen, resumen_hasta_id, pedido_en_curso FROM conversaciones WHERE id = ?',
    [conversacionId],
  );
  return filas[0] ?? null;
}

export async function cerrarConversacion(conversacionId) {
  await pool.execute("UPDATE conversaciones SET estado = 'cerrada' WHERE id = ?", [conversacionId]);
}

export async function guardarResumen(conversacionId, resumen, hastaMensajeId) {
  await pool.execute('UPDATE conversaciones SET resumen = ?, resumen_hasta_id = ? WHERE id = ?', [
    resumen,
    hastaMensajeId,
    conversacionId,
  ]);
}

export async function obtenerPedidoEnCurso(conversacionId) {
  return (await obtenerConversacion(conversacionId))?.pedido_en_curso ?? null;
}

export async function guardarPedidoEnCurso(conversacionId, pedido) {
  await pool.execute('UPDATE conversaciones SET pedido_en_curso = ? WHERE id = ?', [
    pedido ? JSON.stringify(pedido) : null,
    conversacionId,
  ]);
}
