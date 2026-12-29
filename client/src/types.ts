export type MovementType = 'entrada' | 'salida' | 'baja';

export type ActivityAction =
  | MovementType
  | 'movimiento_cancelado'
  | 'producto_creado'
  | 'producto_editado'
  | 'producto_archivado'
  | 'producto_reactivado'
  | 'sesion_iniciada'
  | 'password_cambiado'
  | 'usuario_creado'
  | 'usuario_eliminado';

export type StaffRole = 'admin' | 'worker';

export interface Product {
  id: string;
  code: string;
  name: string;
  description: string;
  category: string;
  purpose: string;
  unit: string;
  /** Cantidad de contenido por unidad de producto (ej. 500 ml). 0 = sin contenido. */
  contentQuantity: number;
  /** Unidad del contenido: ml, L, g, kg, cm, m, oz. Vacío si no aplica. */
  contentUnit: string;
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
  cancelledAt: string | null;
  cancelledBy: string;
  cancelledByName: string;
  cancelReason: string;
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
  role: StaffRole;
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
  role: StaffRole;
  token?: string;
}

export interface StaffSession {
  role: StaffRole;
  email: string;
  name: string;
  token?: string;
  authMode: 'online' | 'offline';
}

export type Session = StaffSession | { role: 'guest' } | null;

export interface UserAccount {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  createdAt?: string;
  updatedAt?: string;
}

export interface TopProductSummary {
  productId: string;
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
  contentQuantity?: number;
  contentUnit?: string;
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
  contentUnit: string;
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
    rejectedCancellations?: number;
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
