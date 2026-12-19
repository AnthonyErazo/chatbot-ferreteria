import { pool } from './conexion.js';

export async function obtenerOCrearCliente(canal, idExterno) {
  await pool.execute(
    `INSERT INTO clientes (canal, id_externo) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE id = id`,
    [canal, idExterno],
  );
  const [filas] = await pool.execute(
    'SELECT id, canal, id_externo, nombre, celular, direccion FROM clientes WHERE canal = ? AND id_externo = ?',
    [canal, idExterno],
  );
  return filas[0];
}

export async function buscarClientePorExterno(canal, idExterno) {
  const [filas] = await pool.execute(
    'SELECT id, canal, id_externo, nombre, celular, direccion, creado_en FROM clientes WHERE canal = ? AND id_externo = ?',
    [canal, idExterno],
  );
  return filas[0] ?? null;
}

export async function actualizarDatosCliente(conexion, clienteId, { nombre, celular, direccion }) {
  await conexion.execute(
    'UPDATE clientes SET nombre = ?, celular = ?, direccion = ? WHERE id = ?',
    [nombre, celular, direccion, clienteId],
  );
}
