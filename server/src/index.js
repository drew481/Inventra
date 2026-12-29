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
import QRCode from 'qrcode';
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

function requireAuth(req, res, next) {
  const token = readBearer(req);
  if (!token) {
    res.status(401).json({ code: 'UNAUTHORIZED', error: 'Inicia sesión para continuar.' });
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
  if (!user || Number(payload.sv) !== Number(user.session_version)) {
    res.status(401).json({
      code: 'SESSION_REVOKED',
      error: 'Tu sesión ya no es válida (la cuenta se eliminó, cambió la contraseña o se actualizó). Inicia sesión otra vez.',
    });
    return;
  }
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  requireAuth(req, res, () => {
    if (req.user.role !== 'admin') {
      res.status(403).json({ code: 'FORBIDDEN', error: 'Solo un administrador puede realizar esta acción.' });
      return;
    }
    next();
  });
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

function buildConnectInfo() {
  const urls = localNetworkUrls();
  const preferredUrl = urls[0] || `http://localhost:${PORT}`;
  return {
    name: 'Inventra',
    version: store.health().version,
    port: PORT,
    serverUrls: urls,
    preferredUrl,
    qrPayload: `inventra://server?url=${encodeURIComponent(preferredUrl)}`,
    instructions:
      'Abre Inventra en el celular, entra en «Configurar servidor» y pulsa «Escanear código QR». La dirección se configurará y se sincronizará automáticamente.',
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ...store.health(), networkUrls: localNetworkUrls() });
});

app.get('/api/connect-info', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(buildConnectInfo());
});

app.get('/api/connect/qr.svg', async (_req, res, next) => {
  try {
    const info = buildConnectInfo();
    const svg = await QRCode.toString(info.qrPayload, {
      type: 'svg',
      margin: 1,
      width: 320,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    res.set('Cache-Control', 'no-store');
    res.type('image/svg+xml').send(svg);
  } catch (error) {
    next(error);
  }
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
  if (!user || !matches || !['admin', 'worker'].includes(user.role)) {
    res.status(401).json({ code: 'INVALID_CREDENTIALS', error: 'Correo o contraseña incorrectos.' });
    return;
  }

  // El inicio de sesión queda en la bitácora del servidor; solo el administrador puede verlo.
  try {
    store.recordActivity({
      action: 'sesion_iniciada',
      actorEmail: user.email,
      actorName: user.name,
      detail: `Inicio de sesión (${user.role === 'admin' ? 'administrador' : 'trabajador'})`,
    });
  } catch (error) {
    console.error('[auth] No se pudo registrar el inicio de sesión:', error);
  }

  res.json({
    token: signToken(user),
    user: publicUser(user),
    expiresIn: JWT_EXPIRES_IN,
  });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

function validatePasswordStrength(password, label = 'La contraseña') {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return `${label} debe tener entre 8 y 72 caracteres.`;
  }
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(password) || !/\d/.test(password)) {
    return `${label} debe incluir al menos una letra y un número.`;
  }
  if (password !== password.trim()) return `${label} no puede empezar ni terminar con espacios.`;
  return '';
}

// Solo el administrador puede cambiar su propia contraseña desde Seguridad de la cuenta.
app.post('/api/auth/password', requireAdmin, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword || !newPassword) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Completa la contraseña actual y la nueva.' });
    return;
  }
  const passwordError = validatePasswordStrength(newPassword, 'La nueva contraseña');
  if (passwordError) {
    res.status(400).json({ code: 'VALIDATION_ERROR', error: passwordError });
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
  try {
    store.recordActivity({
      action: 'password_cambiado',
      actorEmail: updated.email,
      actorName: updated.name,
      detail: 'Contraseña de administrador actualizada',
    });
  } catch (error) {
    console.error('[auth] No se pudo registrar el cambio de contraseña:', error);
  }
  res.json({ token: signToken(updated), user: publicUser(updated) });
});

/* ------------------------------------------------------------------ */
/* Gestión de cuentas de trabajadores (solo administrador)             */
/* ------------------------------------------------------------------ */

function validateWorkerPayload(body) {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!name) return { error: 'Ingresa el nombre del trabajador.' };
  if (name.length > 120) return { error: 'El nombre no puede superar los 120 caracteres.' };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Ingresa un correo electrónico válido.' };
  if (email.length > 160) return { error: 'El correo no puede superar los 160 caracteres.' };
  const passwordError = validatePasswordStrength(password);
  if (passwordError) return { error: passwordError };
  return { name, email, password };
}

app.get('/api/users', requireAdmin, (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ users: store.listUsers() });
});

app.post('/api/users', requireAdmin, async (req, res, next) => {
  try {
    const payload = validateWorkerPayload(req.body);
    if (payload.error) {
      res.status(400).json({ code: 'VALIDATION_ERROR', error: payload.error });
      return;
    }
    const passwordHash = await bcrypt.hash(payload.password, 10);
    const user = store.createUser({
      name: payload.name,
      email: payload.email,
      role: 'worker',
      passwordHash,
    });
    res.status(201).json({ user });
  } catch (error) {
    if (error instanceof SyncError) {
      res.status(error.status).json({ code: error.code, error: error.message });
      return;
    }
    next(error);
  }
});

app.post('/api/users/:id/password', requireAdmin, async (req, res, next) => {
  try {
    const target = store.getUserById(req.params.id);
    if (!target) {
      res.status(404).json({ code: 'USER_NOT_FOUND', error: 'La cuenta no existe.' });
      return;
    }
    if (target.role === 'admin') {
      res.status(400).json({
        code: 'ADMIN_PASSWORD_SELF',
        error: 'La contraseña de administrador se cambia desde Seguridad de la cuenta.',
      });
      return;
    }
    const newPassword =
      typeof req.body?.newPassword === 'string'
        ? req.body.newPassword
        : typeof req.body?.password === 'string'
          ? req.body.password
          : '';
    const passwordError = validatePasswordStrength(newPassword, 'La nueva contraseña');
    if (passwordError) {
      res.status(400).json({ code: 'VALIDATION_ERROR', error: passwordError });
      return;
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updated = store.setUserPassword(target.id, passwordHash);
    try {
      store.recordActivity({
        action: 'password_cambiado',
        actorEmail: req.user.email,
        actorName: req.user.name,
        detail: `Contraseña actualizada por el administrador para ${target.name} (${target.email})`,
      });
    } catch (error) {
      console.error('[users] No se pudo registrar el cambio de contraseña:', error);
    }
    res.json({ user: publicUser(updated) });
  } catch (error) {
    if (error instanceof SyncError) {
      res.status(error.status).json({ code: error.code, error: error.message });
      return;
    }
    next(error);
  }
});

app.delete('/api/users/:id', requireAdmin, (req, res, next) => {
  try {
    if (req.params.id === req.user.id) {
      res.status(400).json({ code: 'CANNOT_DELETE_SELF', error: 'No puedes eliminar tu propia cuenta de administrador.' });
      return;
    }
    const removed = store.deleteUser(req.params.id);
    res.json({ ok: true, user: removed });
  } catch (error) {
    if (error instanceof SyncError) {
      res.status(error.status).json({ code: error.code, error: error.message });
      return;
    }
    next(error);
  }
});

/* ------------------------------------------------------------------ */
/* Sincronización                                                      */
/* ------------------------------------------------------------------ */

app.post('/api/sync', requireAuth, (req, res, next) => {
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
