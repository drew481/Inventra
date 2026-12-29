import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Ban,
  ChevronDown,
  Clock,
  Info,
  Loader2,
  Package,
  PackagePlus,
  PackageX,
  Search,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Movement, MovementType, PageKey, Product, ProductPreset } from '../types';
import { useApp } from '../context/AppContext';
import {
  MOVEMENT_REASONS,
  UNIT_LABELS,
  isDiscreteUnit,
  isLowStock,
  roundQty,
} from '../lib/catalog';
import { db } from '../lib/db';
import {
  formatContent,
  formatDateTime,
  formatMoney,
  formatQty,
  formatRelative,
  normalizeText,
  parseDecimalInput,
  pluralize,
} from '../lib/format';
import { AppError, registerMovement } from '../lib/repo';
import { getProductStatus } from '../lib/product-utils';
import { ActivityGlyph } from '../components/ActivityMeta';
import { CancelMovementModal } from '../components/CancelMovementModal';
import { StatusBadge } from '../components/StatusBadge';

interface MovementsProps {
  presetProductId?: string | null;
  onPresetHandled: () => void;
  onNavigate: (page: PageKey, params?: ProductPreset) => void;
}

interface TypeConfig {
  label: string;
  actionLabel: string;
  hint: string;
  icon: LucideIcon;
  stockNote: (before: number, after: number, unit: string) => string;
}

const TYPE_ORDER: MovementType[] = ['entrada', 'salida', 'baja'];

const TYPE_CONFIG: Record<MovementType, TypeConfig> = {
  entrada: {
    label: 'Entrada',
    actionLabel: 'Registrar entrada',
    hint: 'Ingreso de mercadería por compras, reposiciones o devoluciones. Aumenta el stock.',
    icon: ArrowDownToLine,
    stockNote: (before, after, unit) => `El stock pasará de ${formatQty(before)} a ${formatQty(after)} ${unit}.`,
  },
  salida: {
    label: 'Salida',
    actionLabel: 'Registrar salida',
    hint: 'Ventas, pedidos, consumos o traslados. Disminuye el stock.',
    icon: ArrowUpFromLine,
    stockNote: (before, after, unit) => `El stock pasará de ${formatQty(before)} a ${formatQty(after)} ${unit}.`,
  },
  baja: {
    label: 'Baja',
    actionLabel: 'Registrar baja',
    hint: 'Productos dañados, vencidos, perdidos o de merma. Disminuye el stock y queda en el historial.',
    icon: PackageX,
    stockNote: (before, after, unit) => `El stock pasará de ${formatQty(before)} a ${formatQty(after)} ${unit}.`,
  },
};

export function Movements({ presetProductId, onPresetHandled, onNavigate }: MovementsProps) {
  const { isAdmin, isStaff, session, currency, toast, online } = useApp();
  const money = (value: number) => formatMoney(value, currency);

  const productsResult = useLiveQuery(() => db.products.toArray(), [], undefined);
  const products = useMemo(() => productsResult ?? [], [productsResult]);
  const movements = useLiveQuery(() => db.movements.toArray(), [], [] as Movement[]) ?? [];

  const activeProducts = useMemo(
    () => products.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })),
    [products],
  );

  const [type, setType] = useState<MovementType>('entrada');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState<string>(MOVEMENT_REASONS.entrada[0]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [successFlash, setSuccessFlash] = useState<string | null>(null);
  const [formPulse, setFormPulse] = useState(0);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [logSearch, setLogSearch] = useState('');
  const [logVisible, setLogVisible] = useState(15);
  const quantityRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const selected = productId ? products.find((p) => p.id === productId) ?? null : null;
  const reasons = MOVEMENT_REASONS[type];

  /* Si el producto preseleccionado ya no está activo, limpiar la selección. */
  useEffect(() => {
    if (productId && !selected) setProductId('');
    if (productId && selected && !selected.active) setProductId('');
  }, [productId, selected]);

  /* Aplicar producto preseleccionado desde el inventario.
     Espera a que los productos terminen de cargar para no perder la preselección. */
  useEffect(() => {
    if (!presetProductId || productsResult === undefined) return;
    const target = productsResult.find((p) => p.id === presetProductId);
    if (target && target.active) {
      setProductId(target.id);
      setError(null);
      setSuccessFlash(null);
      setFormPulse((value) => value + 1);
      window.setTimeout(() => quantityRef.current?.focus(), 60);
    }
    onPresetHandled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetProductId, productsResult]);

  useEffect(() => {
    if (!successFlash) return;
    const timer = window.setTimeout(() => setSuccessFlash(null), 5000);
    return () => window.clearTimeout(timer);
  }, [successFlash]);

  const sortedMovements = useMemo(
    () => [...movements].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [movements],
  );
  const recentMovements = useMemo(() => sortedMovements.slice(0, 8), [sortedMovements]);
  const logMovements = useMemo(() => {
    const needle = normalizeText(logSearch);
    if (!needle) return sortedMovements;
    return sortedMovements.filter((movement) =>
      normalizeText(
        [
          movement.productName,
          movement.productCode,
          movement.reason,
          movement.note,
          movement.createdByName,
          movement.type,
          movement.cancelReason,
        ].join(' '),
      ).includes(needle),
    );
  }, [sortedMovements, logSearch]);
  const cancelTarget = cancelTargetId ? movements.find((m) => m.id === cancelTargetId) ?? null : null;
  const cancelTargetProduct = cancelTarget
    ? products.find((p) => p.id === cancelTarget.productId) ?? null
    : null;
  const visibleLog = logMovements.slice(0, logVisible);

  const parsedQuantity = parseDecimalInput(quantity);
  const discrete = selected ? isDiscreteUnit(selected.unit) : false;
  const quantityValid = parsedQuantity !== null && parsedQuantity > 0;
  const exceedsStock = Boolean(
    selected && type !== 'entrada' && quantityValid && (parsedQuantity as number) > selected.stock + 1e-9,
  );
  const nonInteger = Boolean(selected && discrete && quantityValid && !Number.isInteger(parsedQuantity));

  const previewStock = selected && quantityValid && !exceedsStock && !nonInteger
    ? Math.max(0, roundQty(selected.stock + (type === 'entrada' ? 1 : -1) * (parsedQuantity as number)))
    : null;

  const handleTypeChange = (nextType: MovementType) => {
    setType(nextType);
    setReason(MOVEMENT_REASONS[nextType][0]);
    setError(null);
  };

  const handleProductChange = (nextId: string) => {
    setProductId(nextId);
    setError(null);
    if (nextId) {
      const nextProduct = products.find((p) => p.id === nextId);
      if (nextProduct && isDiscreteUnit(nextProduct.unit)) {
        const current = parseDecimalInput(quantity);
        if (current !== null && !Number.isInteger(current)) setQuantity('');
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    if (!session || (session.role !== 'admin' && session.role !== 'worker')) {
      setError('Tu sesión no está disponible. Inicia sesión nuevamente para registrar movimientos.');
      return;
    }
    if (!selected) {
      setError('Selecciona el producto al que aplica el movimiento.');
      return;
    }
    if (!selected.active) {
      setError('El producto está archivado. Reactívalo antes de registrar movimientos.');
      return;
    }
    if (parsedQuantity === null || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0) {
      setError('Ingresa una cantidad mayor que cero.');
      quantityRef.current?.focus();
      return;
    }
    if (discrete && !Number.isInteger(parsedQuantity)) {
      setError(`La unidad «${selected.unit}» requiere una cantidad entera (sin decimales).`);
      quantityRef.current?.focus();
      return;
    }
    if (type !== 'entrada' && parsedQuantity > selected.stock + 1e-9) {
      setError(
        `Stock insuficiente: solo hay ${formatQty(selected.stock)} ${selected.unit} de «${selected.name}».`,
      );
      quantityRef.current?.focus();
      return;
    }
    if (!reason.trim()) {
      setError('Selecciona un motivo para el movimiento.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerMovement(
        {
          productId: selected.id,
          type,
          quantity: parsedQuantity,
          reason,
          note,
        },
        { email: session.email, name: session.name },
      );
      const config = TYPE_CONFIG[type];
      const flash = `${config.label} registrada: ${formatQty(parsedQuantity)} ${selected.unit} de «${selected.name}». Stock actual: ${formatQty(result.product.stock)} ${selected.unit}.`;
      setSuccessFlash(flash);
      toast('success', flash);
      setQuantity('');
      setNote('');
      setError(null);
      quantityRef.current?.focus();
    } catch (err) {
      setError(err instanceof AppError ? err.message : 'No se pudo registrar el movimiento. Inténtalo de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isStaff) {
    return (
      <div className="page">
        <div className="card empty-state">
          <span className="empty-icon">
            <ShieldCheck size={30} />
          </span>
          <h3>Acceso del personal</h3>
          <p>El registro de entradas, salidas y bajas requiere una sesión de administrador o trabajador.</p>
        </div>
      </div>
    );
  }

  const config = TYPE_CONFIG[type];
  const TypeIcon = config.icon;
  const status = selected ? getProductStatus(selected) : null;

  return (
    <div className="page movements-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Entradas · Salidas · Bajas</p>
          <h2>Movimientos</h2>
          <p className="page-subtitle">
            Registra cada movimiento de inventario. El stock se actualiza al instante y queda en el historial.
          </p>
        </div>
      </div>

      {activeProducts.length === 0 ? (
        <div className="card empty-state">
          <span className="empty-icon">
            <PackagePlus size={30} />
          </span>
          <h3>No hay productos activos</h3>
          <p>
            {isAdmin
              ? 'Crea un producto en el inventario para poder registrar entradas, salidas y bajas.'
              : 'Pide a un administrador que cree o reactive productos para poder registrar movimientos.'}
          </p>
          {isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate('inventario', { newProduct: true })}
            >
              <PackagePlus size={17} /> Crear producto
            </button>
          )}
        </div>
      ) : (
        <div className="movements-grid">
          <section className={`card form-card movement-form-card ${formPulse ? 'is-pulsing' : ''}`} key={formPulse}>
            <div className="segmented" role="tablist" aria-label="Tipo de movimiento">
              {TYPE_ORDER.map((item) => {
                const itemConfig = TYPE_CONFIG[item];
                const Icon = itemConfig.icon;
                const active = type === item;
                return (
                  <button
                    key={item}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`segmented-btn seg-${item} ${active ? 'is-active' : ''}`}
                    onClick={() => handleTypeChange(item)}
                  >
                    <Icon size={18} />
                    <span>{itemConfig.label}</span>
                  </button>
                );
              })}
            </div>

            <div className={`movement-type-hint hint-${type}`}>
              <TypeIcon size={18} />
              <p>{config.hint}</p>
            </div>

            <form className="movement-form" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label htmlFor="movement-product">Producto *</label>
                <div className="select-wrap">
                  <select
                    id="movement-product"
                    className="input"
                    value={selected?.active ? productId : ''}
                    onChange={(event) => handleProductChange(event.target.value)}
                  >
                    <option value="">Selecciona un producto…</option>
                    {activeProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name} · {product.code} · Stock: {formatQty(product.stock)} {product.unit}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </div>
              </div>

              <div className="movement-row">
                <div className="field">
                  <label htmlFor="movement-quantity">Cantidad *</label>
                  <div className="input-affix">
                    <input
                      ref={quantityRef}
                      id="movement-quantity"
                      className="input"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={discrete ? '0' : '0,0'}
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                      disabled={!selected}
                      aria-invalid={exceedsStock || nonInteger || undefined}
                    />
                    <span className="affix">{selected ? selected.unit : '—'}</span>
                  </div>
                  {selected && (
                    <small className="field-hint">
                      {discrete
                        ? 'Cantidad entera para esta unidad de medida.'
                        : 'Puedes usar decimales (por ejemplo 2,5).'}
                    </small>
                  )}
                </div>

                <div className="field">
                  <label htmlFor="movement-reason">Motivo *</label>
                  <div className="select-wrap">
                    <select
                      id="movement-reason"
                      className="input"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                      disabled={!selected}
                    >
                      {reasons.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                    <ChevronDown size={16} aria-hidden="true" />
                  </div>
                </div>
              </div>

              {selected && type !== 'entrada' && (
                <div className="stock-helper">
                  <span>
                    Disponible: <strong>{formatQty(selected.stock)} {selected.unit}</strong>
                  </span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setQuantity(String(selected.stock));
                      setError(null);
                      quantityRef.current?.focus();
                    }}
                    disabled={selected.stock <= 0}
                  >
                    Usar todo el stock
                  </button>
                </div>
              )}

              <div className="field">
                <label htmlFor="movement-note">
                  Nota <span className="optional">(opcional)</span>
                </label>
                <textarea
                  id="movement-note"
                  className="input textarea"
                  rows={2}
                  maxLength={500}
                  placeholder="Factura, cliente, proveedor, lote o detalle adicional…"
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  disabled={!selected}
                />
              </div>

              {selected && quantityValid && !exceedsStock && !nonInteger && previewStock !== null && (
                <div className={`stock-preview preview-${type}`}>
                  <Info size={17} />
                  <span>{config.stockNote(selected.stock, previewStock, selected.unit)}</span>
                </div>
              )}

              {exceedsStock && selected && (
                <div className="form-error" role="alert">
                  <AlertCircle size={18} />
                  <span>
                    Stock insuficiente: solo hay {formatQty(selected.stock)} {selected.unit} de «{selected.name}».
                  </span>
                </div>
              )}

              {nonInteger && (
                <div className="form-error" role="alert">
                  <AlertCircle size={18} />
                  <span>La unidad «{selected?.unit}» requiere una cantidad entera.</span>
                </div>
              )}

              {error && (
                <div className="form-error" role="alert">
                  <AlertCircle size={18} />
                  <span>{error}</span>
                </div>
              )}

              {successFlash && !error && (
                <div className="form-success" role="status">
                  <ShieldCheck size={18} />
                  <span>{successFlash}</span>
                </div>
              )}

              <div className="movement-submit-row">
                <button
                  type="submit"
                  className={`btn btn-block btn-lg btn-movement btn-movement-${type}`}
                  disabled={submitting || !selected || !quantityValid || exceedsStock || nonInteger}
                >
                  {submitting ? <Loader2 size={19} className="spin" /> : <TypeIcon size={19} />}
                  {submitting ? 'Registrando…' : config.actionLabel}
                </button>
              </div>

              <p className="movement-foot-note">
                <Clock size={14} />
                {online
                  ? 'El movimiento se guarda en este dispositivo y se sincroniza automáticamente con el servidor.'
                  : 'Sin conexión: el movimiento se guarda en este dispositivo y se enviará al recuperar la señal.'}
              </p>
            </form>
          </section>

          <aside className="movements-side">
            <section className="card product-summary-card">
              <header className="card-head">
                <div>
                  <h3>Producto seleccionado</h3>
                  <p>Información y stock actual</p>
                </div>
              </header>

              {selected ? (
                <div className="summary-body">
                  <div className="summary-title">
                    <span className="product-avatar">{selected.code.slice(0, 2)}</span>
                    <div>
                      <strong>{selected.name}</strong>
                      <span>
                        {selected.code} · {selected.category}
                      </span>
                    </div>
                  </div>
                  <div className="summary-tags">
                    <span className={`tag ${selected.purpose === 'Venta' ? 'tag-sale' : 'tag-purpose'}`}>
                      {selected.purpose}
                    </span>
                    <span className="tag tag-unit">{UNIT_LABELS[selected.unit] ?? selected.unit}</span>
                    {formatContent(selected) && <span className="tag tag-unit">Contenido: {formatContent(selected)}</span>}
                    {status && <StatusBadge status={status} />}
                  </div>
                  <dl className="summary-stats">
                    <div>
                      <dt>Stock actual</dt>
                      <dd className={selected.stock <= 0 ? 'text-danger' : undefined}>
                        {formatQty(selected.stock)} {selected.unit}
                      </dd>
                    </div>
                    <div>
                      <dt>Stock mínimo</dt>
                      <dd>
                        {formatQty(selected.minStock)} {selected.unit}
                      </dd>
                    </div>
                    <div>
                      <dt>Precio unitario</dt>
                      <dd>{money(selected.price)}</dd>
                    </div>
                    <div>
                      <dt>Valor en stock</dt>
                      <dd>{money(roundQty(selected.stock * selected.price))}</dd>
                    </div>
                  </dl>
                  {selected.stock > 0 && isLowStock(selected) && (
                    <div className="low-stock-warning">
                      <AlertCircle size={16} />
                      <span>Stock bajo: está en el nivel mínimo o por debajo.</span>
                    </div>
                  )}
                  {selected.description && <p className="summary-desc">{selected.description}</p>}
                </div>
              ) : (
                <div className="mini-empty">
                  <span className="mini-empty-icon tone-neutral">
                    <Package size={22} />
                  </span>
                  <strong>Ningún producto seleccionado</strong>
                  <p>Elige un producto arriba para ver su stock y clasificación.</p>
                </div>
              )}
            </section>

            <section className="card recent-movements-card">
              <header className="card-head">
                <div>
                  <h3>Últimos movimientos</h3>
                  <p>
                    {movements.length} {pluralize(movements.length, 'movimiento registrado', 'movimientos registrados')}
                  </p>
                </div>
                <button type="button" className="link-btn" onClick={() => onNavigate('historial')}>
                  Ver historial
                </button>
              </header>

              {recentMovements.length === 0 ? (
                <div className="mini-empty">
                  <span className="mini-empty-icon tone-neutral">
                    <Package size={22} />
                  </span>
                  <strong>Aún no hay movimientos</strong>
                  <p>El primero que registres aparecerá aquí.</p>
                </div>
              ) : (
                <div className="recent-movements-list">
                  {recentMovements.map((movement) => (
                    <div
                      className={`recent-movement ${movement.cancelledAt ? 'is-cancelled' : ''}`}
                      key={movement.id}
                    >
                      <ActivityGlyph action={movement.cancelledAt ? 'movimiento_cancelado' : movement.type} size="sm" />
                      <div className="recent-movement-main">
                        <strong>
                          {movement.productName}
                          {movement.pending && <span className="pending-dot" title="Pendiente de sincronizar" />}
                          {movement.cancelledAt && <span className="tag tag-cancelled">Anulada</span>}
                        </strong>
                        <span>
                          {movement.type === 'entrada' ? '+' : '−'}
                          {formatQty(movement.quantity)} {movement.productCode} · {movement.reason}
                        </span>
                      </div>
                      {!movement.cancelledAt && (
                        <button
                          type="button"
                          className="icon-btn soft icon-btn-sm"
                          title="Anular movimiento"
                          aria-label={`Anular ${movement.type} de ${movement.productName}`}
                          onClick={() => setCancelTargetId(movement.id)}
                        >
                          <Ban size={15} />
                        </button>
                      )}
                      <time dateTime={movement.createdAt} title={formatDateTime(movement.createdAt)}>
                        {formatRelative(movement.createdAt)}
                      </time>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {movements.length > 0 && (
        <section className="card movement-log-card" aria-label="Movimientos registrados">
          <header className="card-head movement-log-head">
            <div>
              <h3>Movimientos registrados</h3>
              <p>
                Busca cualquier movimiento para revisarlo o anularlo. Las anulaciones revierten el stock y quedan en el
                historial.
              </p>
            </div>
            <div className="search-box movement-log-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                placeholder="Buscar producto, código, motivo o responsable…"
                value={logSearch}
                onChange={(event) => {
                  setLogSearch(event.target.value);
                  setLogVisible(15);
                }}
                aria-label="Buscar movimientos"
              />
              {logSearch && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={() => setLogSearch('')}
                  aria-label="Borrar búsqueda"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          </header>

          {logMovements.length === 0 ? (
            <div className="mini-empty">
              <span className="mini-empty-icon tone-neutral">
                <Search size={22} />
              </span>
              <strong>Sin resultados</strong>
              <p>Ningún movimiento coincide con la búsqueda.</p>
            </div>
          ) : (
            <>
              <div className="table-scroll">
                <table className="data-table movement-log-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Producto</th>
                      <th>Tipo</th>
                      <th className="num">Cantidad</th>
                      <th>Motivo</th>
                      <th>Responsable</th>
                      <th>Estado</th>
                      <th className="actions-col">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleLog.map((movement) => {
                      const product = products.find((p) => p.id === movement.productId) ?? null;
                      const unit = product?.unit ?? '';
                      return (
                        <tr key={movement.id} className={movement.cancelledAt ? 'row-cancelled' : undefined}>
                          <td className="cell-nowrap">
                            <span className="cell-date">{formatDateTime(movement.createdAt)}</span>
                          </td>
                          <td>
                            <div className="cell-product-text">
                              <strong>
                                {movement.productName || product?.name || 'Producto'}
                                {movement.pending && (
                                  <span className="pending-dot" title="Pendiente de sincronizar" />
                                )}
                              </strong>
                              <span className="cell-code">{movement.productCode || product?.code}</span>
                            </div>
                          </td>
                          <td>
                            <span className={`tag movement-type-tag type-${movement.type}`}>
                              {TYPE_CONFIG[movement.type].label}
                            </span>
                          </td>
                          <td className="num cell-nowrap">
                            <strong className={movement.cancelledAt ? 'text-strike' : undefined}>
                              {movement.type === 'entrada' ? '+' : '−'}
                              {formatQty(movement.quantity)} {unit}
                            </strong>
                          </td>
                          <td>
                            <div className="cell-movement-reason">
                              <span>{movement.reason}</span>
                              {movement.note && <small>{movement.note}</small>}
                            </div>
                          </td>
                          <td>
                            <span className="cell-actor">{movement.createdByName || movement.createdBy || '—'}</span>
                          </td>
                          <td>
                            {movement.cancelledAt ? (
                              <span
                                className="tag tag-cancelled"
                                title={`Anulada el ${formatDateTime(movement.cancelledAt)}${
                                  movement.cancelledByName ? ` por ${movement.cancelledByName}` : ''
                                }${movement.cancelReason ? ` · ${movement.cancelReason}` : ''}`}
                              >
                                Anulada
                              </span>
                            ) : (
                              <span className="tag tag-active">Vigente</span>
                            )}
                          </td>
                          <td className="actions-col">
                            {movement.cancelledAt ? (
                              <span className="cell-cancel-meta" title={movement.cancelReason}>
                                {movement.cancelledByName || '—'}
                              </span>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-ghost-danger btn-sm"
                                onClick={() => setCancelTargetId(movement.id)}
                              >
                                <Ban size={15} /> Anular
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {visibleLog.length < logMovements.length && (
                <div className="load-more-wrap">
                  <button
                    type="button"
                    className="btn btn-secondary load-more-btn"
                    onClick={() => setLogVisible((count) => count + 20)}
                  >
                    <ChevronDown size={17} /> Mostrar más ({logMovements.length - visibleLog.length} restantes)
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {cancelTarget && (
        <CancelMovementModal
          movement={cancelTarget}
          product={cancelTargetProduct}
          onClose={() => setCancelTargetId(null)}
          onCancelled={() => setCancelTargetId(null)}
        />
      )}
    </div>
  );
}
