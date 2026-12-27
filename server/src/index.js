import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { openDatabase, SyncError, defaultPaths } from './db.js';
import { DEFAULT_ADMIN } from '../../shared/seed.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRoot = path.resolve(__dirname, '..');
const projectRoot = path.resolve(serverRoot, '..');

dotenv.config({ path: path.join(serverRoot, '.env') });

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '0.0.0.0';
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('hex');
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '30d';
const SEED_DEMO = String(process.env.SEED_DEMO ?? 'true').toLowerCase() !== 'false';

if (!process.env.JWT_SECRET) {
  console.warn('[auth] JWT_SECRET no está definido; se usó una clave temporal. Las sesiones se invalidarán al reiniciar.');
}

const { dbPath } = defaultPaths(serverRoot);
const store = openDatabase({ dbPath, seedDemo: SEED_DEMO, logger: console });
const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);

const allowedOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origen no permitido por CORS'));
    },
  }),
);
app.use(express.json({ limit: '12mb' }));

/* ------------------------------------------------------------------ */
/* Utilidades de autenticación                                         */
/* ------------------------------------------------------------------ */

function publicUser(row) {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, sv: user.session_version, name: user.name },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );
}

function readBearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function requireAdmin(req, res, next) {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ code: 'UNAUTHORIZED', error: 'Inicia sesión como administrador para continuar.' });
    return;
  }
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET);
  } catch (error) {
    const expired = error?.name === 'TokenExpiredError';
    res.status(401).json({
      code: expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      error: expired
        ? 'Tu sesión expiró. Inicia sesión nuevamente con conexión para sincronizar.'
        : 'La sesión no es válida. Inicia sesión nuevamente.',
    });
    return;
  }
  const user = store.getUserById(payload.sub);
  if (!user || user.role !== 'admin' || Number(payload.sv) !== Number(user.session_version)) {
    res.status(401).json({
      code: 'SESSION_REVOKED',
      error: 'Tu sesión ya no es válida (la contraseña cambió o la cuenta se actualizó). Inicia sesión otra vez.',
    });
    return;
  }
  req.user = user;
  next();
}

const dummyHash = bcrypt.hashSync('inventra-dummy-password', 10);
const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { code: 'RATE_LIMITED', error: 'Demasiados intentos de inicio de sesión. Espera unos minutos e inténtalo de nuevo.' },
});

/* ------------------------------------------------------------------ */
/* Rutas públicas                                                      */
/* ------------------------------------------------------------------ */

app.get('/api/health', (_req, res) => {
  res.json(store.health());
});

app.get('/api/public/catalog', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(store.publicCatalog());
});

/* ------------------------------------------------------------------ */
/* Autenticación                                                       */
/* ------------------------------------------------------------------ */

app.post('/api/auth/login', loginLimiter, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Ingresa tu correo y contraseña.' });
    return;
  }

  const user = store.getUserByEmail(email);
  const hash = user?.password_hash || dummyHash;
  const matches = await bcrypt.compare(password, hash);
  if (!user || !matches || user.role !== 'admin') {
    res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Correo o contraseña incorrectos.' });
    return;
  }

  res.json({
    token: signToken(user),
    user: publicUser(user),
    expiresIn: JWT_EXPIRES_IN,
  });
});

app.get('/api/auth/me', requireAdmin, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post('/api/auth/password', requireAdmin, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || !newPassword) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Completa la contraseña actual y la nueva.' });
    return;
  }
  if (newPassword.length < 8 || newPassword.length > 72) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'La nueva contraseña debe tener entre 8 y 72 caracteres.' });
    return;
  }
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(newPassword) || !/\d/.test(newPassword)) {
    res.status(400).json({
      code: 'VALIDATION_ERROR',
      error: 'La nueva contraseña debe incluir al menos una letra y un número.',
    });
    return;
  }
  if (newPassword === currentPassword) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'La nueva contraseña debe ser diferente a la actual.' });
    return;
  }

  const matches = await bcrypt.compare(currentPassword, req.user.password_hash);
  if (!matches) {
    res.status(400).json({ code: 'INVALID_CURRENT_PASSWORD', error: 'La contraseña actual no es correcta.' });
    return;
  }

  const newHash = await bcrypt.hash(newPassword, 10);
  const updated = store.setUserPassword(req.user.id, newHash);
  res.json({ token: signToken(updated), user: publicUser(updated) });
});

/* ------------------------------------------------------------------ */
/* Sincronización                                                      */
/* ------------------------------------------------------------------ */

app.post('/api/sync', requireAdmin, (req, res, next) => {
  try {
    const result = store.processSync(req.user, req.body);
    res.set('Cache-Control', 'no-store');
    res.json(result);
  } catch (error) {
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Frontend estático (PWA)                                             */
/* ------------------------------------------------------------------ */

const distDir = path.join(projectRoot, 'client', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api')) {
      next();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.use('/api', (_req, res) => {
  res.status(404).json({ code: 'NOT_FOUND', error: 'Recurso no encontrado.' });
});

/* ------------------------------------------------------------------ */
/* Manejo de errores                                                   */
/* ------------------------------------------------------------------ */

app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  if (error instanceof SyncError) {
    res.status(error.status).json({ code: error.code, error: error.message });
    return;
  }
  if (error?.type === 'entity.too.large') {
    res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', error: 'El lote de sincronización es demasiado grande.' });
    return;
  }
  if (error?.type === 'entity.parse.failed') {
    res.status(400).json({ code: 'INVALID_JSON', error: 'El cuerpo de la solicitud no es JSON válido.' });
    return;
  }
  if (String(error?.message || '').includes('CORS')) {
    res.status(403).json({ code: 'CORS_BLOCKED', error: 'Origen no permitido. Revisa CORS_ORIGIN en el servidor.' });
    return;
  }
  console.error('[server] Error no controlado:', error);
  res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Ocurrió un error interno del servidor.' });
});

/* ------------------------------------------------------------------ */
/* Arranque                                                            */
/* ------------------------------------------------------------------ */

function localNetworkUrls() {
  const urls = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const entry of entries || []) {
      if (entry.family === 'IPv4' && !entry.internal) {
        urls.push(`http://${entry.address}:${PORT}`);
      }
    }
  }
  return urls;
}

const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  Inventra · servidor de inventario');
  console.log('  ---------------------------------');
  console.log(`  Local:       http://localhost:${PORT}`);
  for (const url of localNetworkUrls()) console.log(`  Red local:   ${url}`);
  console.log(`  Base datos:  ${dbPath}`);
  console.log(`  Demo:        ${SEED_DEMO ? 'activada (SEED_DEMO=true)' : 'desactivada (inventario vacío)'}`);
  console.log(`  Admin:       ${process.env.ADMIN_EMAIL || DEFAULT_ADMIN.email} (si la base es nueva)`);
  console.log('');
});

function shutdown(signal) {
  console.log(`\n[server] ${signal} recibido, cerrando...`);
  server.close(() => {
    try {
      store.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
