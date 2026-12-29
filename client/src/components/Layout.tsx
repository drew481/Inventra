import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Cloud,
  CloudOff,
  Eye,
  History as HistoryIcon,
  LayoutDashboard,
  LogIn,
  LogOut,
  Moon,
  Package,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sun,
  Wifi,
  type LucideIcon,
} from 'lucide-react';
import type { PageKey } from '../types';
import { useApp } from '../context/AppContext';
import { roleLabel } from '../lib/auth';
import { APP_VERSION } from '../lib/catalog';
import { formatRelative, getInitials, pluralize } from '../lib/format';
import { useTheme } from '../lib/theme';
import { BrandMark, Logo } from './Logo';

interface NavItem {
  key: PageKey;
  label: string;
  icon: LucideIcon;
}

const STAFF_NAV: NavItem[] = [
  { key: 'panel', label: 'Panel', icon: LayoutDashboard },
  { key: 'inventario', label: 'Inventario', icon: Package },
  { key: 'movimientos', label: 'Movimientos', icon: ArrowLeftRight },
  { key: 'historial', label: 'Historial', icon: HistoryIcon },
  { key: 'ajustes', label: 'Ajustes', icon: Settings },
];

const GUEST_NAV: NavItem[] = [
  { key: 'panel', label: 'Panel', icon: LayoutDashboard },
  { key: 'inventario', label: 'Inventario', icon: Package },
  { key: 'ajustes', label: 'Conexión', icon: Wifi },
];

const PAGE_TITLES: Record<PageKey, string> = {
  panel: 'Panel',
  inventario: 'Inventario',
  movimientos: 'Movimientos',
  historial: 'Historial',
  ajustes: 'Ajustes',
};

interface LayoutProps {
  page: PageKey;
  onNavigate: (page: PageKey) => void;
  children: ReactNode;
}

export function Layout({ page, onNavigate, children }: LayoutProps) {
  const {
    session,
    isAdmin,
    isWorker,
    isStaff,
    isGuest,
    online,
    syncing,
    reauthRequired,
    lastSyncAt,
    pendingCount,
    pendingDataCount,
    syncNow,
    logout,
    toast,
  } = useApp();
  const { theme, toggleTheme } = useTheme();
  /* En modo consulta solo cuentan los cambios de datos que impiden actualizar el catálogo;
     las actividades de auditoría pendientes son cosa del personal con sesión. */
  const pendingItems = isStaff ? pendingCount : pendingDataCount;

  const items = isStaff ? STAFF_NAV : GUEST_NAV;
  const title = page === 'ajustes' && isGuest ? 'Conexión' : PAGE_TITLES[page];
  const eyebrow = isAdmin ? 'Administración' : isWorker ? 'Operación' : 'Modo consulta';
  const staffSession = session && session.role !== 'guest' ? session : null;
  const staffName = staffSession?.name ?? '';
  const staffEmail = staffSession?.email ?? '';

  const relativeSync = lastSyncAt ? formatRelative(lastSyncAt) : '';
  const relativeLabel =
    relativeSync && !relativeSync.startsWith('hace') && relativeSync !== 'ayer' ? `el ${relativeSync}` : relativeSync;

  let syncTone: 'neutral' | 'success' | 'warning' | 'danger' | 'info' = 'neutral';
  let syncText = '';
  let SyncIcon: LucideIcon = Cloud;
  let syncSpinning = false;
  let syncTitle = '';

  if (syncing) {
    syncTone = 'info';
    syncText = 'Sincronizando…';
    SyncIcon = RefreshCw;
    syncSpinning = true;
    syncTitle = 'Sincronizando datos con el servidor';
  } else if (!online) {
    syncTone = pendingItems > 0 ? 'warning' : 'neutral';
    syncText =
      pendingItems > 0
        ? `Sin conexión · ${pendingItems} ${pluralize(pendingItems, 'pendiente', 'pendientes')}`
        : 'Sin conexión';
    SyncIcon = CloudOff;
    syncTitle = 'Sin conexión. Los datos se guardan en este dispositivo.';
  } else if (isStaff && reauthRequired) {
    syncTone = 'danger';
    syncText = 'Sesión vencida · Inicia sesión';
    SyncIcon = AlertTriangle;
    syncTitle = 'Tu sesión expiró. Toca para volver a iniciar sesión y sincronizar.';
  } else if (pendingItems > 0) {
    syncTone = 'warning';
    syncText = `${pendingItems} ${pluralize(pendingItems, 'cambio', 'cambios')} por enviar`;
    SyncIcon = RefreshCw;
    syncTitle = 'Hay cambios locales esperando sincronización. Toca para sincronizar ahora.';
  } else if (lastSyncAt) {
    syncTone = 'success';
    syncText = isGuest ? `Catálogo actualizado ${relativeLabel}` : `Sincronizado ${relativeLabel}`;
    SyncIcon = Cloud;
    syncTitle = 'Datos sincronizados. Toca para actualizar ahora.';
  } else {
    syncText = isGuest ? 'Catálogo sin actualizar' : 'Sin sincronizar';
    SyncIcon = Cloud;
    syncTitle = 'Toca para sincronizar con el servidor.';
  }

  const handleSyncClick = () => {
    if (syncing) return;
    if (isStaff && reauthRequired) {
      toast('info', 'Inicia sesión nuevamente con conexión. Tus cambios locales siguen guardados.');
      logout();
      return;
    }
    void syncNow();
  };

  const handleLogout = () => {
    if (staffSession) {
      toast('info', `Sesión de ${roleLabel(staffSession.role).toLowerCase()} cerrada.`);
    }
    logout();
  };

  const handleGuestToLogin = () => {
    logout();
  };

  return (
    <div className="app-shell">
      <aside className="sidebar only-desktop" aria-label="Barra lateral">
        <div className="sidebar-brand">
          <Logo light size={40} subtitle="Inventario inteligente" />
        </div>

        <p className="sidebar-section-label">{isStaff ? 'Gestión' : 'Consulta'}</p>
        <nav className="sidebar-nav" aria-label="Navegación principal">
          {items.map((item) => {
            const Icon = item.icon;
            const active = page === item.key;
            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${active ? 'is-active' : ''}`}
                onClick={() => onNavigate(item.key)}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={19} strokeWidth={2} />
                <span>{item.label}</span>
                {active && <span className="nav-active-dot" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />

        {isGuest && (
          <div className="sidebar-note">
            <Eye size={17} />
            <div>
              <strong>Modo consulta</strong>
              <span>Información de solo lectura. Las acciones están reservadas para administradores y trabajadores.</span>
            </div>
          </div>
        )}
        {isWorker && (
          <div className="sidebar-note">
            <ShieldCheck size={17} />
            <div>
              <strong>Cuenta de trabajador</strong>
              <span>Registra y anula movimientos. La gestión del catálogo y de usuarios es solo para administradores.</span>
            </div>
          </div>
        )}

        <div className="sidebar-account">
          <div className="sidebar-user">
            <span className="avatar">{staffSession ? getInitials(staffName) : <Eye size={18} />}</span>
            <div className="sidebar-user-copy">
              <strong>{staffSession ? staffName : 'Invitado'}</strong>
              <span>
                {staffSession ? `${roleLabel(staffSession.role)} · ${staffEmail}` : 'Vista de consulta'}
              </span>
            </div>
          </div>
          {isStaff ? (
            <button type="button" className="sidebar-action" onClick={handleLogout} title="Cerrar sesión" aria-label="Cerrar sesión">
              <LogOut size={18} />
            </button>
          ) : (
            <button
              type="button"
              className="sidebar-action"
              onClick={handleGuestToLogin}
              title="Iniciar sesión"
              aria-label="Iniciar sesión"
            >
              <LogIn size={18} />
            </button>
          )}
        </div>
        <p className="sidebar-version">Inventra v{APP_VERSION} · Offline-first</p>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <div className="topbar-brand-mobile only-mobile">
              <BrandMark size={31} />
              <span className="topbar-brand-name">
                Inventra<span className="brand-dot">.</span>
              </span>
            </div>
            <div className="topbar-heading only-desktop">
              <span className="topbar-eyebrow">{eyebrow}</span>
              <strong className="topbar-title">{title}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <button
              type="button"
              className={`sync-pill tone-${syncTone}`}
              onClick={handleSyncClick}
              title={syncTitle}
              aria-label={`${syncText}. ${syncTitle}`}
            >
              <SyncIcon size={16} className={syncSpinning ? 'spin' : undefined} />
              <span className="sync-pill-text">{syncText}</span>
            </button>
            <button
              type="button"
              className="icon-btn topbar-icon"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
              aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button
              type="button"
              className="icon-btn topbar-icon only-mobile"
              onClick={isStaff ? handleLogout : handleGuestToLogin}
              title={isStaff ? 'Cerrar sesión' : 'Iniciar sesión'}
              aria-label={isStaff ? 'Cerrar sesión' : 'Iniciar sesión'}
            >
              {isStaff ? <LogOut size={19} /> : <LogIn size={19} />}
            </button>
          </div>
        </header>

        <main className="content">
          <div className="content-inner">{children}</div>
        </main>
      </div>

      <nav className="bottom-nav only-mobile" aria-label="Navegación inferior">
        {items.map((item) => {
          const Icon = item.icon;
          const active = page === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className={`bottom-nav-item ${active ? 'is-active' : ''}`}
              onClick={() => onNavigate(item.key)}
              aria-current={active ? 'page' : undefined}
            >
              <span className="bottom-nav-icon">
                <Icon size={20} strokeWidth={2} />
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
