import { pool } from './conexion.js';
import { palabrasClave } from '../../compartido/texto.js';

export async function listarPreguntasFrecuentes() {
  const [filas] = await pool.execute(
    'SELECT id, categoria, pregunta, respuesta FROM preguntas_frecuentes WHERE activo = 1 ORDER BY id',
  );
  return filas;
}

export async function obtenerPreguntasPorIds(ids) {
  if (ids.length === 0) return [];
  const [filas] = await pool.query(
    'SELECT id, categoria, pregunta, respuesta FROM preguntas_frecuentes WHERE activo = 1 AND id IN (?)',
    [ids],
  );
  return filas;
}

export async function buscarPreguntasPorPalabras(consulta, limite = 5) {
  const terminos = palabrasClave(consulta);
  if (!terminos) return [];
  const [filas] = await pool.query(
    `SELECT id FROM preguntas_frecuentes
      WHERE activo = 1 AND MATCH(pregunta, respuesta) AGAINST (? IN NATURAL LANGUAGE MODE)
      ORDER BY MATCH(pregunta, respuesta) AGAINST (? IN NATURAL LANGUAGE MODE) DESC LIMIT ?`,
    [terminos, terminos, limite],
  );
  return filas.map((f) => f.id);
}
