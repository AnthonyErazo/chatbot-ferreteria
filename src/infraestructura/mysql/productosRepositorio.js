import { pool } from './conexion.js';
import { palabrasClave } from '../../compartido/texto.js';

const COLUMNAS = 'id, sku, nombre, descripcion, precio, stock, unidad, palabras_clave';

export async function listarProductos({ limite, desde = 0 }) {
  const [filas] = await pool.query(`SELECT ${COLUMNAS} FROM productos WHERE activo = 1 ORDER BY id LIMIT ? OFFSET ?`, [limite, desde]);
  return filas;
}

export async function listarProductosPorPrecio(descendente = false, limite = 3) {
  const sentido = descendente ? 'DESC' : 'ASC';
  const [filas] = await pool.query(
    `SELECT ${COLUMNAS} FROM productos WHERE activo = 1 AND stock > 0 ORDER BY precio ${sentido}, id ${sentido} LIMIT ?`,
    [limite],
  );
  return filas;
}

// bloquear usa FOR UPDATE, para no vender dos veces el mismo stock.
export async function obtenerProductosPorIds(ids, { conexion = pool, bloquear = false } = {}) {
  if (ids.length === 0) return [];
  const marcadores = ids.map(() => '?').join(', ');
  const [filas] = await conexion.query(
    `SELECT ${COLUMNAS} FROM productos WHERE activo = 1 AND id IN (${marcadores}) ORDER BY id ${bloquear ? 'FOR UPDATE' : ''}`,
    ids,
  );
  return filas;
}

export async function buscarProductosPorPalabras(consulta, limite = 5) {
  const terminos = palabrasClave(consulta);
  if (!terminos) return [];
  const [filas] = await pool.query(
    `SELECT id, MATCH(nombre, descripcion, palabras_clave) AGAINST (? IN NATURAL LANGUAGE MODE) AS puntaje
       FROM productos
      WHERE activo = 1 AND MATCH(nombre, descripcion, palabras_clave) AGAINST (? IN NATURAL LANGUAGE MODE)
      ORDER BY puntaje DESC LIMIT ?`,
    [terminos, terminos, limite],
  );
  return filas.map((f) => f.id);
}

export async function reponerStock(conexion, productoId, cantidad) {
  await conexion.execute('UPDATE productos SET stock = stock + ? WHERE id = ?', [cantidad, productoId]);
}

export async function descontarStock(conexion, productoId, cantidad) {
  const [resultado] = await conexion.execute(
    'UPDATE productos SET stock = stock - ? WHERE id = ? AND stock >= ?',
    [cantidad, productoId, cantidad],
  );
  return resultado.affectedRows === 1;
}
