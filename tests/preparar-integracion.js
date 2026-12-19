// Las pruebas de integración borran tablas: nunca deben usar la base ni la cola del bot.
import 'dotenv/config';
import mysql from 'mysql2/promise';

const base = `${process.env.MYSQL_DATABASE ?? 'ferreteria'}_pruebas`;
process.env.MYSQL_DATABASE = base;
process.env.REDIS_URL = process.env.REDIS_URL_PRUEBAS ?? '';

if (process.env.MYSQL_ROOT_PASSWORD) {
  const raiz = await mysql.createConnection({
    host: process.env.MYSQL_HOST ?? 'localhost',
    port: Number(process.env.MYSQL_PORT ?? 3306),
    user: 'root',
    password: process.env.MYSQL_ROOT_PASSWORD,
    allowPublicKeyRetrieval: true,
  });
  await raiz.query(`CREATE DATABASE IF NOT EXISTS \`${base}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await raiz.query(`GRANT ALL ON \`${base}\`.* TO '${process.env.MYSQL_USER ?? 'ferreteria'}'@'%'`);
  await raiz.end();
}

await import('./preparar-entorno.js');
