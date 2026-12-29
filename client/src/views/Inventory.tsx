import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeftRight,
  ChevronDown,
  FileDown,
  Loader2,
  PackageOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { InventoryAvailability, InventoryFilters, InventorySort, InventoryStatus, Product, ProductPreset } from '../types';
import { useApp } from '../context/AppContext';
import {
  CATEGORIES,
  CONTENT_UNITS,
  CONTENT_UNIT_LABELS,
  PURPOSES,
  UNITS,
  UNIT_LABELS,
  isAvailableForSale,
} from '../lib/catalog';
import { db } from '../lib/db';
import { formatContent, formatMoney, formatQty, pluralize } from '../lib/format';
import { exportStockPdf } from '../lib/pdf';
import {
  countActiveFilters,
  createDefaultFilters,
  filterAndSortProducts,
  getAllCategories,
  getProductStatus,
} from '../lib/product-utils';
import { ProductFormModal } from '../components/ProductFormModal';
import { StatusBadge } from '../components/StatusBadge';

interface InventoryProps {
  preset?: ProductPreset | null;
  onPresetHandled: () => void;
  onRegisterMovement: (productId: string) => void;
}

const PAGE_SIZE = 12;

const AVAILABILITY_OPTIONS: Array<{ value: InventoryAvailability; label: string }> = [
  { value: 'all', label: 'Toda disponibilidad' },
  { value: 'on_sale', label: 'Disponibles para venta' },
  { value: 'in_stock', label: 'Con stock' },
  { value: 'critical', label: 'Stock crítico' },
  { value: 'low', label: 'Stock bajo' },
  { value: 'out', label: 'Agotados' },
];

const STATUS_OPTIONS: Array<{ value: InventoryStatus; label: string }> = [
  { value: 'active', label: 'Solo activos' },
  { value: 'archived', label: 'Solo archivados' },
  { value: 'all', label: 'Activos y archivados' },
];

const SORT_OPTIONS: Array<{ value: InventorySort; label: string }> = [
  { value: 'name-asc', label: 'Nombre (A → Z)' },
  { value: 'name-desc', label: 'Nombre (Z → A)' },
  { value: 'price-asc', label: 'Precio: menor primero' },
  { value: 'price-desc', label: 'Precio: mayor primero' },
  { value: 'stock-desc', label: 'Stock: mayor primero' },
  { value: 'stock-asc', label: 'Stock: menor primero' },
  { value: 'recent', label: 'Actualizados recientemente' },
];

export function Inventory({ preset, onPresetHandled, onRegisterMovement }: InventoryProps) {
  const { isAdmin, isWorker, isStaff, isGuest, currency, toast } = useApp();
  const money = (value: number) => formatMoney(value, currency);
  const [filters, setFilters] = useState<InventoryFilters>(() => createDefaultFilters());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  const products = useLiveQuery(() => db.products.toArray(), [], [] as Product[]) ?? [];

  useEffect(() => {
    if (!preset) return;
    if (preset.availability) {
      setFilters((current) => ({ ...current, availability: preset.availability as InventoryAvailability }));
    }
    if (preset.newProduct && isAdmin) setCreating(true);
    onPresetHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [filters]);

  const categories = useMemo(() => getAllCategories(products, CATEGORIES), [products]);
  const effectiveFilters = useMemo<InventoryFilters>(
    () => (isGuest ? { ...filters, status: 'active' } : filters),
    [filters, isGuest],
  );
  const results = useMemo(() => filterAndSortProducts(products, effectiveFilters), [products, effectiveFilters]);
  const visible = results.slice(0, visibleCount);
  const activeFilterCount = countActiveFilters(filters);
  const editingProduct = editingId ? products.find((p) => p.id === editingId) ?? null : null;

  const onSaleCount = useMemo(() => products.filter((p) => isAvailableForSale(p)).length, [products]);
  const criticalCount = useMemo(
    () => products.filter((p) => p.active && (p.stock <= 0 || (p.minStock > 0 && p.stock <= p.minStock))).length,
    [products],
  );
  const archivedCount = useMemo(() => products.filter((p) => !p.active).length, [products]);

  const updateFilter = <K extends keyof InventoryFilters>(key: K, value: InventoryFilters[K]) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const resetFilters = () => setFilters(createDefaultFilters());

  const quickFilter = (availability: InventoryAvailability) => {
    setFilters((current) => ({
      ...current,
      availability: current.availability === availability && availability !== 'all' ? 'all' : availability,
    }));
  };

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const result = await exportStockPdf(results, effectiveFilters, currency);
      if (result.count === 0) {
        toast(
          'info',
          'No hay productos activos con existencias (stock mayor que cero) para exportar con los filtros actuales.',
        );
      } else {
        toast(
          'success',
          `PDF generado con ${result.count} ${pluralize(result.count, 'producto con existencias', 'productos con existencias')}.`,
        );
      }
    } catch {
      toast('error', 'No se pudo generar el PDF. Inténtalo de nuevo.');
    } finally {
      setExportingPdf(false);
    }
  };

  const headingEyebrow = isAdmin
    ? 'Catálogo y existencias'
    : isWorker
      ? 'Operación de inventario'
      : 'Catálogo de consulta';
  const headingSubtitle = isAdmin
    ? 'Clasifica, filtra y administra todos los productos de la empresa.'
    : isWorker
      ? 'Consulta el catálogo y registra movimientos de los productos activos.'
      : 'Consulta productos, precios, unidades y disponibilidad. Solo lectura.';
  const stockWithPdfCount = results.filter((product) => product.active && Number(product.stock) > 0).length;

  return (
    <div className="page inventory-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{headingEyebrow}</p>
          <h2>Inventario</h2>
          <p className="page-subtitle">{headingSubtitle}</p>
        </div>
        <div className="heading-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf || stockWithPdfCount === 0}
            title={
              stockWithPdfCount === 0
                ? 'No hay productos activos con existencias en los resultados actuales'
                : 'Descargar un PDF con los productos con stock mayor que cero según los filtros actuales'
            }
          >
            {exportingPdf ? <Loader2 size={17} className="spin" /> : <FileDown size={17} />}
            {exportingPdf ? 'Generando PDF…' : `Exportar PDF (${stockWithPdfCount})`}
          </button>
          {isAdmin && (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={17} /> Nuevo producto
            </button>
          )}
        </div>
      </div>

      <div className="quick-filter-row" role="group" aria-label="Filtros rápidos">
        <button
          type="button"
          className={`quick-chip ${filters.availability === 'all' && filters.status !== 'archived' ? 'is-active' : ''}`}
          onClick={() => {
            quickFilter('all');
            if (isAdmin) updateFilter('status', 'active');
          }}
        >
          Todos <span>{products.filter((p) => (isGuest ? p.active : true)).length}</span>
        </button>
        <button
          type="button"
          className={`quick-chip ${filters.availability === 'on_sale' ? 'is-active' : ''}`}
          onClick={() => quickFilter('on_sale')}
        >
          Disponibles venta <span>{onSaleCount}</span>
        </button>
        <button
          type="button"
          className={`quick-chip ${filters.availability === 'critical' ? 'is-active' : ''}`}
          onClick={() => quickFilter('critical')}
        >
          Stock crítico <span>{criticalCount}</span>
        </button>
        {isAdmin && (
          <button
            type="button"
            className={`quick-chip ${filters.status === 'archived' ? 'is-active' : ''}`}
            onClick={() => updateFilter('status', filters.status === 'archived' ? 'active' : 'archived')}
          >
            Archivados <span>{archivedCount}</span>
          </button>
        )}
      </div>

      <section className="card filter-card" aria-label="Filtros de inventario">
        <div className="filter-search-row">
          <div className="search-box">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              placeholder="Buscar por nombre, código o contenido…"
              value={filters.search}
              onChange={(event) => updateFilter('search', event.target.value)}
              aria-label="Buscar por nombre, código o contenido"
            />
            {filters.search && (
              <button
                type="button"
                className="search-clear"
                onClick={() => updateFilter('search', '')}
                aria-label="Borrar búsqueda"
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary filter-reset"
            onClick={resetFilters}
            disabled={activeFilterCount === 0 && filters.sort === 'name-asc'}
          >
            <RotateCcw size={16} /> Limpiar filtros
          </button>
        </div>

        <div className="filter-grid">
          <div className="field">
            <label htmlFor="filter-category">
              <SlidersHorizontal size={13} /> Categoría
            </label>
            <div className="select-wrap">
              <select
                id="filter-category"
                className="input"
                value={filters.category}
                onChange={(event) => updateFilter('category', event.target.value)}
              >
                <option value="all">Todas las categorías</option>
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="filter-purpose">Finalidad</label>
            <div className="select-wrap">
              <select
                id="filter-purpose"
                className="input"
                value={filters.purpose}
                onChange={(event) => updateFilter('purpose', event.target.value)}
              >
                <option value="all">Todas las finalidades</option>
                {PURPOSES.map((purpose) => (
                  <option key={purpose} value={purpose}>
                    {purpose}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="filter-unit">Unidad de medida</label>
            <div className="select-wrap">
              <select
                id="filter-unit"
                className="input"
                value={filters.unit}
                onChange={(event) => updateFilter('unit', event.target.value)}
              >
                <option value="all">Todas las unidades</option>
                {UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {UNIT_LABELS[unit] ?? unit}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="filter-content-unit">Contenido del envase</label>
            <div className="select-wrap">
              <select
                id="filter-content-unit"
                className="input"
                value={filters.contentUnit}
                onChange={(event) => updateFilter('contentUnit', event.target.value)}
              >
                <option value="all">Cualquier contenido</option>
                <option value="none">Sin contenido</option>
                {CONTENT_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {CONTENT_UNIT_LABELS[unit] ?? unit}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="filter-availability">Disponibilidad</label>
            <div className="select-wrap">
              <select
                id="filter-availability"
                className="input"
                value={filters.availability}
                onChange={(event) => updateFilter('availability', event.target.value as InventoryAvailability)}
              >
                {AVAILABILITY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>

          <div className="field field-price">
            <label>
              Precio <span className="optional">({currency})</span>
            </label>
            <div className="price-range">
              <input
                className="input"
                inputMode="decimal"
                placeholder="Mín."
                value={filters.priceMin}
                onChange={(event) => updateFilter('priceMin', event.target.value)}
                aria-label="Precio mínimo"
              />
              <span aria-hidden="true">—</span>
              <input
                className="input"
                inputMode="decimal"
                placeholder="Máx."
                value={filters.priceMax}
                onChange={(event) => updateFilter('priceMax', event.target.value)}
                aria-label="Precio máximo"
              />
            </div>
          </div>

          {isStaff ? (
            <div className="field">
              <label htmlFor="filter-status">Estado</label>
              <div className="select-wrap">
                <select
                  id="filter-status"
                  className="input"
                  value={filters.status}
                  onChange={(event) => updateFilter('status', event.target.value as InventoryStatus)}
                >
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} aria-hidden="true" />
              </div>
            </div>
          ) : (
            <div className="field guest-filter-note">
              <label>Estado</label>
              <span className="readonly-pill">Solo productos activos</span>
            </div>
          )}

          <div className="field">
            <label htmlFor="filter-sort">Ordenar por</label>
            <div className="select-wrap">
              <select
                id="filter-sort"
                className="input"
                value={filters.sort}
                onChange={(event) => updateFilter('sort', event.target.value as InventorySort)}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>
        </div>
      </section>

      <div className="results-bar">
        <p>
          <strong>{results.length}</strong> {pluralize(results.length, 'producto encontrado', 'productos encontrados')}
          {results.length > visible.length && (
            <span className="results-note">
              {' '}
              · mostrando {visible.length}
            </span>
          )}
        </p>
        {filters.availability === 'on_sale' && (
          <span className="results-hint">Finalidad «Venta» con stock mayor que cero</span>
        )}
      </div>

      {results.length === 0 ? (
        <div className="card empty-state">
          <span className="empty-icon">
            <PackageOpen size={30} />
          </span>
          <h3>Sin resultados</h3>
          <p>
            {products.length === 0
              ? 'Todavía no hay productos en el inventario.'
              : 'Ningún producto coincide con los filtros seleccionados. Prueba ampliar la búsqueda.'}
          </p>
          {activeFilterCount > 0 && (
            <button type="button" className="btn btn-secondary" onClick={resetFilters}>
              <RotateCcw size={16} /> Limpiar filtros
            </button>
          )}
          {products.length === 0 && isAdmin && (
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Plus size={17} /> Crear producto
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Vista de tabla (escritorio) */}
          <div className="card table-card only-desktop">
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Clasificación</th>
                    <th className="unit-head">Unidad / contenido</th>
                    <th className="num">Precio</th>
                    <th className="num">Stock</th>
                    <th>Estado</th>
                    {isStaff && <th className="actions-col">Acciones</th>}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((product) => {
                    const status = getProductStatus(product);
                    const description = product.description || '';
                    return (
                      <tr key={product.id} className={product.active ? undefined : 'row-archived'}>
                        <td>
                          <div className="cell-product">
                            <span className="product-avatar">{product.code.slice(0, 2)}</span>
                            <div>
                              <strong>
                                {product.name}
                                {product.pending && <span className="pending-dot" title="Cambio pendiente de sincronizar" />}
                              </strong>
                              <span className="cell-code">{product.code}</span>
                              {description && <span className="cell-desc">{description}</span>}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="cell-tags">
                            <span className="tag tag-category">{product.category}</span>
                            <span className={`tag ${product.purpose === 'Venta' ? 'tag-sale' : 'tag-purpose'}`}>
                              {product.purpose}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span className="unit-text">{UNIT_LABELS[product.unit] ?? product.unit}</span>
                          {formatContent(product) && (
                            <span className="cell-content">Contenido: {formatContent(product)}</span>
                          )}
                        </td>
                        <td className="num price-cell">
                          <strong>{money(product.price)}</strong>
                        </td>
                        <td className="num">
                          <div className="stock-cell">
                            <strong className={product.stock <= 0 ? 'text-danger' : undefined}>
                              {formatQty(product.stock)} {product.unit}
                            </strong>
                            <span>Mín. {formatQty(product.minStock)}</span>
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={status} />
                        </td>
                        {isStaff && (
                          <td className="actions-col">
                            <div className="row-actions">
                              <button
                                type="button"
                                className="icon-btn soft"
                                title="Registrar movimiento"
                                aria-label={`Registrar movimiento de ${product.name}`}
                                onClick={() => onRegisterMovement(product.id)}
                                disabled={!product.active}
                              >
                                <ArrowLeftRight size={17} />
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="icon-btn soft"
                                  title="Editar producto"
                                  aria-label={`Editar ${product.name}`}
                                  onClick={() => setEditingId(product.id)}
                                >
                                  <Pencil size={17} />
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Vista de tarjetas (móvil) */}
          <div className="product-card-list only-mobile">
            {visible.map((product) => (
              <article className={`product-card card ${product.active ? '' : 'row-archived'}`} key={product.id}>
                <div className="product-card-head">
                  <span className="product-avatar">{product.code.slice(0, 2)}</span>
                  <div className="product-card-title">
                    <strong>{product.name}</strong>
                    <span>
                      {product.code} · {product.category}
                    </span>
                  </div>
                  <StatusBadge product={product} />
                </div>
                <div className="product-card-tags">
                  <span className={`tag ${product.purpose === 'Venta' ? 'tag-sale' : 'tag-purpose'}`}>
                    {product.purpose}
                  </span>
                  <span className="tag tag-unit">{UNIT_LABELS[product.unit] ?? product.unit}</span>
                  {formatContent(product) && <span className="tag tag-unit">Contenido: {formatContent(product)}</span>}
                </div>
                <div className="product-card-metrics">
                  <div>
                    <span>Precio</span>
                    <strong>{money(product.price)}</strong>
                  </div>
                  <div>
                    <span>Stock</span>
                    <strong className={product.stock <= 0 ? 'text-danger' : undefined}>
                      {formatQty(product.stock)} {product.unit}
                    </strong>
                  </div>
                  <div>
                    <span>Mínimo</span>
                    <strong>{formatQty(product.minStock)}</strong>
                  </div>
                </div>
                {product.description && <p className="product-card-desc">{product.description}</p>}
                {isStaff && (
                  <div className="product-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onRegisterMovement(product.id)}
                      disabled={!product.active}
                    >
                      <ArrowLeftRight size={15} /> Movimiento
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setEditingId(product.id)}
                      >
                        <Pencil size={15} /> Editar
                      </button>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>

          {visible.length < results.length && (
            <div className="load-more-wrap">
              <button
                type="button"
                className="btn btn-secondary load-more-btn"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              >
                <ChevronDown size={17} /> Mostrar más ({results.length - visible.length} restantes)
              </button>
            </div>
          )}
        </>
      )}

      {(creating || editingProduct) && (
        <ProductFormModal
          product={editingProduct}
          products={products}
          onClose={() => {
            setCreating(false);
            setEditingId(null);
          }}
        />
      )}
    </div>
  );
}
