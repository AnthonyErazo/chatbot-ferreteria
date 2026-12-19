import readline from 'node:readline/promises';
import { pool } from '../src/infraestructura/mysql/conexion.js';
import { procesarMensaje } from '../src/aplicacion/conversacionServicio.js';

const usuario = process.argv[2] ?? `consola-${Date.now()}`;
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
console.log(`Chat de prueba como "${usuario}". Escribe "salir" para terminar.\n`);

for (;;) {
  const texto = (await rl.question('Tú: ')).trim();
  if (!texto) continue;
  if (texto.toLowerCase() === 'salir') break;
  const { respuestas } = await procesarMensaje({ canal: 'api', idExterno: usuario, texto });
  for (const r of respuestas) console.log(`\nBot: ${r}\n`);
}

rl.close();
await pool.end();
