import type {
  Activity,
  ActivityAction,
  Movement,
  MovementType,
  Product,
  StaffSession,
  SyncResult,
  TopProductSummary,
} from '../types';
import { ApiError, apiRequest } from './api';
import { roundQty } from './catalog';
import { db, getDeviceId, getServerUrl, removeSetting, setSetting } from './db';
import { normalizeText } from './format';

export class SessionExpiredError extends Error {
  code: string;

  constructor(message: string, code = 'SESSION_EXPIRED') {
    super(message);
    this.name = 'SessionExpiredError';
    this.code = code;
  }
}

export class PendingChangesError extends Error {
  code = 'PENDING_CHANGES';

  constructor(message: string) {
    super(message);
    this.name = 'PendingChangesError';
  }
}

interface ServerProduct {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  unit: string;
  contentQuantity?: number;
  contentUnit?: string;
  price: number;
  stock: number;
  minStock: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
}

interface ServerMovement {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  type: MovementType;
  quantity: number;
  delta: number;
  reason: string;
  note: string;
  createdAt: string;
  createdBy: string;
  createdByName: string;
  deviceId: string;
  cancelledAt?: string | null;
  cancelledBy?: string;
  cancelledByName?: string;
  cancelReason?: string;
}

interface ServerActivity {
  id: string;
  timestamp: string;
  actorEmail: string;
  actorName: string;
  action: ActivityAction;
  productId: string;
  productName: string;
  detail: string;
}

interface SyncResponse {
  ok: boolean;
  cursor: number;
  epoch: string;
  reset: boolean;
  serverTime: string;
  products: ServerProduct[];
  movements: ServerMovement[];
  activities: ServerActivity[];
  acceptedMovementIds: string[];
  rejectedMovements: Array<{ id: string; code: string; message: string }>;
  rejectedCancellations?: Array<{ id: string; code: string; message: string }>;
  acceptedProductIds: string[];
}

interface PublicCatalogResponse {
  products: ServerProduct[];
  topProducts: TopProductSummary[];
  generatedAt: string;
  epoch: string;
}

function serverProductToLocal(p: ServerProduct): Product {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    description: p.description || '',
    category: p.category,
    purpose: p.purpose,
    unit: p.unit,
    contentQuantity: roundQty(Number(p.contentQuantity || 0)),
    contentUnit: p.contentUnit || '',
    price: Number(p.price),
    stock: roundQty(Number(p.stock)),
    minStock: Number(p.minStock),
    active: Boolean(p.active),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    createdBy: p.createdBy || '',
    updatedBy: p.updatedBy || '',
    pending: false,
    isDemo: false,
  };
}

function serverMovementToLocal(m: ServerMovement): Movement {
  return {
    id: m.id,
    productId: m.productId,
    productCode: m.productCode || '',
    productName: m.productName || '',
    type: m.type,
    quantity: Number(m.quantity),
    delta: Number(m.delta),
    reason: m.reason || '',
    note: m.note || '',
    createdAt: m.createdAt,
    createdBy: m.createdBy || '',
    createdByName: m.createdByName || '',
    deviceId: m.deviceId || '',
    cancelledAt: m.cancelledAt || null,
    cancelledBy: m.cancelledBy || '',
    cancelledByName: m.cancelledByName || '',
    cancelReason: m.cancelReason || '',
    pending: false,
    isDemo: false,
  };
}

function serverActivityToLocal(a: ServerActivity): Activity {
  return {
    id: a.id,
    timestamp: a.timestamp,
    actorEmail: a.actorEmail || '',
    actorName: a.actorName || '',
    action: a.action,
    productId: a.productId || '',
    productName: a.productName || '',
    detail: a.detail || '',
    pending: false,
    isDemo: false,
  };
}

/**
 * Envía los cambios locales pendientes al servidor y descarga las novedades.
 * Requiere una sesión del personal (administrador o trabajador) con token válido.
 */
export async function syncAdmin(session: StaffSession): Promise<SyncResult> {
  if (!session.token) {
    throw new SessionExpiredError(
      'Inicia sesión con conexión a internet para sincronizar. Mientras tanto puedes seguir trabajando sin conexión.',
      'NO_TOKEN',
    );
  }

  const serverUrl = await getServerUrl();
  const deviceId = await getDeviceId();
  const cursorRaw = await (async () => {
    const row = await db.settings.get('cursor');
    return row?.value ?? null;
  })();
  const cursor = cursorRaw !== null && cursorRaw !== '' && Number.isFinite(Number(cursorRaw)) ? Number(cursorRaw) : null;
  const epoch = (await db.settings.get('serverEpoch'))?.value || null;
  const forceReset = (await db.settings.get('forceReset'))?.value === '1';

  const pendingProducts = await db.products.filter((p) => p.pending === true).toArray();
  const pendingMovements = await db.movements.filter((m) => m.pending === true).toArray();
  const pendingActivities = await db.activities.filter((a) => a.pending === true).toArray();

  const payload = {
    since: cursor ?? 0,
    epoch: forceReset ? null : epoch,
    fullReset: forceReset,
    deviceId,
    products: pendingProducts.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      description: p.description,
      category: p.category,
      purpose: p.purpose,
      unit: p.unit,
      contentQuantity: p.contentQuantity ?? 0,
      contentUnit: p.contentUnit ?? '',
      price: p.price,
      minStock: p.minStock,
      active: p.active,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      createdBy: p.createdBy,
      updatedBy: p.updatedBy,
    })),
    movements: pendingMovements.map((m) => ({
      id: m.id,
      productId: m.productId,
      type: m.type,
      quantity: m.quantity,
      reason: m.reason,
      note: m.note,
      createdAt: m.createdAt,
      createdBy: m.createdBy,
      createdByName: m.createdByName,
      deviceId: m.deviceId,
      cancelledAt: m.cancelledAt || null,
      cancelledBy: m.cancelledBy || '',
      cancelledByName: m.cancelledByName || '',
      cancelReason: m.cancelReason || '',
    })),
    activities: pendingActivities.map((a) => ({
      id: a.id,
      timestamp: a.timestamp,
      actorEmail: a.actorEmail,
      actorName: a.actorName,
      action: a.action,
      productId: a.productId || '',
      productName: a.productName || '',
      detail: a.detail || '',
    })),
  };

  let data: SyncResponse;
  try {
    data = await apiRequest<SyncResponse>(serverUrl, '/sync', {
      method: 'POST',
      token: session.token,
      body: payload,
      timeoutMs: 30000,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw new SessionExpiredError(error.message, error.code);
    }
    throw error;
  }

  const pushedProductIds = new Set(pendingProducts.map((p) => p.id));
  const pushedProductById = new Map(pendingProducts.map((p) => [p.id, p]));
  const pushedMovementIds = new Set(pendingMovements.map((m) => m.id));
  const pushedActivityIds = new Set(pendingActivities.map((a) => a.id));
  const pendingMovementsById = new Map(pendingMovements.map((m) => [m.id, m]));
  const pendingActivitiesById = new Map(pendingActivities.map((a) => [a.id, a]));
  const isFirstFullPull = (cursor ?? 0) === 0 && !data.reset;
  const syncedAt = new Date().toISOString();
  const alertMessages: string[] = [];

  await db.transaction(
    'rw',
    [db.products, db.movements, db.activities, db.settings, db.alerts],
    async () => {
      const productNameById = new Map<string, string>();
      const unitById = new Map<string, string>();
      for (const p of await db.products.toArray()) {
        productNameById.set(p.id, p.name);
        unitById.set(p.id, p.unit);
      }

      /* 1. Movimientos rechazados por el servidor: revertir su efecto local */
      for (const rejected of data.rejectedMovements) {
        const localMovement = pendingMovementsById.get(rejected.id) ?? (await db.movements.get(rejected.id));
        if (!localMovement) continue;
        const productName = localMovement.productName || productNameById.get(localMovement.productId) || 'Producto';
        const unit = unitById.get(localMovement.productId) || '';
        const verb = localMovement.type === 'entrada' ? 'entrada' : localMovement.type === 'salida' ? 'salida' : 'baja';
        const message = `Se rechazó una ${verb} de ${localMovement.quantity} ${unit} de "${productName}": ${rejected.message}`.replace(/\s+/g, ' ').trim();
        alertMessages.push(message);
        await db.alerts.add({ createdAt: syncedAt, message, code: rejected.code });

        // Revertir stock local (el registro canónico del producto, si viene, lo sobrescribe después).
        const localProduct = await db.products.get(localMovement.productId);
        if (localProduct) {
          const revertedStock = Math.max(0, roundQty(localProduct.stock - localMovement.delta));
          await db.products.put({ ...localProduct, stock: revertedStock });
        }
        await db.movements.delete(rejected.id);
        await db.activities.delete(`mov-${rejected.id}`);
        await db.activities.delete(`cancel-${rejected.id}`);
      }

      /* 1b. Anulaciones rechazadas por el servidor: deshacer la anulación local */
      for (const rejected of data.rejectedCancellations ?? []) {
        const localMovement = pendingMovementsById.get(rejected.id) ?? (await db.movements.get(rejected.id));
        if (!localMovement) continue;
        const restored: Movement = {
          ...localMovement,
          cancelledAt: null,
          cancelledBy: '',
          cancelledByName: '',
          cancelReason: '',
          pending: false,
        };
        const productName = localMovement.productName || productNameById.get(localMovement.productId) || 'Producto';
        const unit = unitById.get(localMovement.productId) || '';
        const verb = localMovement.type === 'entrada' ? 'entrada' : localMovement.type === 'salida' ? 'salida' : 'baja';
        const message = `No se pudo anular una ${verb} de ${formatQtyText(localMovement.quantity)} ${unit} de "${productName}": ${rejected.message}`.replace(/\s+/g, ' ').trim();
        alertMessages.push(message);
        await db.alerts.add({ createdAt: syncedAt, message, code: rejected.code });

        // Revertir el efecto local de la anulación (la copia canónica del servidor, si viene, se aplica después).
        const localProduct = await db.products.get(localMovement.productId);
        if (localProduct) {
          const revertedStock = Math.max(0, roundQty(localProduct.stock + Number(localMovement.delta || 0)));
          await db.products.put({ ...localProduct, stock: revertedStock });
        }
        await db.movements.put(restored);
        await db.activities.delete(`cancel-${rejected.id}`);
      }

      /* 2. Aplicar productos canónicos del servidor.
         Si el producto local tiene un cambio pendiente más reciente que la copia recibida
         (por ejemplo, una edición hecha mientras esta sincronización estaba en curso),
         se conserva tal cual y se enviará en la siguiente sincronización. */
      const serverProductIds = new Set<string>();
      for (const sp of data.products) {
        serverProductIds.add(sp.id);
        const local = await db.products.get(sp.id);
        if (local && local.pending && local.updatedAt > sp.updatedAt) continue;
        await db.products.put(serverProductToLocal(sp));
      }
      for (const id of data.acceptedProductIds) {
        // Si el servidor aceptó el producto pero por alguna razón no vino en la respuesta, se limpia el pendiente
        // solo si el registro local no volvió a cambiar mientras la sincronización estaba en curso.
        serverProductIds.add(id);
        const local = await db.products.get(id);
        const pushed = pushedProductById.get(id);
        if (local && local.pending && (!pushed || local.updatedAt <= pushed.updatedAt)) {
          await db.products.put({ ...local, pending: false, isDemo: false });
        }
      }

      /* 3. Aplicar movimientos del servidor */
      const serverMovementIds = new Set<string>();
      for (const sm of data.movements) {
        serverMovementIds.add(sm.id);
        await db.movements.put(serverMovementToLocal(sm));
      }
      for (const id of data.acceptedMovementIds) {
        if (!serverMovementIds.has(id)) {
          const local = await db.movements.get(id);
          if (local) {
            serverMovementIds.add(id);
            await db.movements.put({ ...local, pending: false, isDemo: false });
          }
        }
      }

      /* 4. Aplicar actividades del servidor */
      const serverActivityIds = new Set<string>();
      for (const sa of data.activities) {
        serverActivityIds.add(sa.id);
        await db.activities.put(serverActivityToLocal(sa));
      }
      for (const id of pushedActivityIds) {
        if (!serverActivityIds.has(id)) {
          const local = await db.activities.get(id);
          if (local) {
            await db.activities.put({ ...local, pending: false, isDemo: false });
          }
        }
      }
      // Actividades de movimientos aceptados que no vinieron en la respuesta (idempotencia)
      for (const id of data.acceptedMovementIds) {
        const activityId = `mov-${id}`;
        if (!serverActivityIds.has(activityId)) {
          const local = await db.activities.get(activityId);
          if (local) await db.activities.put({ ...local, pending: false, isDemo: false });
        }
      }
      // Seguridad: cualquier registro pendiente que el servidor aceptó explícitamente deja de estar pendiente.
      for (const id of pushedMovementIds) {
        if (data.acceptedMovementIds.includes(id)) {
          const local = await db.movements.get(id);
          if (local && local.pending) await db.movements.put({ ...local, pending: false });
        }
      }
      for (const id of pushedProductIds) {
        if (data.acceptedProductIds.includes(id)) {
          const local = await db.products.get(id);
          const pushed = pushedProductById.get(id);
          if (local && local.pending && pushed && local.updatedAt <= pushed.updatedAt) {
            await db.products.put({ ...local, pending: false });
          }
        }
      }

      /* 5. Limpieza de datos locales que ya no existen en el servidor */
      if (data.reset) {
        // El servidor cambió (nueva base, otra URL): su catálogo es la fuente de verdad.
        const localProducts = await db.products.toArray();
        for (const lp of localProducts) {
          if (!serverProductIds.has(lp.id)) await db.products.delete(lp.id);
        }
        const localMovements = await db.movements.toArray();
        for (const lm of localMovements) {
          if (!serverMovementIds.has(lm.id)) await db.movements.delete(lm.id);
        }
        const localActivities = await db.activities.toArray();
        for (const la of localActivities) {
          if (!serverActivityIds.has(la.id) && la.action !== 'sesion_iniciada') {
            await db.activities.delete(la.id);
          }
        }
      } else if (isFirstFullPull) {
        // Primera sincronización: retirar los datos de ejemplo que el servidor no tenga.
        const localProducts = await db.products.toArray();
        for (const lp of localProducts) {
          if (lp.isDemo && !lp.pending && !serverProductIds.has(lp.id)) {
            await db.products.delete(lp.id);
          }
        }
        const localMovements = await db.movements.toArray();
        for (const lm of localMovements) {
          if (lm.isDemo && !lm.pending && !serverMovementIds.has(lm.id)) {
            await db.movements.delete(lm.id);
          }
        }
        const localActivities = await db.activities.toArray();
        for (const la of localActivities) {
          if (la.isDemo && !la.pending && !serverActivityIds.has(la.id)) {
            await db.activities.delete(la.id);
          }
        }
      }

      /* 6. Guardar cursor y metadatos de sincronización */
      await db.settings.bulkPut([
        { key: 'cursor', value: String(data.cursor) },
        { key: 'serverEpoch', value: data.epoch },
        { key: 'lastSyncAt', value: syncedAt },
      ]);
      await db.settings.delete('forceReset');
    },
  );

  const totalPushed = pendingProducts.length + pendingMovements.length + pendingActivities.length;
  const acceptedOwnMovements = data.acceptedMovementIds.length;
  const rejectedCount = data.rejectedMovements.length;
  const rejectedCancellationCount = (data.rejectedCancellations ?? []).length;
  const rejectedTotal = rejectedCount + rejectedCancellationCount;

  let message: string;
  if (rejectedTotal > 0) {
    message = `Sincronización completada con ${rejectedTotal} ${rejectedTotal === 1 ? 'conflicto' : 'conflictos'} de stock o catálogo. Revisa las alertas.`;
  } else if (totalPushed > 0) {
    message = `Sincronización completada: ${totalPushed} ${totalPushed === 1 ? 'cambio enviado' : 'cambios enviados'} y ${data.products.length} ${data.products.length === 1 ? 'producto recibido' : 'productos recibidos'}.`;
  } else {
    message = `Catálogo actualizado. ${data.products.length} ${data.products.length === 1 ? 'producto recibido' : 'productos recibidos'} del servidor.`;
  }

  return {
    ok: true,
    message,
    syncedAt,
    applied: {
      products: data.products.length,
      movements: data.movements.length,
      activities: data.activities.length,
    },
    pushed: {
      products: pendingProducts.length,
      movements: pendingMovements.length,
      acceptedMovements: acceptedOwnMovements,
      rejectedMovements: rejectedCount,
      rejectedCancellations: rejectedCancellationCount,
      activities: pendingActivities.length,
    },
    alerts: alertMessages,
  };
}

export async function countPendingChanges(): Promise<number> {
  const [products, movements, activities] = await Promise.all([
    db.products.filter((p) => p.pending === true).count(),
    db.movements.filter((m) => m.pending === true).count(),
    db.activities.filter((a) => a.pending === true).count(),
  ]);
  return products + movements + activities;
}

/**
 * Cambios que impiden actualizar el catálogo de consulta: productos y movimientos pendientes.
 * Las actividades pendientes (bitácora) son solo registros de auditoría y no bloquean la descarga.
 */
export async function countBlockingPendingChanges(): Promise<number> {
  const [products, movements] = await Promise.all([
    db.products.filter((p) => p.pending === true).count(),
    db.movements.filter((m) => m.pending === true).count(),
  ]);
  return products + movements;
}

/**
 * Actualiza el catálogo para usuarios de consulta (sin autenticación).
 * Solo descarga productos activos y el resumen de mayor movimiento.
 * No se ejecuta si este dispositivo tiene cambios de administrador pendientes.
 */
export async function syncPublicCatalog(): Promise<SyncResult> {
  const pending = await countBlockingPendingChanges();
  if (pending > 0) {
    throw new PendingChangesError(
      'Este dispositivo tiene cambios de administrador sin sincronizar. Inicia sesión como administrador con conexión para enviarlos antes de actualizar el catálogo de consulta.',
    );
  }

  const serverUrl = await getServerUrl();
  const previousEpoch = (await db.settings.get('serverEpoch'))?.value || null;
  let data: PublicCatalogResponse;
  try {
    data = await apiRequest<PublicCatalogResponse>(serverUrl, '/public/catalog', { timeoutMs: 15000 });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw error;
  }

  const syncedAt = new Date().toISOString();
  const returnedIds = new Set(data.products.map((p) => p.id));

  await db.transaction('rw', [db.products, db.settings], async () => {
    for (const sp of data.products) {
      await db.products.put(serverProductToLocal(sp));
    }
    // Los productos activos que el servidor ya no ofrece dejan de estar disponibles.
    const localActive = await db.products.filter((p) => p.active === true).toArray();
    for (const lp of localActive) {
      if (!returnedIds.has(lp.id)) {
        await db.products.put({ ...lp, active: false, pending: false });
      }
    }

    const updates = [
      { key: 'lastSyncAt', value: syncedAt },
      { key: 'publicCatalogAt', value: data.generatedAt || syncedAt },
      { key: 'publicTopProducts', value: JSON.stringify(data.topProducts ?? []) },
      { key: 'serverEpoch', value: data.epoch },
    ];
    if (previousEpoch && previousEpoch !== data.epoch) {
      // El servidor fue reemplazado: la próxima sincronización de administrador debe ser completa.
      updates.push({ key: 'forceReset', value: '1' });
    }
    await db.settings.bulkPut(updates);
  });

  return {
    ok: true,
    message: `Catálogo actualizado: ${data.products.length} ${data.products.length === 1 ? 'producto disponible' : 'productos disponibles'} para consulta.`,
    syncedAt,
    applied: {
      products: data.products.length,
      movements: 0,
      activities: 0,
    },
  };
}

/** Búsqueda auxiliar para alertas/limpieza: normaliza el texto de un producto. */
export function searchKey(value: string): string {
  return normalizeText(value);
}

function formatQtyText(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(roundQty(num)).replace('.', ',');
}
