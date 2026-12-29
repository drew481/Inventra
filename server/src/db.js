import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  buildSeedData,
  CONTENT_UNITS,
  DEFAULT_ADMIN,
  PURPOSES,
  UNITS,
  isDiscreteUnit,
  roundQty,
} from '../../shared/seed.mjs';

const EPSILON = 1e-9;

export class SyncError extends Error {
  constructor(status, message, code = 'SYNC_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/* ------------------------------------------------------------------ */
/* Utilidades de validación                                            */
/* ------------------------------------------------------------------ */

function reqString(value, field, maxLength) {
  if (typeof value !== 'string') throw new SyncError(400, `El campo "${field}" es obligatorio.`, 'VALIDATION_ERROR');
  const trimmed = value.trim();
  if (!trimmed) throw new SyncError(400, `El campo "${field}" es obligatorio.`, 'VALIDATION_ERROR');
  if (trimmed.length > maxLength) {
    throw new SyncError(400, `El campo "${field}" supera el máximo de ${maxLength} caracteres.`, 'VALIDATION_ERROR');
  }
  return trimmed;
}

function optString(value, field, maxLength) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new SyncError(400, `El campo "${field}" no es válido.`, 'VALIDATION_ERROR');
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new SyncError(400, `El campo "${field}" supera el máximo de ${maxLength} caracteres.`, 'VALIDATION_ERROR');
  }
  return trimmed;
}

function reqNumber(value, field, { min = -Infinity, max = Infinity, allowZero = true } = {}) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) throw new SyncError(400, `El campo "${field}" debe ser un número válido.`, 'VALIDATION_ERROR');
  if (num < min || (!allowZero && num === 0) || num > max) {
    throw new SyncError(400, `El campo "${field}" está fuera del rango permitido.`, 'VALIDATION_ERROR');
  }
  return num;
}

function reqIsoDate(value, field) {
  if (typeof value !== 'string') throw new SyncError(400, `El campo "${field}" debe ser una fecha ISO.`, 'VALIDATION_ERROR');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new SyncError(400, `El campo "${field}" debe ser una fecha válida.`, 'VALIDATION_ERROR');
  return date.toISOString();
}

function normalizeCode(value) {
  return reqString(value, 'code', 60).toUpperCase().replace(/\s+/g, '-');
}

function normalizeId(value, field = 'id') {
  return reqString(value, field, 100);
}

function toBoolInt(value, field) {
  if (value === true || value === 1 || value === '1') return 1;
  if (value === false || value === 0 || value === '0' || value === undefined || value === null) return 0;
  throw new SyncError(400, `El campo "${field}" debe ser booleano.`, 'VALIDATION_ERROR');
}

/* ------------------------------------------------------------------ */
/* Mapeo de filas                                                      */
/* ------------------------------------------------------------------ */

function mapProduct(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description || '',
    category: row.category,
    purpose: row.purpose,
    unit: row.unit,
    contentQuantity: roundQty(Number(row.content_quantity || 0)),
    contentUnit: row.content_unit || '',
    price: Number(row.price),
    stock: roundQty(Number(row.stock)),
    minStock: Number(row.min_stock),
    active: Boolean(row.active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by || '',
    updatedBy: row.updated_by || '',
  };
}

function mapMovement(row) {
  if (!row) return null;
  return {
    id: row.id,
    productId: row.product_id,
    productCode: row.product_code || '',
    productName: row.product_name || '',
    type: row.type,
    quantity: Number(row.quantity),
    delta: Number(row.delta),
    reason: row.reason || '',
    note: row.note || '',
    createdAt: row.created_at,
    createdBy: row.created_by || '',
    createdByName: row.created_by_name || '',
    deviceId: row.device_id || '',
    cancelledAt: row.cancelled_at || null,
    cancelledBy: row.cancelled_by || '',
    cancelledByName: row.cancelled_by_name || '',
    cancelReason: row.cancel_reason || '',
  };
}

function mapActivity(row) {
  if (!row) return null;
  return {
    id: row.id,
    timestamp: row.timestamp,
    actorEmail: row.actor_email || '',
    actorName: row.actor_name || '',
    action: row.action,
    productId: row.product_id || '',
    productName: row.product_name || '',
    detail: row.detail || '',
  };
}

/* ------------------------------------------------------------------ */
/* Base de datos                                                       */
/* ------------------------------------------------------------------ */

export function openDatabase({ dbPath, seedDemo = true, logger = console } = {}) {
  if (!dbPath) throw new Error('dbPath es obligatorio');
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      password_hash TEXT NOT NULL,
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL COLLATE NOCASE UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL,
      purpose TEXT NOT NULL,
      unit TEXT NOT NULL,
      content_quantity REAL NOT NULL DEFAULT 0,
      content_unit TEXT NOT NULL DEFAULT '',
      price REAL NOT NULL DEFAULT 0,
      stock REAL NOT NULL DEFAULT 0,
      min_stock REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS movements (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      product_code TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      delta REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_by_name TEXT NOT NULL DEFAULT '',
      device_id TEXT NOT NULL DEFAULT '',
      cancelled_at TEXT NOT NULL DEFAULT '',
      cancelled_by TEXT NOT NULL DEFAULT '',
      cancelled_by_name TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      product_id TEXT NOT NULL DEFAULT '',
      product_name TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_products_seq ON products(seq);
    CREATE INDEX IF NOT EXISTS idx_movements_seq ON movements(seq);
    CREATE INDEX IF NOT EXISTS idx_movements_product ON movements(product_id);
    CREATE INDEX IF NOT EXISTS idx_activities_seq ON activities(seq);
  `);

  // Migraciones ligeras para bases creadas con versiones anteriores (conservan los datos).
  function ensureColumn(table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((c) => c.name === column)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }
  ensureColumn('products', 'content_quantity', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('products', 'content_unit', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('movements', 'cancelled_at', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('movements', 'cancelled_by', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('movements', 'cancelled_by_name', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('movements', 'cancel_reason', "TEXT NOT NULL DEFAULT ''");

  const getMetaStmt = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMetaStmt = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const incSeqStmt = db.prepare("UPDATE meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'seq'");
  const readSeqStmt = db.prepare("SELECT CAST(value AS INTEGER) AS value FROM meta WHERE key = 'seq'");

  function getMeta(key, fallback = null) {
    const row = getMetaStmt.get(key);
    return row ? row.value : fallback;
  }

  function setMeta(key, value) {
    setMetaStmt.run(key, String(value));
  }

  if (!getMeta('epoch')) setMeta('epoch', crypto.randomUUID());
  if (!getMeta('seq')) setMeta('seq', '1');

  function nextSeq() {
    incSeqStmt.run();
    return Number(readSeqStmt.get().value);
  }

  /* ----------------------------- Semilla ---------------------------- */

  const productCount = db.prepare('SELECT COUNT(*) AS total FROM products').get().total;
  if (productCount === 0 && seedDemo && getMeta('demo_seeded') !== '1') {
    const seed = buildSeedData(new Date());
    db.exec('BEGIN IMMEDIATE');
    try {
      const insertProduct = db.prepare(`
        INSERT INTO products (id, code, name, description, category, purpose, unit, content_quantity, content_unit,
                              price, stock, min_stock, active, created_at, updated_at, created_by, updated_by, seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const p of seed.products) {
        insertProduct.run(
          p.id, p.code, p.name, p.description, p.category, p.purpose, p.unit,
          p.contentQuantity ?? 0, p.contentUnit ?? '',
          p.price, p.stock, p.minStock, p.active ? 1 : 0, p.createdAt, p.updatedAt,
          p.createdBy, p.updatedBy, nextSeq(),
        );
      }
      const insertMovement = db.prepare(`
        INSERT INTO movements (id, product_id, product_code, product_name, type, quantity, delta, reason, note,
                               created_at, created_by, created_by_name, device_id,
                               cancelled_at, cancelled_by, cancelled_by_name, cancel_reason, seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const m of seed.movements) {
        insertMovement.run(
          m.id, m.productId, m.productCode, m.productName, m.type, m.quantity, m.delta, m.reason, m.note,
          m.createdAt, m.createdBy, m.createdByName, m.deviceId,
          m.cancelledAt || '', m.cancelledBy || '', m.cancelledByName || '', m.cancelReason || '', nextSeq(),
        );
      }
      const insertActivity = db.prepare(`
        INSERT INTO activities (id, timestamp, actor_email, actor_name, action, product_id, product_name, detail, seq)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const a of seed.activities) {
        insertActivity.run(
          a.id, a.timestamp, a.actorEmail, a.actorName, a.action, a.productId || '', a.productName || '', a.detail, nextSeq(),
        );
      }
      setMeta('demo_seeded', '1');
      db.exec('COMMIT');
      logger.info?.(`[db] Datos de demostración cargados: ${seed.products.length} productos, ${seed.movements.length} movimientos.`);
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  /* ----------------------------- Usuarios --------------------------- */

  const userCount = db.prepare('SELECT COUNT(*) AS total FROM users').get().total;
  if (userCount === 0) {
    const email = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN.email).trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD || DEFAULT_ADMIN.password;
    const name = (process.env.ADMIN_NAME || DEFAULT_ADMIN.name).trim();
    const now = new Date().toISOString();
    const hash = bcrypt.hashSync(password, 10);
    db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, session_version, created_at, updated_at)
      VALUES (?, ?, ?, 'admin', ?, 1, ?, ?)
    `).run(crypto.randomUUID(), email, name, hash, now, now);
    logger.info?.(`[db] Administrador inicial creado: ${email}`);
  }

  /* --------------------------- Operaciones -------------------------- */

  const statements = {
    productById: db.prepare('SELECT * FROM products WHERE id = ?'),
    productByCode: db.prepare('SELECT * FROM products WHERE code = ? COLLATE NOCASE AND id <> ?'),
    movementById: db.prepare('SELECT * FROM movements WHERE id = ?'),
    activityById: db.prepare('SELECT * FROM activities WHERE id = ?'),
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    movementByProduct: db.prepare('SELECT * FROM movements WHERE product_id = ? ORDER BY seq ASC'),
    productByIdSimple: db.prepare('SELECT * FROM products WHERE id = ?'),
  };

  function makeUniqueCode(baseCode, excludeId) {
    let candidate = baseCode;
    let suffix = 2;
    while (statements.productByCode.get(candidate, excludeId)) {
      const trimmed = baseCode.slice(0, 34).replace(/-+$/, '');
      candidate = `${trimmed}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  function upsertProduct(raw, user) {
    const id = normalizeId(raw.id, 'product.id');
    const codeInput = normalizeCode(raw.code);
    const name = reqString(raw.name, 'name', 160);
    const description = optString(raw.description, 'description', 2000);
    const category = reqString(raw.category, 'category', 80);
    const purpose = reqString(raw.purpose, 'purpose', 40);
    if (!PURPOSES.includes(purpose)) throw new SyncError(400, `Finalidad no válida: ${purpose}`, 'VALIDATION_ERROR');
    const unit = reqString(raw.unit, 'unit', 20);
    if (!UNITS.includes(unit)) throw new SyncError(400, `Unidad de medida no válida: ${unit}`, 'VALIDATION_ERROR');
    const contentQuantityRaw = raw.contentQuantity === undefined || raw.contentQuantity === null || raw.contentQuantity === ''
      ? 0
      : reqNumber(raw.contentQuantity, 'contentQuantity', { min: 0, max: 1e9 });
    const contentQuantity = roundQty(contentQuantityRaw);
    let contentUnit = optString(raw.contentUnit, 'contentUnit', 20);
    if (contentQuantity > 0) {
      if (!CONTENT_UNITS.includes(contentUnit)) {
        throw new SyncError(400, `Unidad de contenido no válida: ${contentUnit || '(vacía)'}`, 'VALIDATION_ERROR');
      }
    } else if (contentUnit) {
      throw new SyncError(400, 'Si indicas una unidad de contenido también debes indicar la cantidad.', 'VALIDATION_ERROR');
    } else {
      contentUnit = '';
    }
    const price = reqNumber(raw.price, 'price', { min: 0, max: 1e12 });
    const minStock = reqNumber(raw.minStock ?? 0, 'minStock', { min: 0, max: 1e12 });
    const active = toBoolInt(raw.active, 'active');
    const createdAt = reqIsoDate(raw.createdAt, 'createdAt');
    const updatedAt = reqIsoDate(raw.updatedAt, 'updatedAt');
    const createdBy = optString(raw.createdBy, 'createdBy', 160) || user.email;
    const updatedBy = optString(raw.updatedBy, 'updatedBy', 160) || user.email;

    const existing = statements.productById.get(id);
    if (existing) {
      // Last-write-wins por marca de tiempo de edición de metadatos.
      if (existing.updated_at >= updatedAt) {
        return { product: mapProduct(existing), stale: true };
      }
      const code = makeUniqueCode(codeInput, id);
      const seq = nextSeq();
      db.prepare(`
        UPDATE products
        SET code = ?, name = ?, description = ?, category = ?, purpose = ?, unit = ?,
            content_quantity = ?, content_unit = ?, price = ?,
            min_stock = ?, active = ?, updated_at = ?, updated_by = ?, seq = ?
        WHERE id = ?
      `).run(code, name, description, category, purpose, unit, contentQuantity, contentUnit, price, minStock, active, updatedAt, updatedBy, seq, id);
      return { product: mapProduct(statements.productById.get(id)), stale: false };
    }

    const code = makeUniqueCode(codeInput, id);
    const seq = nextSeq();
    db.prepare(`
      INSERT INTO products (id, code, name, description, category, purpose, unit, content_quantity, content_unit,
                            price, stock, min_stock, active, created_at, updated_at, created_by, updated_by, seq)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, code, name, description, category, purpose, unit, contentQuantity, contentUnit, price, minStock, active, createdAt, updatedAt, createdBy, updatedBy, seq);
    return { product: mapProduct(statements.productById.get(id)), stale: false };
  }

  function parseCancelInfo(raw) {
    if (!raw.cancelledAt) return null;
    return {
      cancelledAt: reqIsoDate(raw.cancelledAt, 'movement.cancelledAt'),
      cancelledBy: optString(raw.cancelledBy, 'movement.cancelledBy', 160),
      cancelledByName: optString(raw.cancelledByName, 'movement.cancelledByName', 160),
      cancelReason: optString(raw.cancelReason, 'movement.cancelReason', 500),
    };
  }

  function applyMovement(raw) {
    const id = normalizeId(raw.id, 'movement.id');
    const productId = normalizeId(raw.productId, 'movement.productId');
    const type = reqString(raw.type, 'movement.type', 20);
    if (!['entrada', 'salida', 'baja'].includes(type)) {
      throw new SyncError(400, `Tipo de movimiento no válido: ${type}`, 'VALIDATION_ERROR');
    }
    const rawQty = reqNumber(raw.quantity, 'movement.quantity', { min: 0, max: 1e9 });
    if (rawQty <= 0) throw new SyncError(400, 'La cantidad debe ser mayor que cero.', 'VALIDATION_ERROR');
    const quantity = roundQty(rawQty);
    const reason = optString(raw.reason, 'movement.reason', 120) || 'Sin especificar';
    const note = optString(raw.note, 'movement.note', 500);
    const createdAt = reqIsoDate(raw.createdAt, 'movement.createdAt');
    const createdBy = optString(raw.createdBy, 'movement.createdBy', 160);
    const createdByName = optString(raw.createdByName, 'movement.createdByName', 160);
    const deviceId = optString(raw.deviceId, 'movement.deviceId', 100);
    const cancelInfo = parseCancelInfo(raw);

    const existing = statements.movementById.get(id);
    if (existing) {
      if (existing.cancelled_at) return { accepted: true, duplicate: true };
      if (!cancelInfo) return { accepted: true, duplicate: true };

      // Cancelación de un movimiento ya existente: revertir su efecto en el stock.
      const existingProduct = statements.productById.get(existing.product_id);
      if (!existingProduct) {
        return { accepted: false, cancelRejected: true, reason: 'PRODUCT_NOT_FOUND', message: 'El producto del movimiento ya no existe en el servidor.' };
      }
      if (!existingProduct.active) {
        return { accepted: false, cancelRejected: true, reason: 'PRODUCT_ARCHIVED', message: 'El producto está archivado en el servidor. Reactívalo antes de anular sus movimientos.' };
      }
      const newStock = roundQty(Number(existingProduct.stock) - Number(existing.delta));
      if (newStock < -EPSILON) {
        return {
          accepted: false,
          cancelRejected: true,
          reason: 'INSUFFICIENT_STOCK',
          message: `No se puede cancelar: el stock del servidor no alcanza para revertir este movimiento (disponible: ${roundQty(Number(existingProduct.stock))} ${existingProduct.unit}).`,
        };
      }
      const productSeq = nextSeq();
      const movementSeq = nextSeq();
      db.prepare('UPDATE products SET stock = ?, seq = ? WHERE id = ?').run(Math.max(0, newStock), productSeq, existing.product_id);
      db.prepare(`
        UPDATE movements
        SET cancelled_at = ?, cancelled_by = ?, cancelled_by_name = ?, cancel_reason = ?, seq = ?
        WHERE id = ?
      `).run(cancelInfo.cancelledAt, cancelInfo.cancelledBy, cancelInfo.cancelledByName, cancelInfo.cancelReason, movementSeq, id);
      return { accepted: true, duplicate: false, cancelled: true };
    }

    const product = statements.productById.get(productId);
    if (!product) {
      return { accepted: false, reason: 'PRODUCT_NOT_FOUND', message: 'El producto ya no existe en el servidor.' };
    }

    const delta = roundQty(type === 'entrada' ? quantity : -quantity);
    const insertMovement = db.prepare(`
      INSERT INTO movements (id, product_id, product_code, product_name, type, quantity, delta, reason, note,
                             created_at, created_by, created_by_name, device_id,
                             cancelled_at, cancelled_by, cancelled_by_name, cancel_reason, seq)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    if (cancelInfo) {
      // Movimiento creado y cancelado sin haberse sincronizado: su efecto neto en el stock es cero.
      const movementSeq = nextSeq();
      insertMovement.run(
        id, productId, product.code, product.name, type, quantity, delta, reason, note,
        createdAt, createdBy, createdByName, deviceId,
        cancelInfo.cancelledAt, cancelInfo.cancelledBy, cancelInfo.cancelledByName, cancelInfo.cancelReason, movementSeq,
      );
      return { accepted: true, duplicate: false, cancelled: true };
    }

    if (!product.active) {
      return { accepted: false, reason: 'PRODUCT_ARCHIVED', message: 'El producto está archivado en el servidor.' };
    }

    const newStock = roundQty(Number(product.stock) + delta);
    if (newStock < -EPSILON) {
      return {
        accepted: false,
        reason: 'INSUFFICIENT_STOCK',
        message: `Stock insuficiente en el servidor (disponible: ${roundQty(Number(product.stock))} ${product.unit}).`,
      };
    }

    const productSeq = nextSeq();
    const movementSeq = nextSeq();
    db.prepare('UPDATE products SET stock = ?, seq = ? WHERE id = ?').run(Math.max(0, newStock), productSeq, productId);
    insertMovement.run(
      id, productId, product.code, product.name, type, quantity, delta, reason, note,
      createdAt, createdBy, createdByName, deviceId, '', '', '', '', movementSeq,
    );
    return { accepted: true, duplicate: false };
  }

  function applyActivity(raw) {
    const id = normalizeId(raw.id, 'activity.id');
    const timestamp = reqIsoDate(raw.timestamp, 'activity.timestamp');
    const actorEmail = optString(raw.actorEmail, 'activity.actorEmail', 160);
    const actorName = optString(raw.actorName, 'activity.actorName', 160);
    const action = reqString(raw.action, 'activity.action', 60);
    const productId = optString(raw.productId, 'activity.productId', 100);
    const productName = optString(raw.productName, 'activity.productName', 160);
    const detail = optString(raw.detail, 'activity.detail', 600);

    if (statements.activityById.get(id)) return { inserted: false };
    const seq = nextSeq();
    db.prepare(`
      INSERT INTO activities (id, timestamp, actor_email, actor_name, action, product_id, product_name, detail, seq)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, timestamp, actorEmail, actorName, action, productId, productName, detail, seq);
    return { inserted: true };
  }

  function processSync(user, body) {
    if (!body || typeof body !== 'object') throw new SyncError(400, 'Cuerpo de sincronización inválido.', 'VALIDATION_ERROR');
    const incomingProducts = body.products ?? [];
    const incomingMovements = body.movements ?? [];
    const incomingActivities = body.activities ?? [];
    if (!Array.isArray(incomingProducts) || !Array.isArray(incomingMovements) || !Array.isArray(incomingActivities)) {
      throw new SyncError(400, 'Las colecciones de sincronización deben ser arreglos.', 'VALIDATION_ERROR');
    }
    if (incomingProducts.length > 5000 || incomingMovements.length > 10000 || incomingActivities.length > 20000) {
      throw new SyncError(413, 'Demasiados cambios en una sola sincronización. Divide el lote.', 'SYNC_TOO_LARGE');
    }
    if (user?.role !== 'admin' && incomingProducts.length > 0) {
      throw new SyncError(
        403,
        'Solo un administrador puede crear o modificar productos. Tus movimientos locales siguen guardados; inicia sesión como administrador para sincronizarlos.',
        'ADMIN_REQUIRED',
      );
    }

    let since = Number.isFinite(Number(body.since)) ? Math.max(0, Math.floor(Number(body.since))) : 0;
    const epoch = getMeta('epoch');
    const currentSeq = Number(getMeta('seq', '0'));
    const epochMismatch = Boolean(body.epoch) && body.epoch !== epoch;
    const reset = Boolean(body.fullReset) || epochMismatch || since > currentSeq;
    if (reset) since = 0;

    const acceptedMovementIds = [];
    const rejectedMovements = [];
    const rejectedCancellations = [];
    const rejectedSet = new Set();
    const rejectedCancelSet = new Set();
    const acceptedProductIds = new Set();
    const staleProductIds = new Set();
    const staleMovementIds = new Set();

    db.exec('BEGIN IMMEDIATE');
    try {
      for (const raw of incomingProducts) {
        if (!raw || typeof raw !== 'object') throw new SyncError(400, 'Producto inválido en la sincronización.', 'VALIDATION_ERROR');
        const result = upsertProduct(raw, user);
        acceptedProductIds.add(result.product.id);
        if (result.stale) staleProductIds.add(result.product.id);
      }

      for (const raw of incomingMovements) {
        if (!raw || typeof raw !== 'object') throw new SyncError(400, 'Movimiento inválido en la sincronización.', 'VALIDATION_ERROR');
        const id = normalizeId(raw.id, 'movement.id');
        const result = applyMovement(raw);
        if (result.accepted) {
          acceptedMovementIds.push(id);
        } else if (result.cancelRejected) {
          rejectedCancelSet.add(id);
          rejectedCancellations.push({ id, code: result.reason, message: result.message });
          const existing = statements.movementById.get(id);
          if (existing) {
            staleMovementIds.add(id);
            staleProductIds.add(existing.product_id);
          }
        } else {
          rejectedSet.add(id);
          rejectedMovements.push({ id, code: result.reason, message: result.message });
        }
      }

      for (const raw of incomingActivities) {
        if (!raw || typeof raw !== 'object') throw new SyncError(400, 'Actividad inválida en la sincronización.', 'VALIDATION_ERROR');
        const id = normalizeId(raw.id, 'activity.id');
        // No registrar en la bitácora actividades de movimientos o cancelaciones rechazadas.
        const relatedMovementId = id.startsWith('mov-') ? id.slice(4) : id.startsWith('cancel-') ? id.slice(7) : null;
        if (relatedMovementId && (rejectedSet.has(relatedMovementId) || rejectedCancelSet.has(relatedMovementId))) continue;
        if (id.startsWith('cancel-') && !statements.movementById.get(id.slice(7))) continue;
        applyActivity(raw);
      }

      const cursor = Number(getMeta('seq', '0'));
      const productRows = db.prepare('SELECT * FROM products WHERE seq > ? ORDER BY seq ASC').all(since);
      const products = productRows.map(mapProduct);
      const includedProductIds = new Set(products.map((p) => p.id));
      for (const id of staleProductIds) {
        if (!includedProductIds.has(id)) {
          const row = statements.productById.get(id);
          if (row) {
            products.push(mapProduct(row));
            includedProductIds.add(id);
          }
        }
      }
      const movementRows = db.prepare('SELECT * FROM movements WHERE seq > ? ORDER BY seq ASC').all(since);
      const movements = movementRows.map(mapMovement);
      const includedMovementIds = new Set(movements.map((m) => m.id));
      for (const id of staleMovementIds) {
        if (!includedMovementIds.has(id)) {
          const row = statements.movementById.get(id);
          if (row) {
            movements.push(mapMovement(row));
            includedMovementIds.add(id);
          }
        }
      }
      const activities = db
        .prepare('SELECT * FROM activities WHERE seq > ? ORDER BY seq ASC')
        .all(since)
        .map(mapActivity)
        // Los inicios de sesión solo los recibe el administrador para monitorear la actividad.
        .filter((activity) => user?.role === 'admin' || activity.action !== 'sesion_iniciada');

      db.exec('COMMIT');
      return {
        ok: true,
        cursor,
        epoch,
        reset,
        serverTime: new Date().toISOString(),
        products,
        movements,
        activities,
        acceptedMovementIds,
        rejectedMovements,
        rejectedCancellations,
        acceptedProductIds: [...acceptedProductIds],
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function publicCatalog() {
    const products = db
      .prepare('SELECT * FROM products WHERE active = 1 ORDER BY name COLLATE NOCASE ASC')
      .all()
      .map(mapProduct);
    const topProducts = db
      .prepare(`
        SELECT m.product_id AS productId, p.code, p.name, p.category, p.purpose, p.unit,
               p.content_quantity AS contentQuantity, p.content_unit AS contentUnit,
               p.price, p.stock, p.min_stock AS minStock,
               SUM(m.quantity) AS totalMoved,
               SUM(CASE WHEN m.type = 'entrada' THEN m.quantity ELSE 0 END) AS totalEntrada,
               SUM(CASE WHEN m.type = 'salida' THEN m.quantity ELSE 0 END) AS totalSalida,
               SUM(CASE WHEN m.type = 'baja' THEN m.quantity ELSE 0 END) AS totalBaja,
               COUNT(*) AS movementCount
        FROM movements m
        JOIN products p ON p.id = m.product_id
        WHERE p.active = 1 AND m.cancelled_at = ''
        GROUP BY m.product_id
        ORDER BY totalMoved DESC, movementCount DESC, p.name COLLATE NOCASE ASC
        LIMIT 5
      `)
      .all()
      .map((row) => ({
        productId: row.productId,
        code: row.code,
        name: row.name,
        category: row.category,
        purpose: row.purpose,
        unit: row.unit,
        contentQuantity: roundQty(Number(row.contentQuantity || 0)),
        contentUnit: row.contentUnit || '',
        price: Number(row.price),
        stock: roundQty(Number(row.stock)),
        minStock: Number(row.minStock),
        totalMoved: roundQty(Number(row.totalMoved)),
        totalEntrada: roundQty(Number(row.totalEntrada)),
        totalSalida: roundQty(Number(row.totalSalida)),
        totalBaja: roundQty(Number(row.totalBaja)),
        movementCount: Number(row.movementCount),
      }));
    return {
      products,
      topProducts,
      generatedAt: new Date().toISOString(),
      epoch: getMeta('epoch'),
    };
  }

  function recordActivity({
    id,
    timestamp,
    actorEmail = '',
    actorName = '',
    action,
    productId = '',
    productName = '',
    detail = '',
  }) {
    const activityId = id || `act-${crypto.randomUUID()}`;
    const at = timestamp || new Date().toISOString();
    db.prepare(`
      INSERT INTO activities (id, timestamp, actor_email, actor_name, action, product_id, product_name, detail, seq)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(activityId, at, actorEmail, actorName, action, productId, productName, detail, nextSeq());
    return mapActivity(statements.activityById.get(activityId));
  }

  function listUsers() {
    return db
      .prepare('SELECT id, email, name, role, created_at AS createdAt, updated_at AS updatedAt FROM users ORDER BY created_at ASC')
      .all()
      .map((row) => ({ ...row, role: row.role === 'admin' ? 'admin' : 'worker' }));
  }

  function createUser({ name, email, role, passwordHash }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (statements.userByEmail.get(normalizedEmail)) {
      throw new SyncError(409, 'Ya existe una cuenta con ese correo electrónico.', 'EMAIL_TAKEN');
    }
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO users (id, email, name, role, password_hash, session_version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?)
    `).run(id, normalizedEmail, name, role, passwordHash, now, now);
    const row = statements.userById.get(id);
    return { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at, updatedAt: row.updated_at };
  }

  function deleteUser(id) {
    const existing = statements.userById.get(id);
    if (!existing) throw new SyncError(404, 'La cuenta ya no existe.', 'USER_NOT_FOUND');
    if (existing.role === 'admin') {
      throw new SyncError(400, 'No se puede eliminar la cuenta de administrador.', 'CANNOT_DELETE_ADMIN');
    }
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
    return { id, email: existing.email };
  }

  function health() {
    return {
      status: 'ok',
      service: 'inventra-sync',
      version: '1.0.0',
      time: new Date().toISOString(),
      epoch: getMeta('epoch'),
      demoMode: getMeta('demo_seeded') === '1',
      productCount: db.prepare('SELECT COUNT(*) AS total FROM products').get().total,
    };
  }

  function close() {
    db.close();
  }

  return {
    db,
    getMeta,
    setMeta,
    getUserByEmail: (email) => statements.userByEmail.get(String(email || '').trim().toLowerCase()),
    getUserById: (id) => statements.userById.get(id),
    setUserPassword(userId, passwordHash) {
      const now = new Date().toISOString();
      db.prepare('UPDATE users SET password_hash = ?, session_version = session_version + 1, updated_at = ? WHERE id = ?').run(passwordHash, now, userId);
      return statements.userById.get(userId);
    },
    listUsers,
    createUser,
    deleteUser,
    recordActivity,
    processSync,
    publicCatalog,
    health,
    close,
    _internal: { mapProduct, mapMovement, mapActivity, isDiscreteUnit },
  };
}

export function defaultPaths(serverRoot) {
  return {
    dbPath: path.resolve(serverRoot, process.env.DB_PATH || './data/inventra.db'),
  };
}
