// --reset borra todas las tablas.
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { env } from '../src/config/env.js';
import { opcionesConexion, pool } from '../src/infraestructura/mysql/conexion.js';

const raiz = new URL('../', import.meta.url);
const reset = process.argv.includes('--reset');

const conexion = await mysql.createConnection({ ...opcionesConexion, multipleStatements: true });

try {
  if (reset) {
    if (env.NODE_ENV === 'production') throw new Error('--reset no está permitido en producción');
    await conexion.query(`SET FOREIGN_KEY_CHECKS = 0;
      DROP TABLE IF EXISTS solicitudes, consultas_pendientes, pedido_detalle, pedidos, mensajes,
        conversaciones, preguntas_frecuentes, productos, clientes;
      SET FOREIGN_KEY_CHECKS = 1;`);
    console.log('Tablas eliminadas');
  }

  await conexion.query(await readFile(new URL('database/schema.sql', raiz), 'utf8'));
  console.log('Esquema aplicado');

  const [columna] = await conexion.query("SHOW COLUMNS FROM conversaciones LIKE 'pedido_en_curso'");
  if (columna.length === 0) {
    await conexion.query('ALTER TABLE conversaciones ADD COLUMN pedido_en_curso JSON NULL AFTER resumen_hasta_id');
    console.log('Columna conversaciones.pedido_en_curso agregada');
  }
  const [indice] = await conexion.query("SHOW INDEX FROM productos WHERE Key_name = 'idx_productos_precio'");
  if (indice.length === 0) {
    await conexion.query('ALTER TABLE productos ADD KEY idx_productos_precio (activo, precio)');
    console.log('Índice idx_productos_precio agregado');
  }

  const productos = JSON.parse(await readFile(new URL('data/productos.json', raiz), 'utf8'));
  for (const p of productos) {
    await conexion.execute(
      `INSERT INTO productos (sku, nombre, descripcion, precio, stock, unidad, palabras_clave)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE nombre = VALUES(nombre), descripcion = VALUES(descripcion),
                               precio = VALUES(precio), unidad = VALUES(unidad),
                               palabras_clave = VALUES(palabras_clave)`,
      [p.sku, p.nombre, p.descripcion, p.precio, p.stock, p.unidad, p.palabras_clave ?? ''],
    );
  }
  console.log(`${productos.length} productos cargados`);

  const faq = JSON.parse(await readFile(new URL('data/faq.json', raiz), 'utf8'));
  for (const f of faq) {
    await conexion.execute(
      `INSERT INTO preguntas_frecuentes (id, categoria, pregunta, respuesta) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE categoria = VALUES(categoria), pregunta = VALUES(pregunta), respuesta = VALUES(respuesta)`,
      [f.id, f.categoria, f.pregunta, f.respuesta],
    );
  }
  console.log(`${faq.length} preguntas frecuentes cargadas`);
} finally {
  await conexion.end();
  await pool.end();
}
