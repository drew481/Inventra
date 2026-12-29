import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpFromLine,
  CheckCircle2,
  CircleDollarSign,
  Package,
  PackagePlus,
  PackageX,
  Plus,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import type { Activity, Movement, PageKey, Product, ProductPreset, TopProductSummary } from '../types';
import { useApp } from '../context/AppContext';
import { computeTopProducts, isAvailableForSale } from '../lib/catalog';
import { db } from '../lib/db';
import {
  formatContent,
  formatDateTime,
  formatLongDate,
  formatMoney,
  formatQty,
  formatRelative,
  getInitials,
  pluralize,
} from '../lib/format';
import {
  computeInventoryStats,
  getCriticalProducts,
  getProductStatus,
} from '../lib/product-utils';
import { ActivityGlyph, getActivityMeta } from '../components/ActivityMeta';
import { StatusBadge } from '../components/StatusBadge';
import { formatMoney as formatMoneyWithCurrency } from '../lib/format';

interface DashboardProps {
  onNavigate: (page: PageKey, params?: ProductPreset) => void;
}

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export function Dashboard({ onNavigate }: DashboardProps) {
  const { session, isAdmin, isWorker, isStaff, isGuest, currency } = useApp();
  const money = (value: number) => formatMoneyWithCurrency(value, currency);

  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]) ?? [];
  const movements = useLiveQuery(() => db.movements.toArray(), [], [] as Movement[]) ?? [];
  const latestActivities =
    useLiveQuery(() => db.activities.orderBy('timestamp').reverse().limit(20).toArray(), [], [] as Activity[]) ?? [];
  const recentActivities = useMemo(
    () =>
      (isAdmin ? latestActivities : latestActivities.filter((activity) => activity.action !== 'sesion_iniciada')).slice(
        0,
        5,
      ),
    [isAdmin, latestActivities],
  );
  const publicTopRow = useLiveQuery(() => db.settings.get('publicTopProducts'), [], undefined);
  const publicCatalogAtRow = useLiveQuery(() => db.settings.get('publicCatalogAt'), [], undefined);

  const publicTop = useMemo<TopProductSummary[]>(() => {
    if (!publicTopRow?.value) return [];
    try {
      const parsed = JSON.parse(publicTopRow.value);
      return Array.isArray(parsed) ? (parsed as TopProductSummary[]) : [];
    } catch {
      return [];
    }
  }, [publicTopRow?.value]);

  const hasPublicSummary = isGuest && Boolean(publicCatalogAtRow?.value);
  const topProducts = useMemo(() => {
    if (hasPublicSummary) return publicTop;
    return computeTopProducts(products, movements, 5);
  }, [hasPublicSummary, publicTop, products, movements]);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const activeMovements = useMemo(() => movements, [movements]);
  const stats = useMemo(() => computeInventoryStats(products), [products]);
  const critical = useMemo(() => getCriticalProducts(products), [products]);
  const onSale = useMemo(
    () =>
      activeProducts
        .filter((p) => isAvailableForSale(p))
        .sort((a, b) => b.stock * b.price - a.stock * a.price || a.name.localeCompare(b.name, 'es')),
    [activeProducts],
  );
  const recentProducts = useMemo(
    () => [...activeProducts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5),
    [activeProducts],
  );

  const top = topProducts[0];
  const runners = topProducts.slice(1, 3);
  const firstName = session && session.role !== 'guest' ? session.name.split(' ')[0] : '';
  const activeCountForMovements = activeMovements.length;

  const kpis = [
    {
      label: 'Productos activos',
      value: formatQty(stats.activeCount),
      foot: `${formatQty(stats.archivedCount)} ${pluralize(stats.archivedCount, 'archivado', 'archivados')} · ${formatQty(stats.outOfStockCount)} ${pluralize(stats.outOfStockCount, 'agotado', 'agotados')}`,
      icon: Package,
      tone: 'teal',
    },
    {
      label: 'Valor del inventario',
      value: money(stats.inventoryValue),
      foot: `${formatQty(stats.totalUnits)} unidades en existencia`,
      icon: CircleDollarSign,
      tone: 'indigo',
    },
    {
      label: 'Disponibles para la venta',
      value: formatQty(stats.onSaleCount),
      foot: `${money(stats.onSaleValue)} en valor potencial`,
      icon: ShoppingCart,
      tone: 'green',
    },
    {
      label: 'Stock por reponer',
      value: formatQty(stats.criticalCount),
      foot: `${formatQty(stats.lowStockCount)} con stock bajo · ${formatQty(stats.outOfStockCount)} agotados`,
      icon: AlertTriangle,
      tone: 'amber',
    },
  ];

  return (
    <div className="page dashboard-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isAdmin ? 'Panel de control' : isWorker ? 'Panel de operación' : 'Modo consulta'}
          </p>
          <h2>{isStaff ? `${greetingForNow()}, ${firstName}` : 'Información del inventario'}</h2>
          <p className="page-subtitle">
            {formatLongDate(new Date())} ·{' '}
            {isStaff
              ? 'Este es el resumen actual de tu inventario.'
              : 'Catálogo, precios y disponibilidad para tu equipo.'}
          </p>
        </div>
        {isStaff && (
          <div className="heading-actions">
            {isAdmin && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onNavigate('inventario', { newProduct: true })}
              >
                <Plus size={17} /> Nuevo producto
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => onNavigate('movimientos')}>
              Registrar movimiento
            </button>
          </div>
        )}
      </div>

      {isAdmin && stats.totalCount === 0 && (
        <div className="onboarding-card">
          <span className="onboarding-icon">
            <PackagePlus size={24} />
          </span>
          <div>
            <strong>Tu inventario está vacío</strong>
            <p>Crea tu primer producto para empezar a registrar entradas, salidas y bajas.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('inventario', { newProduct: true })}>
            <Plus size={17} /> Crear primer producto
          </button>
        </div>
      )}

      <div className="kpi-grid">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div className="kpi-card" key={kpi.label}>
              <div className="kpi-top">
                <span className={`kpi-icon kpi-${kpi.tone}`}>
                  <Icon size={20} />
                </span>
                <span className="kpi-label">{kpi.label}</span>
              </div>
              <strong className="kpi-value">{kpi.value}</strong>
              <span className="kpi-foot">{kpi.foot}</span>
            </div>
          );
        })}
      </div>

      <div className="dashboard-grid-main">
        <section className="top-product-card">
          {top ? (
            <>
              <div className="top-card-head">
                <span className="top-pill">
                  <TrendingUp size={15} /> Producto con mayor movimiento
                </span>
                <span className="top-rank">#1</span>
              </div>

              <div className="top-card-body">
                <div className="top-card-info">
                  <span className="top-code">
                    {top.code} · {top.category}
                  </span>
                  <h3>{top.name}</h3>
                  <div className="top-chips">
                    <span>{top.purpose}</span>
                    <span>
                      Stock actual: {formatQty(top.stock)} {top.unit}
                    </span>
                    {formatContent(top) && <span>Contenido: {formatContent(top)}</span>}
                    <span>{money(top.price)} c/u</span>
                  </div>
                </div>
                <div className="top-metric">
                  <span>Total movilizado</span>
                  <strong>{formatQty(top.totalMoved)}</strong>
                  <em>{top.unit}</em>
                  <small>
                    {formatQty(top.movementCount)} {pluralize(top.movementCount, 'movimiento', 'movimientos')}
                  </small>
                </div>
              </div>

              <div className="top-breakdown">
                <div>
                  <span className="breakdown-icon">
                    <ArrowDownToLine size={16} />
                  </span>
                  <span>Entradas</span>
                  <strong>{formatQty(top.totalEntrada)}</strong>
                </div>
                <div>
                  <span className="breakdown-icon">
                    <ArrowUpFromLine size={16} />
                  </span>
                  <span>Salidas</span>
                  <strong>{formatQty(top.totalSalida)}</strong>
                </div>
                <div>
                  <span className="breakdown-icon">
                    <PackageX size={16} />
                  </span>
                  <span>Bajas</span>
                  <strong>{formatQty(top.totalBaja)}</strong>
                </div>
              </div>

              {runners.length > 0 && (
                <div className="top-runners">
                  <span className="runners-label">También con alta rotación</span>
                  {runners.map((item, index) => (
                    <div className="runner" key={item.productId}>
                      <span className="runner-rank">#{index + 2}</span>
                      <span className="runner-name">{item.name}</span>
                      <span className="runner-value">
                        {formatQty(item.totalMoved)} {item.unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="top-empty">
              <span className="top-empty-icon">
                <TrendingUp size={26} />
              </span>
              <h3>Aún no hay movimientos registrados</h3>
              <p>
                {activeCountForMovements === 0
                  ? 'Cuando registres entradas, salidas o bajas, aquí verás el producto con mayor movimiento.'
                  : 'Registra tu primer movimiento para descubrir qué producto tiene mayor rotación.'}
              </p>
              {isStaff && (
                <button type="button" className="btn btn-light btn-sm" onClick={() => onNavigate('movimientos')}>
                  Registrar movimiento
                </button>
              )}
            </div>
          )}
        </section>

        <section className="card critical-card">
          <header className="card-head">
            <div>
              <h3>Stock crítico</h3>
              <p>Agotados y por debajo del mínimo</p>
            </div>
            {critical.length > 0 && (
              <button
                type="button"
                className="link-btn"
                onClick={() => onNavigate('inventario', { availability: 'critical' })}
              >
                Ver todos <ArrowRight size={15} />
              </button>
            )}
          </header>

          {critical.length === 0 ? (
            <div className="mini-empty">
              <span className="mini-empty-icon tone-success">
                <CheckCircle2 size={22} />
              </span>
              <strong>Todo en orden</strong>
              <p>No hay productos agotados ni con stock bajo.</p>
            </div>
          ) : (
            <div className="critical-list">
              {critical.slice(0, 5).map((product) => {
                const status = getProductStatus(product);
                return (
                  <div className="critical-row" key={product.id}>
                    <div className="critical-info">
                      <strong>{product.name}</strong>
                      <span>
                        {product.code} · {product.purpose}
                      </span>
                    </div>
                    <div className="critical-stock">
                      <span className={`status-badge tone-${status.tone}`}>
                        <span className="status-dot" />
                        {formatQty(product.stock)} {product.unit}
                      </span>
                      <small>Mín. {formatQty(product.minStock)}</small>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <div className="dashboard-grid-secondary">
        <section className="card on-sale-card">
          <header className="card-head">
            <div>
              <h3>Disponibles para la venta</h3>
              <p>
                {stats.onSaleCount} {pluralize(stats.onSaleCount, 'producto con finalidad Venta y stock disponible', 'productos con finalidad Venta y stock disponible')}
              </p>
            </div>
            <button
              type="button"
              className="link-btn"
              onClick={() => onNavigate('inventario', { availability: 'on_sale' })}
            >
              Ver todos <ArrowRight size={15} />
            </button>
          </header>

          {onSale.length === 0 ? (
            <div className="mini-empty">
              <span className="mini-empty-icon tone-neutral">
                <ShoppingCart size={22} />
              </span>
              <strong>Sin productos disponibles para venta</strong>
              <p>Necesitas productos activos con finalidad «Venta» y stock mayor que cero.</p>
            </div>
          ) : (
            <div className="sale-list">
              {onSale.slice(0, 5).map((product) => (
                <div className="sale-row" key={product.id}>
                  <span className="product-avatar">{getInitials(product.name)}</span>
                  <div className="sale-info">
                    <strong>{product.name}</strong>
                    <span>
                      {product.code} · {product.category}
                    </span>
                  </div>
                  <div className="sale-stock">
                    <span className="stock-pill">
                      {formatQty(product.stock)} {product.unit}
                    </span>
                    <small>Stock</small>
                  </div>
                  <div className="sale-price">
                    <strong>{money(product.price)}</strong>
                    <small>Precio</small>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {isStaff ? (
          <section className="card activity-card">
            <header className="card-head">
              <div>
                <h3>Actividad reciente</h3>
                <p>Últimas acciones registradas</p>
              </div>
              <button type="button" className="link-btn" onClick={() => onNavigate('historial')}>
                Ver historial <ArrowRight size={15} />
              </button>
            </header>

            {recentActivities.length === 0 ? (
              <div className="mini-empty">
                <span className="mini-empty-icon tone-neutral">
                  <Package size={22} />
                </span>
                <strong>Sin actividad todavía</strong>
                <p>Las acciones que realices quedarán registradas aquí con fecha y hora.</p>
              </div>
            ) : (
              <div className="mini-activity-list">
                {recentActivities.map((activity) => {
                  const meta = getActivityMeta(activity.action);
                  return (
                    <div className="mini-activity" key={activity.id}>
                      <ActivityGlyph action={activity.action} size="sm" />
                      <div className="mini-activity-main">
                        <strong>
                          {meta.label}
                          {activity.productName ? ` · ${activity.productName}` : ''}
                        </strong>
                        <span title={activity.detail}>{activity.detail}</span>
                      </div>
                      <time dateTime={activity.timestamp} title={formatDateTime(activity.timestamp)}>
                        {formatRelative(activity.timestamp)}
                      </time>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          <section className="card activity-card">
            <header className="card-head">
              <div>
                <h3>Actualizados recientemente</h3>
                <p>Productos con cambios recientes en el catálogo</p>
              </div>
              <button type="button" className="link-btn" onClick={() => onNavigate('inventario')}>
                Ver inventario <ArrowRight size={15} />
              </button>
            </header>

            {recentProducts.length === 0 ? (
              <div className="mini-empty">
                <span className="mini-empty-icon tone-neutral">
                  <Package size={22} />
                </span>
                <strong>Sin productos disponibles</strong>
                <p>Cuando el catálogo tenga productos activos, aparecerán aquí.</p>
              </div>
            ) : (
              <div className="mini-update-list">
                {recentProducts.map((product) => {
                  const status = getProductStatus(product);
                  return (
                    <div className="mini-update" key={product.id}>
                      <span className="product-avatar sm">{getInitials(product.name)}</span>
                      <div className="mini-update-info">
                        <strong>{product.name}</strong>
                        <span>
                          {product.code} · {formatQty(product.stock)} {product.unit}
                        </span>
                      </div>
                      <div className="mini-update-right">
                        <strong>{money(product.price)}</strong>
                        <StatusBadge status={status} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
