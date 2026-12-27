export type MovementType = 'entrada' | 'salida' | 'baja';

export type ActivityAction =
  | MovementType
  | 'producto_creado'
  | 'producto_editado'
  | 'producto_archivado'
  | 'producto_reactivado'
  | 'sesion_iniciada'
  | 'password_cambiado';

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  unit: string;
  price: number;
  stock: number;
  minStock: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  pending: boolean;
  isDemo?: boolean;
}

export interface Movement {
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
  pending: boolean;
  isDemo?: boolean;
}

export interface Activity {
  id: string;
  timestamp: string;
  actorEmail: string;
  actorName: string;
  action: ActivityAction;
  productId: string;
  productName: string;
  detail: string;
  pending: boolean;
  isDemo?: boolean;
}

export interface Credential {
  email: string;
  name: string;
  passwordHash: string;
  salt: string;
  iterations: number;
  updatedAt: string;
}

export interface SettingRow {
  key: string;
  value: string;
}

export interface AlertRow {
  id?: number;
  createdAt: string;
  message: string;
  code?: string;
}

export interface AdminUser {
  email: string;
  name: string;
  role: 'admin';
  token?: string;
}

export type Session =
  | { role: 'admin'; email: string; name: string; token?: string; authMode: 'online' | 'offline' }
  | { role: 'guest' }
  | null;

export interface TopProductSummary {
  productId: string;
  code: string;
  name: string;
  category: string;
  purpose: string;
  unit: string;
  price: number;
  stock: number;
  minStock: number;
  totalMoved: number;
  totalEntrada: number;
  totalSalida: number;
  totalBaja: number;
  movementCount: number;
}

export interface ProductInput {
  code: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  unit: string;
  price: number;
  minStock: number;
  initialStock?: number;
}

export interface MovementInput {
  productId: string;
  type: MovementType;
  quantity: number;
  reason: string;
  note: string;
}

export type InventoryAvailability = 'all' | 'on_sale' | 'in_stock' | 'critical' | 'low' | 'out';
export type InventoryStatus = 'active' | 'archived' | 'all';
export type InventorySort =
  | 'name-asc'
  | 'name-desc'
  | 'price-asc'
  | 'price-desc'
  | 'stock-desc'
  | 'stock-asc'
  | 'recent';

export interface InventoryFilters {
  search: string;
  category: string;
  purpose: string;
  unit: string;
  priceMin: string;
  priceMax: string;
  availability: InventoryAvailability;
  status: InventoryStatus;
  sort: InventorySort;
}

export interface ProductPreset {
  availability?: InventoryAvailability;
  newProduct?: boolean;
  productId?: string;
}

export type PageKey = 'panel' | 'inventario' | 'movimientos' | 'historial' | 'ajustes';

export interface SyncResult {
  ok: boolean;
  message: string;
  syncedAt: string;
  applied?: {
    products: number;
    movements: number;
    activities: number;
  };
  pushed?: {
    products: number;
    movements: number;
    acceptedMovements: number;
    rejectedMovements: number;
    activities: number;
  };
  alerts?: string[];
  skipped?: boolean;
}

export interface SyncAlert {
  id: string;
  createdAt: string;
  message: string;
  code?: string;
}
