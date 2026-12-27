/**
 * Elimina la base de datos SQLite del servidor para empezar de cero.
 * Uso: npm run reset-db            (pide confirmación)
 *      npm run reset-db -- --yes   (sin confirmación)
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(serverRoot, '.env') });

const dbPath = path.resolve(serverRoot, process.env.DB_PATH || './data/inventra.db');
const yes = process.argv.includes('--yes');

if (!fs.existsSync(dbPath)) {
  console.log(`No existe ninguna base de datos en ${dbPath}. Nada que borrar.`);
  process.exit(0);
}

if (!yes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Esto borrará TODOS los datos de ${dbPath}. ¿Continuar? (s/N): `);
  rl.close();
  if (!/^s(i)?$/i.test(answer.trim())) {
    console.log('Operación cancelada.');
    process.exit(0);
  }
}

for (const suffix of ['', '-wal', '-shm']) {
  const file = `${dbPath}${suffix}`;
  if (fs.existsSync(file)) fs.rmSync(file);
}
console.log('Base de datos eliminada. Se volverá a crear al iniciar el servidor.');
