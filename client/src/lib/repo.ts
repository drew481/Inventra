import type {
  Activity,
  ActivityAction,
  Movement,
  MovementInput,
  MovementType,
  Product,
  ProductInput,
} from '../types';
import { isDiscreteUnit, roundQty } from './catalog';
import { randomId } from './crypto';
import { db, getCurrencyCode, getDeviceId, setSetting } from './db';
import { formatContent, formatMoney, formatQty, normalizeCode } from './format';
import { validateProductInput } from './product-utils';

export class AppError extends Error {
  code: string;

  constructor(message: string, code = 'APP_ERROR') {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

export interface Actor {
  email: string;
  name: string;
  role?: 'admin' | 'worker';
}

function assertCanManageProducts(actor: Actor): void {
  if (actor.role && actor.role !== 'admin') {
    throw new AppError('Solo un administrador puede crear, editar o archivar productos.', 'FORBIDDEN');
  }
}

function notifyMutation(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('inventra:mutated'));
  }
}

function bumpTimestamp(previous?: string): string {
  const now = Date.now();
  const prev = previous ? Date.parse(previous) : 0;
  return new Date(Number.isFinite(prev) && prev >= now ? prev + 1 : now).toISOString();
}

const MOVEMENT_VERB: Record<MovementType, string> = {
  entrada: 'Entrada',
  salida: 'Salida',
  baja: 'Baja',
};

function movementDetail(type: MovementType, qty: number, unit: string, reason: string, note: string): string {
  return `${MOVEMENT_VERB[type]} de ${formatQty(qty)} ${unit} · ${reason}${note.trim() ? ` · ${note.trim()}` : ''}`;
}

export async function createProduct(input: ProductInput, actor: Actor): Promise<Product> {
  assertCanManageProducts(actor);
  const products = await db.products.toArray();
  const code = normalizeCode(input.code);
  const contentQuantity = roundQty(Number(input.contentQuantity || 0));
  const contentUnit = contentQuantity > 0 ? (input.contentUnit || '').trim() : '';
  const normalized: ProductInput = {
    ...input,
    code,
    name: input.name.trim(),
    category: input.category.trim(),
    description: (input.description || '').trim(),
    contentQuantity,
    contentUnit,
    initialStock: roundQty(input.initialStock ?? 0),
    minStock: input.minStock,
    price: input.price,
  };
  const validationError = validateProductInput(normalized, products);
  if (validationError) throw new AppError(validationError, 'VALIDATION_ERROR');

  const now = new Date().toISOString();
  const deviceId = await getDeviceId();
  const id = `prod-${randomId()}`;
  const initialStock = normalized.initialStock ?? 0;

  const product: Product = {
    id,
    code,
    name: normalized.name,
    description: normalized.description,
    category: normalized.category,
    purpose: normalized.purpose,
    unit: normalized.unit,
    contentQuantity,
    contentUnit,
    price: normalized.price,
    stock: initialStock,
    minStock: normalized.minStock,
    active: true,
    createdAt: now,
    updatedAt: now,
    createdBy: actor.email,
    updatedBy: actor.email,
    pending: true,
    isDemo: false,
  };

  const activities: Activity[] = [
    {
      id: `act-created-${id}`,
      timestamp: now,
      actorEmail: actor.email,
      actorName: actor.name,
      action: 'producto_creado',
      productId: id,
      productName: product.name,
      detail: `${
        initialStock > 0
          ? `Producto creado con stock inicial de ${formatQty(initialStock)} ${product.unit}`
          : 'Producto creado sin stock inicial'
      }${formatContent(product) ? ` · Contenido: ${formatContent(product)}` : ''}`,
      pending: true,
      isDemo: false,
    },
  ];
  const movements: Movement[] = [];

  if (initialStock > 0) {
    const movement: Movement = {
      id: `mov-${randomId()}`,
      productId: id,
      productCode: product.code,
      productName: product.name,
      type: 'entrada',
      quantity: initialStock,
      delta: initialStock,
      reason: 'Stock inicial',
      note: '',
      createdAt: now,
      createdBy: actor.email,
      createdByName: actor.name,
      deviceId,
      cancelledAt: null,
      cancelledBy: '',
      cancelledByName: '',
      cancelReason: '',
      pending: true,
      isDemo: false,
    };
    movements.push(movement);
    activities.push({
      id: `mov-${movement.id}`,
      timestamp: now,
      actorEmail: actor.email,
      actorName: actor.name,
      action: 'entrada',
      productId: id,
      productName: product.name,
      detail: movementDetail('entrada', initialStock, product.unit, 'Stock inicial', ''),
      pending: true,
      isDemo: false,
    });
  }

  await db.transaction('rw', [db.products, db.movements, db.activities], async () => {
    const duplicate = await db.products.where('code').equals(code).first();
    if (duplicate) throw new AppError(`Ya existe un producto con el código ${code}.`, 'DUPLICATE_CODE');
    await db.products.add(product);
    if (movements.length) await db.movements.bulkAdd(movements);
    await db.activities.bulkAdd(activities);
  });

  notifyMutation();
  return product;
}

export async function updateProduct(
  productId: string,
  input: ProductInput,
  actor: Actor,
): Promise<{ product: Product; changes: string[] }> {
  assertCanManageProducts(actor);
  const existing = await db.products.get(productId);
  if (!existing) throw new AppError('El producto ya no existe en este dispositivo.', 'NOT_FOUND');

  const products = await db.products.toArray();
  const code = normalizeCode(input.code);
  const contentQuantity = roundQty(Number(input.contentQuantity || 0));
  const contentUnit = contentQuantity > 0 ? (input.contentUnit || '').trim() : '';
  const normalized: ProductInput = {
    ...input,
    code,
    name: input.name.trim(),
    category: input.category.trim(),
    description: (input.description || '').trim(),
    contentQuantity,
    contentUnit,
  };
  const validationError = validateProductInput(normalized, products, productId);
  if (validationError) throw new AppError(validationError, 'VALIDATION_ERROR');

  const currency = await getCurrencyCode();
  const changes: string[] = [];
  if (existing.code !== normalized.code) changes.push(`Código: ${existing.code} → ${normalized.code}`);
  if (existing.name !== normalized.name) changes.push(`Nombre: "${existing.name}" → "${normalized.name}"`);
  if (existing.category !== normalized.category) changes.push(`Categoría: ${existing.category} → ${normalized.category}`);
  if (existing.purpose !== normalized.purpose) changes.push(`Finalidad: ${existing.purpose} → ${normalized.purpose}`);
  if (existing.unit !== normalized.unit) changes.push(`Unidad: ${existing.unit} → ${normalized.unit}`);
  const previousContent = formatContent(existing) || 'Sin contenido';
  const nextContent = formatContent({ contentQuantity, contentUnit }) || 'Sin contenido';
  if (previousContent !== nextContent) changes.push(`Contenido: ${previousContent} → ${nextContent}`);
  if (Math.abs(existing.price - normalized.price) > 1e-9) {
    changes.push(`Precio: ${formatMoney(existing.price, currency)} → ${formatMoney(normalized.price, currency)}`);
  }
  if (Math.abs(existing.minStock - normalized.minStock) > 1e-9) {
    changes.push(`Stock mínimo: ${formatQty(existing.minStock)} → ${formatQty(normalized.minStock)}`);
  }
  if ((existing.description || '') !== normalized.description) changes.push('Descripción actualizada');

  if (changes.length === 0) {
    return { product: existing, changes: [] };
  }

  const timestamp = bumpTimestamp(existing.updatedAt);
  const updated: Product = {
    ...existing,
    code: normalized.code,
    name: normalized.name,
    description: normalized.description,
    category: normalized.category,
    purpose: normalized.purpose,
    unit: normalized.unit,
    contentQuantity,
    contentUnit,
    price: normalized.price,
    minStock: normalized.minStock,
    updatedAt: timestamp,
    updatedBy: actor.email,
    pending: true,
    isDemo: false,
  };
  const activity: Activity = {
    id: `act-edit-${randomId()}`,
    timestamp,
    actorEmail: actor.email,
    actorName: actor.name,
    action: 'producto_editado',
    productId,
    productName: updated.name,
    detail: `Cambios: ${changes.join('; ')}`,
    pending: true,
    isDemo: false,
  };

  await db.transaction('rw', [db.products, db.activities], async () => {
    const duplicate = await db.products.where('code').equals(updated.code).first();
    if (duplicate && duplicate.id !== productId) {
      throw new AppError(`Ya existe un producto con el código ${updated.code}.`, 'DUPLICATE_CODE');
    }
    await db.products.put(updated);
    await db.activities.add(activity);
  });

  notifyMutation();
  return { product: updated, changes };
}

export async function setProductActive(productId: string, active: boolean, actor: Actor): Promise<Product> {
  assertCanManageProducts(actor);
  const existing = await db.products.get(productId);
  if (!existing) throw new AppError('El producto ya no existe en este dispositivo.', 'NOT_FOUND');
  if (existing.active === active) return existing;
  if (!active && existing.stock > 0) {
    throw new AppError(
      `Para archivar "${existing.name}" primero debes dejar su stock en cero registrando una baja o salida. Stock actual: ${formatQty(existing.stock)} ${existing.unit}.`,
      'STOCK_NOT_ZERO',
    );
  }

  const timestamp = bumpTimestamp(existing.updatedAt);
  const updated: Product = {
    ...existing,
    active,
    updatedAt: timestamp,
    updatedBy: actor.email,
    pending: true,
    isDemo: false,
  };
  const action: ActivityAction = active ? 'producto_reactivado' : 'producto_archivado';
  const activity: Activity = {
    id: `act-${active ? 'reactivate' : 'archive'}-${randomId()}`,
    timestamp,
    actorEmail: actor.email,
    actorName: actor.name,
    action,
    productId,
    productName: existing.name,
    detail: active
      ? 'Producto reactivado y disponible nuevamente en el catálogo'
      : 'Producto dado de baja del catálogo (archivado). Su historial se conserva.',
    pending: true,
    isDemo: false,
  };

  await db.transaction('rw', [db.products, db.activities], async () => {
    await db.products.put(updated);
    await db.activities.add(activity);
  });

  notifyMutation();
  return updated;
}

export async function registerMovement(input: MovementInput, actor: Actor): Promise<{ movement: Movement; product: Product }> {
  const quantity = roundQty(input.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new AppError('La cantidad debe ser mayor que cero.', 'VALIDATION_ERROR');
  }
  if (!['entrada', 'salida', 'baja'].includes(input.type)) {
    throw new AppError('Selecciona un tipo de movimiento válido.', 'VALIDATION_ERROR');
  }
  const reason = input.reason.trim();
  if (!reason) throw new AppError('Selecciona o escribe un motivo para el movimiento.', 'VALIDATION_ERROR');
  const note = input.note.trim().slice(0, 500);
  const deviceId = await getDeviceId();
  const existing = await db.products.get(input.productId);
  if (!existing) throw new AppError('El producto seleccionado ya no existe.', 'NOT_FOUND');
  if (!existing.active) throw new AppError('El producto está archivado. Reactívalo antes de registrar movimientos.', 'PRODUCT_ARCHIVED');
  if (isDiscreteUnit(existing.unit) && !Number.isInteger(quantity)) {
    throw new AppError(`La unidad "${existing.unit}" requiere una cantidad entera.`, 'INVALID_QUANTITY');
  }
  if (input.type !== 'entrada' && quantity > existing.stock + 1e-9) {
    throw new AppError(
      `Stock insuficiente. Solo hay ${formatQty(existing.stock)} ${existing.unit} disponibles de "${existing.name}".`,
      'INSUFFICIENT_STOCK',
    );
  }

  const now = new Date().toISOString();
  const timestamp = bumpTimestamp(existing.updatedAt);
  const delta = roundQty(input.type === 'entrada' ? quantity : -quantity);
  const newStock = Math.max(0, roundQty(existing.stock + delta));
  const markPendingProduct = existing.isDemo === true || existing.pending;

  const updatedProduct: Product = {
    ...existing,
    stock: newStock,
    updatedAt: timestamp,
    updatedBy: actor.email,
    pending: markPendingProduct ? true : existing.pending,
    isDemo: existing.isDemo ? false : existing.isDemo,
  };
  const movement: Movement = {
    id: `mov-${randomId()}`,
    productId: existing.id,
    productCode: existing.code,
    productName: existing.name,
    type: input.type,
    quantity,
    delta,
    reason,
    note,
    createdAt: now,
    createdBy: actor.email,
    createdByName: actor.name,
    deviceId,
    cancelledAt: null,
    cancelledBy: '',
    cancelledByName: '',
    cancelReason: '',
    pending: true,
    isDemo: false,
  };
  const activity: Activity = {
    id: `mov-${movement.id}`,
    timestamp: now,
    actorEmail: actor.email,
    actorName: actor.name,
    action: input.type,
    productId: existing.id,
    productName: existing.name,
    detail: movementDetail(input.type, quantity, existing.unit, reason, note),
    pending: true,
    isDemo: false,
  };

  await db.transaction('rw', [db.products, db.movements, db.activities], async () => {
    const current = await db.products.get(existing.id);
    if (!current) throw new AppError('El producto seleccionado ya no existe.', 'NOT_FOUND');
    if (!current.active) throw new AppError('El producto está archivado. Reactívalo antes de registrar movimientos.', 'PRODUCT_ARCHIVED');
    if (input.type !== 'entrada' && quantity > current.stock + 1e-9) {
      throw new AppError(
        `Stock insuficiente. Solo hay ${formatQty(current.stock)} ${current.unit} disponibles de "${current.name}".`,
        'INSUFFICIENT_STOCK',
      );
    }
    await db.products.put(updatedProduct);
    await db.movements.add(movement);
    await db.activities.add(activity);
  });

  notifyMutation();
  return { movement, product: updatedProduct };
}

/**
 * Anula un movimiento registrado (entrada, salida o baja) revirtiendo su efecto en el stock.
 * El movimiento no se borra: queda marcado como anulado con autor, fecha y motivo para auditoría.
 */
export async function cancelMovement(
  movementId: string,
  reasonInput: string,
  actor: Actor,
): Promise<{ movement: Movement; product: Product }> {
  const reason = (reasonInput || '').trim().slice(0, 500);
  if (!reason) {
    throw new AppError('Indica el motivo de la anulación.', 'VALIDATION_ERROR');
  }
  const movement = await db.movements.get(movementId);
  if (!movement) throw new AppError('El movimiento ya no existe en este dispositivo.', 'NOT_FOUND');
  if (movement.cancelledAt) throw new AppError('Este movimiento ya fue anulado.', 'ALREADY_CANCELLED');

  const product = await db.products.get(movement.productId);
  if (!product) throw new AppError('El producto del movimiento ya no existe en este dispositivo.', 'NOT_FOUND');
  if (!product.active) {
    throw new AppError(
      'El producto está archivado. Reactívalo antes de anular sus movimientos.',
      'PRODUCT_ARCHIVED',
    );
  }

  const newStock = roundQty(product.stock - movement.delta);
  if (newStock < -1e-9) {
    throw new AppError(
      `No se puede anular esta ${MOVEMENT_VERB[movement.type].toLowerCase()}: el stock actual de "${product.name}" es ${formatQty(product.stock)} ${product.unit} y se necesitan ${formatQty(movement.quantity)} ${product.unit} para revertirla.`,
      'INSUFFICIENT_STOCK_TO_CANCEL',
    );
  }

  const now = new Date().toISOString();
  const timestamp = bumpTimestamp(product.updatedAt);
  const updatedProduct: Product = {
    ...product,
    stock: Math.max(0, newStock),
    updatedAt: timestamp,
    updatedBy: actor.email,
    pending: product.isDemo === true || product.pending ? true : product.pending,
    isDemo: product.isDemo ? false : product.isDemo,
  };
  const updatedMovement: Movement = {
    ...movement,
    cancelledAt: now,
    cancelledBy: actor.email,
    cancelledByName: actor.name,
    cancelReason: reason,
    pending: true,
    isDemo: false,
  };
  const verb = MOVEMENT_VERB[movement.type];
  const activity: Activity = {
    id: `cancel-${movement.id}`,
    timestamp: now,
    actorEmail: actor.email,
    actorName: actor.name,
    action: 'movimiento_cancelado',
    productId: product.id,
    productName: product.name,
    detail: `${verb} anulada: ${formatQty(movement.quantity)} ${product.unit} · Motivo: ${reason}${
      movement.reason ? ` · Motivo original: ${movement.reason}` : ''
    }`,
    pending: true,
    isDemo: false,
  };

  await db.transaction('rw', [db.products, db.movements, db.activities], async () => {
    const currentMovement = await db.movements.get(movementId);
    if (!currentMovement) throw new AppError('El movimiento ya no existe en este dispositivo.', 'NOT_FOUND');
    if (currentMovement.cancelledAt) throw new AppError('Este movimiento ya fue anulado.', 'ALREADY_CANCELLED');
    const currentProduct = await db.products.get(movement.productId);
    if (!currentProduct) throw new AppError('El producto del movimiento ya no existe en este dispositivo.', 'NOT_FOUND');
    if (!currentProduct.active) {
      throw new AppError('El producto está archivado. Reactívalo antes de anular sus movimientos.', 'PRODUCT_ARCHIVED');
    }
    const reverted = roundQty(currentProduct.stock - currentMovement.delta);
    if (reverted < -1e-9) {
      throw new AppError(
        `No se puede anular: el stock actual de "${currentProduct.name}" no alcanza para revertir el movimiento.`,
        'INSUFFICIENT_STOCK_TO_CANCEL',
      );
    }
    await db.products.put({ ...updatedProduct, stock: Math.max(0, reverted) });
    await db.movements.put({ ...updatedMovement, delta: currentMovement.delta });
    await db.activities.put(activity);
  });

  notifyMutation();
  return { movement: updatedMovement, product: updatedProduct };
}

export async function clearSyncAlerts(): Promise<void> {
  await db.alerts.clear();
}

export async function acknowledgeServerUrlChange(): Promise<void> {
  await setSetting('forceReset', '1');
}
