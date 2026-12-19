import mysql from 'mysql2/promise';
import { env } from '../../config/env.js';

export const opcionesConexion = {
  host: env.MYSQL_HOST,
  port: env.MYSQL_PORT,
  user: env.MYSQL_USER,
  password: env.MYSQL_PASSWORD,
  database: env.MYSQL_DATABASE,
  charset: 'utf8mb4',
  ...(env.MYSQL_SSL && { ssl: { rejectUnauthorized: true } }),
  ...(env.MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL && { allowPublicKeyRetrieval: true }),
};

export const pool = mysql.createPool({
  ...opcionesConexion,
  connectionLimit: 10,
  waitForConnections: true,
  decimalNumbers: true,
  timezone: 'Z',
});

async function ejecutarTransaccion(trabajo) {
  const conexion = await pool.getConnection();
  try {
    await conexion.beginTransaction();
    const resultado = await trabajo(conexion);
    await conexion.commit();
    return resultado;
  } catch (error) {
    await conexion.rollback();
    throw error;
  } finally {
    conexion.release();
  }
}

export async function enTransaccion(trabajo, intentos = 5) {
  for (let intento = 1; ; intento++) {
    try {
      return await ejecutarTransaccion(trabajo);
    } catch (error) {
      if (error.code !== 'ER_LOCK_DEADLOCK' || intento === intentos) throw error;
      await new Promise((r) => setTimeout(r, intento * 20 + Math.random() * 50));
    }
  }
}
