import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  Clock,
  History as HistoryIcon,
  RefreshCw,
  RotateCcw,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import type { Activity, ActivityAction } from '../types';
import { useApp } from '../context/AppContext';
import { db } from '../lib/db';
import {
  formatDateTime,
  formatRelative,
  normalizeText,
  pluralize,
  toDateInputValue,
} from '../lib/format';
import { ActivityGlyph, getActivityMeta } from '../components/ActivityMeta';

const ACTION_OPTIONS: ActivityAction[] = [
  'entrada',
  'salida',
  'baja',
  'movimiento_cancelado',
  'producto_creado',
  'producto_editado',
  'producto_archivado',
  'producto_reactivado',
  'usuario_creado',
  'usuario_eliminado',
  'sesion_iniciada',
  'password_cambiado',
];

// Los inicios de sesión solo los ve el administrador para monitorear la actividad del equipo.
const ADMIN_ONLY_ACTIONS: ActivityAction[] = ['sesion_iniciada'];

const PAGE_SIZE = 30;

function matchesDate(activity: Activity, from: string, to: string): boolean {
  if (!from && !to) return true;
  const time = Date.parse(activity.timestamp);
  if (!Number.isFinite(time)) return false;
  if (from) {
    const start = new Date(`${from}T00:00:00`).getTime();
    if (Number.isFinite(start) && time < start) return false;
  }
  if (to) {
    const end = new Date(`${to}T23:59:59.999`).getTime();
    if (Number.isFinite(end) && time > end) return false;
  }
  return true;
}

export function History() {
  const { isAdmin, isStaff, online, syncing, pendingCount, reauthRequired, syncNow, toast, logout } = useApp();

  const allActivities =
    useLiveQuery(() => db.activities.orderBy('timestamp').reverse().toArray(), [], [] as Activity[]) ?? [];
  const pendingActivitiesCount = useLiveQuery(() => db.activities.filter((a) => a.pending === true).count(), [], 0) ?? 0;

  const activities = useMemo(
    () =>
      isAdmin ? allActivities : allActivities.filter((activity) => !ADMIN_ONLY_ACTIONS.includes(activity.action)),
    [allActivities, isAdmin],
  );
  const actionOptions = useMemo(
    () => (isAdmin ? ACTION_OPTIONS : ACTION_OPTIONS.filter((item) => !ADMIN_ONLY_ACTIONS.includes(item))),
    [isAdmin],
  );

  const [search, setSearch] = useState('');
  const [action, setAction] = useState<'all' | ActivityAction>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, action, from, to]);

  useEffect(() => {
    if (!isAdmin && action !== 'all' && ADMIN_ONLY_ACTIONS.includes(action)) {
      setAction('all');
    }
  }, [isAdmin, action]);

  const filtered = useMemo(() => {
    const needle = normalizeText(search);
    return activities.filter((activity) => {
      if (action !== 'all' && activity.action !== action) return false;
      if (!matchesDate(activity, from, to)) return false;
      if (!needle) return true;
      const meta = getActivityMeta(activity.action);
      const haystack = normalizeText(
        [
          meta.label,
          activity.productName,
          activity.productId,
          activity.actorName,
          activity.actorEmail,
          activity.detail,
        ].join(' '),
      );
      return haystack.includes(needle);
    });
  }, [activities, action, from, to, search]);

  const visible = filtered.slice(0, visibleCount);
  const hasFilters = Boolean(search.trim() || action !== 'all' || from || to);
  const resetFilters = () => {
    setSearch('');
    setAction('all');
    setFrom('');
    setTo('');
  };

  const handleSync = () => {
    if (syncing) return;
    if (reauthRequired) {
      toast('info', 'Inicia sesión nuevamente con conexión. Tus cambios locales siguen guardados.');
      logout();
      return;
    }
    void syncNow();
  };

  if (!isStaff) {
    return (
      <div className="page">
        <div className="card empty-state">
          <span className="empty-icon">
            <HistoryIcon size={30} />
          </span>
          <h3>Historial del personal</h3>
          <p>El registro de acciones está disponible al iniciar sesión como administrador o trabajador.</p>
        </div>
      </div>
    );
  }

  const today = toDateInputValue(new Date());

  return (
    <div className="page history-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Bitácora de acciones</p>
          <h2>Historial</h2>
          <p className="page-subtitle">
            Cada entrada, salida, baja, anulación o cambio queda registrado con fecha, hora y responsable.
          </p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn btn-secondary" onClick={handleSync} disabled={syncing}>
            <RefreshCw size={16} className={syncing ? 'spin' : undefined} />
            {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
          </button>
        </div>
      </div>

      {pendingCount > 0 && (
        <div className={`sync-banner ${online ? 'is-warning' : 'is-offline'}`} role="status">
          <span className="sync-banner-icon">
            {online ? <AlertTriangle size={19} /> : <WifiOff size={19} />}
          </span>
          <div className="sync-banner-copy">
            <strong>
              {pendingCount} {pluralize(pendingCount, 'cambio pendiente', 'cambios pendientes')} de sincronizar
            </strong>
            <p>
              {pendingActivitiesCount > 0 && `${pendingActivitiesCount} en la bitácora. `}
              {online
                ? reauthRequired
                  ? 'Tu sesión expiró: vuelve a iniciar sesión para enviarlos al servidor.'
                  : 'Se enviarán automáticamente al servidor en unos segundos o pulsa «Sincronizar ahora».'
                : 'Sin conexión. Se guardan en este dispositivo y se enviarán cuando vuelva internet.'}
            </p>
          </div>
          {online && !reauthRequired && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleSync} disabled={syncing}>
              {syncing ? <RefreshCw size={15} className="spin" /> : <RefreshCw size={15} />}
              Enviar ahora
            </button>
          )}
          {reauthRequired && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => logout()}>
              Iniciar sesión
            </button>
          )}
        </div>
      )}

      <section className="card filter-card history-filters" aria-label="Filtros del historial">
        <div className="filter-search-row">
          <div className="search-box">
            <Search size={18} aria-hidden="true" />
            <input
              type="search"
              className="search-input"
              placeholder="Buscar por producto, acción, responsable o detalle…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Buscar en el historial"
            />
            {search && (
              <button type="button" className="search-clear" onClick={() => setSearch('')} aria-label="Borrar búsqueda">
                <X size={16} />
              </button>
            )}
          </div>
          <button type="button" className="btn btn-secondary" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw size={16} /> Limpiar filtros
          </button>
        </div>

        <div className="filter-grid history-filter-grid">
          <div className="field">
            <label htmlFor="history-action">Tipo de acción</label>
            <div className="select-wrap">
              <select
                id="history-action"
                className="input"
                value={action}
                onChange={(event) => setAction(event.target.value as 'all' | ActivityAction)}
              >
                <option value="all">Todas las acciones</option>
                {actionOptions.map((item) => (
                  <option key={item} value={item}>
                    {getActivityMeta(item).label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>
          <div className="field">
            <label htmlFor="history-from">Desde</label>
            <div className="date-wrap">
              <CalendarDays size={16} aria-hidden="true" />
              <input
                id="history-from"
                type="date"
                className="input"
                value={from}
                max={to || today}
                onChange={(event) => setFrom(event.target.value)}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="history-to">Hasta</label>
            <div className="date-wrap">
              <CalendarDays size={16} aria-hidden="true" />
              <input
                id="history-to"
                type="date"
                className="input"
                value={to}
                min={from || undefined}
                onChange={(event) => setTo(event.target.value)}
              />
            </div>
          </div>
        </div>
      </section>

      <div className="results-bar">
        <p>
          <strong>{filtered.length}</strong> {pluralize(filtered.length, 'acción registrada', 'acciones registradas')}
          {filtered.length > visible.length && <span className="results-note"> · mostrando {visible.length}</span>}
        </p>
        {pendingActivitiesCount > 0 && (
          <span className="results-hint">
            <span className="pending-dot inline" /> {pendingActivitiesCount} pendientes de sincronizar
          </span>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="card empty-state">
          <span className="empty-icon">
            <Clock size={30} />
          </span>
          <h3>{activities.length === 0 ? 'Sin actividad registrada' : 'Sin resultados'}</h3>
          <p>
            {activities.length === 0
              ? 'Cuando registres productos o movimientos, cada acción aparecerá aquí con su fecha y hora.'
              : 'Ninguna acción coincide con los filtros. Prueba con otro rango de fechas o término de búsqueda.'}
          </p>
          {hasFilters && (
            <button type="button" className="btn btn-secondary" onClick={resetFilters}>
              <RotateCcw size={16} /> Limpiar filtros
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="card history-card">
            <ol className="history-list">
              {visible.map((activity) => {
                const meta = getActivityMeta(activity.action);
                return (
                  <li className="history-row" key={activity.id}>
                    <ActivityGlyph action={activity.action} />
                    <div className="history-main">
                      <div className="history-title-row">
                        <strong>{meta.label}</strong>
                        {activity.productName && <span className="history-product">· {activity.productName}</span>}
                        {activity.pending && <span className="pending-tag">Pendiente</span>}
                      </div>
                      <p className="history-detail">{activity.detail}</p>
                      <div className="history-meta">
                        <span>
                          {activity.actorName || 'Sistema'}
                          {activity.actorEmail ? ` · ${activity.actorEmail}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="history-time">
                      <time dateTime={activity.timestamp}>{formatDateTime(activity.timestamp)}</time>
                      <span title={formatDateTime(activity.timestamp)}>{formatRelative(activity.timestamp)}</span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {visible.length < filtered.length && (
            <div className="load-more-wrap">
              <button
                type="button"
                className="btn btn-secondary load-more-btn"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              >
                <ChevronDown size={17} /> Mostrar más ({filtered.length - visible.length} restantes)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
