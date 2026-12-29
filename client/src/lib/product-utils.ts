import type {
  InventoryFilters,
  InventorySort,
  Product,
  ProductInput,
} from '../types';
import {
  CONTENT_UNITS,
  PURPOSES,
  UNITS,
  isAvailableForSale,
  isDiscreteUnit,
  isLowStock,
  roundQty,
} from './catalog';
import { formatContent, normalizeCode, normalizeText } from './format';

export type ProductTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export interface ProductStatus {
  key: 'archived' | 'out' | 'low' | 'on_sale' | 'in_stock';
  label: string;
  tone: ProductTone;
}

export function getProductStatus(product: Product): ProductStatus {
  if (!product.active) return { key: 'archived', label: 'Archivado', tone: 'neutral' };
  if (Number(product.stock) <= 0) return { key: 'out', label: 'Agotado', tone: 'danger' };
  if (isLowStock(product)) return { key: 'low', label: 'Stock bajo', tone: 'warning' };
  if (product.purpose === 'Venta') return { key: 'on_sale', label: 'Disponible venta', tone: 'success' };
  return { key: 'in_stock', label: 'En stock', tone: 'info' };
}

export function createDefaultFilters(overrides: Partial<InventoryFilters> = {}): InventoryFilters {
  return {
    search: '',
    category: 'all',
    purpose: 'all',
    unit: 'all',
    contentUnit: 'all',
    priceMin: '',
    priceMax: '',
    availability: 'all',
    status: 'active',
    sort: 'name-asc',
    ...overrides,
  };
}

function matchesSearch(product: Product, search: string): boolean {
  const needle = normalizeText(search);
  if (!needle) return true;
  const haystack = `${product.name} ${product.code} ${formatContent(product)}`;
  return normalizeText(haystack).includes(needle);
}

function matchesContentUnit(product: Product, contentUnit: string): boolean {
  if (!contentUnit || contentUnit === 'all') return true;
  const hasContent = Number(product.contentQuantity || 0) > 0 && Boolean(product.contentUnit);
  if (contentUnit === 'none') return !hasContent;
  return hasContent && product.contentUnit === contentUnit;
}

function matchesAvailability(product: Product, availability: InventoryFilters['availability']): boolean {
  switch (availability) {
    case 'on_sale':
      return isAvailableForSale(product);
    case 'in_stock':
      return product.active && product.stock > 0;
    case 'critical':
      return product.active && (product.stock <= 0 || isLowStock(product));
    case 'low':
      return isLowStock(product);
    case 'out':
      return product.active && product.stock <= 0;
    default:
      return true;
  }
}

function matchesStatus(product: Product, status: InventoryFilters['status']): boolean {
  if (status === 'active') return product.active;
  if (status === 'archived') return !product.active;
  return true;
}

function sortProducts(a: Product, b: Product, sort: InventorySort): number {
  switch (sort) {
    case 'name-desc':
      return b.name.localeCompare(a.name, 'es', { sensitivity: 'base' });
    case 'price-asc':
      return a.price - b.price || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    case 'price-desc':
      return b.price - a.price || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    case 'stock-desc':
      return b.stock - a.stock || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    case 'stock-asc':
      return a.stock - b.stock || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    case 'recent':
      return b.updatedAt.localeCompare(a.updatedAt) || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    case 'name-asc':
    default:
      return a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  }
}

export function filterAndSortProducts(products: Product[], filters: InventoryFilters): Product[] {
  const min = filters.priceMin.trim() === '' ? null : Number(filters.priceMin);
  const max = filters.priceMax.trim() === '' ? null : Number(filters.priceMax);
  const safeMin = min !== null && Number.isFinite(min) ? min : null;
  const safeMax = max !== null && Number.isFinite(max) ? max : null;

  return products
    .filter((product) => {
      if (!matchesStatus(product, filters.status)) return false;
      if (filters.category !== 'all' && product.category !== filters.category) return false;
      if (filters.purpose !== 'all' && product.purpose !== filters.purpose) return false;
      if (filters.unit !== 'all' && product.unit !== filters.unit) return false;
      if (!matchesContentUnit(product, filters.contentUnit)) return false;
      if (!matchesSearch(product, filters.search)) return false;
      if (!matchesAvailability(product, filters.availability)) return false;
      if (safeMin !== null && product.price < safeMin) return false;
      if (safeMax !== null && product.price > safeMax) return false;
      return true;
    })
    .sort((a, b) => sortProducts(a, b, filters.sort));
}

export function countActiveFilters(filters: InventoryFilters): number {
  let count = 0;
  if (filters.search.trim()) count += 1;
  if (filters.category !== 'all') count += 1;
  if (filters.purpose !== 'all') count += 1;
  if (filters.unit !== 'all') count += 1;
  if (filters.contentUnit !== 'all') count += 1;
  if (filters.priceMin.trim() !== '') count += 1;
  if (filters.priceMax.trim() !== '') count += 1;
  if (filters.availability !== 'all') count += 1;
  if (filters.status !== 'active') count += 1;
  return count;
}

export interface InventoryStats {
  activeCount: number;
  archivedCount: number;
  totalCount: number;
  inventoryValue: number;
  totalUnits: number;
  onSaleCount: number;
  onSaleValue: number;
  onSaleUnits: number;
  lowStockCount: number;
  outOfStockCount: number;
  criticalCount: number;
}

export function computeInventoryStats(products: Product[]): InventoryStats {
  const active = products.filter((p) => p.active);
  const onSale = active.filter((p) => isAvailableForSale(p));
  const lowStock = active.filter((p) => isLowStock(p));
  const outOfStock = active.filter((p) => p.stock <= 0);

  let inventoryValue = 0;
  let totalUnits = 0;
  for (const p of active) {
    inventoryValue += p.stock * p.price;
    totalUnits += p.stock;
  }
  let onSaleValue = 0;
  let onSaleUnits = 0;
  for (const p of onSale) {
    onSaleValue += p.stock * p.price;
    onSaleUnits += p.stock;
  }

  return {
    activeCount: active.length,
    archivedCount: products.length - active.length,
    totalCount: products.length,
    inventoryValue: roundQty(inventoryValue),
    totalUnits: roundQty(totalUnits),
    onSaleCount: onSale.length,
    onSaleValue: roundQty(onSaleValue),
    onSaleUnits: roundQty(onSaleUnits),
    lowStockCount: lowStock.length,
    outOfStockCount: outOfStock.length,
    criticalCount: lowStock.length + outOfStock.length,
  };
}

export function getCriticalProducts(products: Product[]): Product[] {
  return products
    .filter((p) => p.active && (p.stock <= 0 || isLowStock(p)))
    .sort((a, b) => {
      const aOut = a.stock <= 0 ? 0 : 1;
      const bOut = b.stock <= 0 ? 0 : 1;
      if (aOut !== bOut) return aOut - bOut;
      const ratioA = a.minStock > 0 ? a.stock / a.minStock : 0;
      const ratioB = b.minStock > 0 ? b.stock / b.minStock : 0;
      return ratioA - ratioB || a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
    });
}

export function getAllCategories(products: Product[], defaults: string[]): string[] {
  const set = new Set<string>([...defaults, ...products.map((p) => p.category).filter(Boolean)]);
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
}

const CATEGORY_PREFIXES: Record<string, string> = {
  'Alimentos y bebidas': 'ALM',
  'Aseo y limpieza': 'LIM',
  'Papelería y oficina': 'PAP',
  Tecnología: 'TEC',
  Herramientas: 'HER',
  'Seguridad industrial': 'SEG',
  'Cuidado personal': 'CUI',
  'Empaques y embalajes': 'EMP',
};

export function suggestNextCode(category: string, products: Product[]): string {
  const normalizedCategory = category.trim();
  let prefix = CATEGORY_PREFIXES[normalizedCategory];
  if (!prefix) {
    const letters = normalizeText(normalizedCategory)
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 3);
    prefix = letters.length === 3 ? letters : 'PRD';
  }
  let max = 0;
  const pattern = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  for (const product of products) {
    const match = pattern.exec(product.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

export function validateProductInput(
  input: ProductInput,
  existingProducts: Product[],
  editingId?: string,
): string | null {
  const code = normalizeCode(input.code || '');
  if (!code) return 'El código del producto es obligatorio.';
  if (code.length > 40) return 'El código no puede superar los 40 caracteres.';
  if (existingProducts.some((p) => p.id !== editingId && p.code.toUpperCase() === code)) {
    return `Ya existe un producto con el código ${code}.`;
  }
  if (!input.name.trim()) return 'El nombre del producto es obligatorio.';
  if (input.name.trim().length > 160) return 'El nombre no puede superar los 160 caracteres.';
  if (!input.category.trim()) return 'Selecciona o escribe una categoría.';
  if (!PURPOSES.includes(input.purpose)) return 'Selecciona una finalidad válida.';
  if (!UNITS.includes(input.unit)) return 'Selecciona una unidad de medida válida.';
  if (!Number.isFinite(input.price) || input.price < 0) return 'El precio debe ser un número mayor o igual a cero.';
  if (!Number.isFinite(input.minStock) || input.minStock < 0) return 'El stock mínimo debe ser un número mayor o igual a cero.';
  const discrete = isDiscreteUnit(input.unit);
  if (!Number.isInteger(input.minStock) && discrete) {
    return 'El stock mínimo debe ser un número entero para esta unidad de medida.';
  }
  if (input.initialStock !== undefined) {
    if (!Number.isFinite(input.initialStock) || input.initialStock < 0) {
      return 'El stock inicial debe ser un número mayor o igual a cero.';
    }
    if (discrete && !Number.isInteger(input.initialStock)) {
      return `El stock inicial debe ser un número entero porque la unidad es ${input.unit}.`;
    }
  }
  const contentQuantity = Number(input.contentQuantity || 0);
  const contentUnit = (input.contentUnit || '').trim();
  if (contentQuantity !== 0) {
    if (!Number.isFinite(contentQuantity) || contentQuantity <= 0) {
      return 'La cantidad de contenido debe ser un número mayor que cero.';
    }
    if (contentQuantity > 1e9) return 'La cantidad de contenido es demasiado grande.';
    if (roundQty(contentQuantity) <= 0) return 'La cantidad de contenido es demasiado pequeña.';
    if (!CONTENT_UNITS.includes(contentUnit)) {
      return 'Selecciona una unidad de contenido válida (ml, L, g, kg, cm, m u oz).';
    }
  } else if (contentUnit) {
    return 'Indica la cantidad de contenido o quita la unidad de contenido.';
  }
  if ((input.description || '').length > 600) return 'La descripción no puede superar los 600 caracteres.';
  return null;
}
