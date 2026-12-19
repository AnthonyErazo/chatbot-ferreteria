import { pool } from './conexion.js';

export async function registrarConsultaPendiente({ clienteId, conversacionId, pregunta }) {
  await pool.execute(
    'INSERT INTO consultas_pendientes (cliente_id, conversacion_id, pregunta) VALUES (?, ?, ?)',
    [clienteId, conversacionId, pregunta],
  );
}

export async function listarConsultasPendientes({ limite, desde = 0 }) {
  const [filas] = await pool.query(
    `SELECT id, pregunta, estado, creado_en FROM consultas_pendientes
      WHERE estado = 'pendiente' ORDER BY id DESC LIMIT ? OFFSET ?`,
    [limite, desde],
  );
  return filas;
}
