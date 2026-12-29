// @ts-ignore - módulo JavaScript compartido con el servidor
import * as shared from '../../../shared/seed.mjs';
import type { TopProductSummary } from '../types';

export const APP_NAME = 'Inventra';
export const APP_VERSION = '1.0.0';

export const DEFAULT_ADMIN = shared.DEFAULT_ADMIN as { email: string; password: string; name: string };
export const CATEGORIES = shared.CATEGORIES as string[];
export const PURPOSES = shared.PURPOSES as string[];
export const UNITS = shared.UNITS as string[];
export const DISCRETE_UNITS = shared.DISCRETE_UNITS as string[];
export const UNIT_LABELS = shared.UNIT_LABELS as Record<string, string>;
export const CONTENT_UNITS = shared.CONTENT_UNITS as string[];
export const CONTENT_UNIT_LABELS = shared.CONTENT_UNIT_LABELS as Record<string, string>;
export const MOVEMENT_REASONS = shared.MOVEMENT_REASONS as Record<'entrada' | 'salida' | 'baja', string[]>;
export const CURRENCIES = shared.CURRENCIES as Array<{ code: string; label: string; locale: string }>;

export const roundQty = shared.roundQty as (value: number) => number;
export const isDiscreteUnit = shared.isDiscreteUnit as (unit: string) => boolean;
export const isAvailableForSale = shared.isAvailableForSale as (product: {
  active: boolean;
  purpose: string;
  stock: number;
}) => boolean;
export const isLowStock = shared.isLowStock as (product: {
  active: boolean;
  stock: number;
  minStock: number;
}) => boolean;

export function buildSeedData(now?: Date): {
  generatedAt: string;
  products: import('../types').Product[];
  movements: import('../types').Movement[];
  activities: import('../types').Activity[];
} {
  return shared.buildSeedData(now);
}

export function computeTopProducts(
  products: Array<{
    id: string;
    code: string;
    name: string;
    category: string;
    purpose: string;
    unit: string;
    contentQuantity?: number;
    contentUnit?: string;
    price: number;
    stock: number;
    minStock: number;
    active?: boolean;
  }>,
  movements: Array<{
    productId: string;
    type: string;
    quantity: number;
    delta?: number;
    cancelledAt?: string | null;
  }>,
  limit = 5,
): TopProductSummary[] {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const groups = new Map<
    string,
    { totalMoved: number; totalEntrada: number; totalSalida: number; totalBaja: number; movementCount: number }
  >();

  for (const movement of movements) {
    if (movement.cancelledAt) continue;
    const product = productMap.get(movement.productId);
    if (!product || product.active === false) continue;
    const qty = Number(movement.quantity) || 0;
    let group = groups.get(movement.productId);
    if (!group) {
      group = { totalMoved: 0, totalEntrada: 0, totalSalida: 0, totalBaja: 0, movementCount: 0 };
      groups.set(movement.productId, group);
    }
    group.totalMoved = roundQty(group.totalMoved + qty);
    group.movementCount += 1;
    if (movement.type === 'entrada') group.totalEntrada = roundQty(group.totalEntrada + qty);
    else if (movement.type === 'salida') group.totalSalida = roundQty(group.totalSalida + qty);
    else if (movement.type === 'baja') group.totalBaja = roundQty(group.totalBaja + qty);
  }

  const result: TopProductSummary[] = [];
  for (const [productId, group] of groups.entries()) {
    const p = productMap.get(productId);
    if (!p) continue;
    result.push({
      productId,
      code: p.code,
      name: p.name,
      category: p.category,
      purpose: p.purpose,
      unit: p.unit,
      contentQuantity: p.contentQuantity ?? 0,
      contentUnit: p.contentUnit ?? '',
      price: p.price,
      stock: p.stock,
      minStock: p.minStock,
      ...group,
    });
  }

  result.sort(
    (a, b) =>
      b.totalMoved - a.totalMoved ||
      b.movementCount - a.movementCount ||
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
  );
  return result.slice(0, limit);
}
