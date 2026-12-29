import Dexie, { type Table } from 'dexie';
import type {
  Activity,
  AlertRow,
  Credential,
  Movement,
  Product,
  SettingRow,
} from '../types';
import { DEFAULT_ADMIN, buildSeedData } from './catalog';
import { createCredential, randomId } from './crypto';
import { normalizeEmail } from './format';

export class InventraDatabase extends Dexie {
  products!: Table<Product, string>;
  movements!: Table<Movement, string>;
  activities!: Table<Activity, string>;
  credentials!: Table<Credential, string>;
  settings!: Table<SettingRow, string>;
  alerts!: Table<AlertRow, number>;

  constructor() {
    super('inventra-db');
    this.version(1).stores({
      products: 'id, &code, name, category, purpose, unit, updatedAt',
      movements: 'id, productId, type, createdAt',
      activities: 'id, timestamp, action, productId',
      credentials: 'email',
      settings: 'key',
      alerts: '++id, createdAt',
    });
    /* v2: contenido por producto, cancelación de movimientos y roles de usuario. */
    this.version(2)
      .stores({
        products: 'id, &code, name, category, purpose, unit, contentUnit, updatedAt',
        movements: 'id, productId, type, createdAt, cancelledAt',
        activities: 'id, timestamp, action, productId',
        credentials: 'email',
        settings: 'key',
        alerts: '++id, createdAt',
      })
      .upgrade(async (tx) => {
        await tx.table('products').toCollection().modify((product: Product) => {
          if (typeof product.contentQuantity !== 'number') product.contentQuantity = 0;
          if (typeof product.contentUnit !== 'string') product.contentUnit = '';
        });
        await tx.table('movements').toCollection().modify((movement: Movement) => {
          if (movement.cancelledAt === undefined) movement.cancelledAt = null;
          if (typeof movement.cancelledBy !== 'string') movement.cancelledBy = '';
          if (typeof movement.cancelledByName !== 'string') movement.cancelledByName = '';
          if (typeof movement.cancelReason !== 'string') movement.cancelReason = '';
        });
        await tx.table('credentials').toCollection().modify((credential: Credential) => {
          if (credential.role !== 'admin' && credential.role !== 'worker') credential.role = 'admin';
        });
      });
  }
}

export const db = new InventraDatabase();

const DEFAULT_SERVER_URL = (import.meta.env.VITE_DEFAULT_SERVER_URL as string | undefined)?.trim() || '';

export async function getSetting(key: string): Promise<string | null> {
  const row = await db.settings.get(key);
  return row ? row.value : null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await db.settings.put({ key, value });
}

export async function removeSetting(key: string): Promise<void> {
  await db.settings.delete(key);
}

export async function getServerUrl(): Promise<string> {
  const stored = await getSetting('serverUrl');
  return stored ?? DEFAULT_SERVER_URL;
}

export async function getCurrencyCode(): Promise<string> {
  return (await getSetting('currency')) || 'USD';
}

export async function getDeviceId(): Promise<string> {
  let deviceId = await getSetting('deviceId');
  if (!deviceId) {
    deviceId = randomId();
    await setSetting('deviceId', deviceId);
  }
  return deviceId;
}

let initPromise: Promise<void> | null = null;

/**
 * Abre la base local y, si es la primera ejecución, carga los datos de ejemplo
 * y el administrador inicial. Es idempotente.
 */
export function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = initialize().catch((error) => {
      initPromise = null;
      throw error;
    });
  }
  return initPromise;
}

async function initialize(): Promise<void> {
  await db.open();
  const initialized = await getSetting('initialized');
  const deviceId = (await getSetting('deviceId')) || randomId();

  if (initialized === '1') {
    if (!(await getSetting('deviceId'))) await setSetting('deviceId', deviceId);
    return;
  }

  const seed = buildSeedData(new Date());
  const adminEmail = normalizeEmail(DEFAULT_ADMIN.email);
  const credential = createCredential(adminEmail, DEFAULT_ADMIN.name, DEFAULT_ADMIN.password, 'admin');

  await db.transaction('rw', [db.products, db.movements, db.activities, db.credentials, db.settings, db.alerts], async () => {
    const existingProducts = await db.products.count();
    if (existingProducts === 0) {
      await db.products.bulkAdd(seed.products);
      await db.movements.bulkAdd(seed.movements);
      await db.activities.bulkAdd(seed.activities);
    }
    await db.credentials.put(credential);
    await db.settings.bulkPut([
      { key: 'initialized', value: '1' },
      { key: 'deviceId', value: deviceId },
      { key: 'serverUrl', value: DEFAULT_SERVER_URL },
      { key: 'currency', value: 'USD' },
      { key: 'lastSyncAt', value: '' },
      { key: 'seededAt', value: new Date().toISOString() },
      { key: 'publicTopProducts', value: '[]' },
    ]);
  });
}

export async function resetLocalDatabase(): Promise<void> {
  await db.delete();
  initPromise = null;
  window.location.reload();
}
