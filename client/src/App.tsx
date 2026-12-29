import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type { PageKey, ProductPreset } from './types';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { ToastHost } from './components/ToastHost';
import { BrandMark } from './components/Logo';
import { Dashboard } from './views/Dashboard';
import { Inventory } from './views/Inventory';
import { Movements } from './views/Movements';
import { History } from './views/History';
import { Settings } from './views/Settings';
import { Welcome } from './views/Welcome';

const STAFF_PAGES: PageKey[] = ['panel', 'inventario', 'movimientos', 'historial', 'ajustes'];
const GUEST_PAGES: PageKey[] = ['panel', 'inventario', 'ajustes'];

function SplashScreen() {
  return (
    <div className="splash-screen">
      <div className="splash-brand">
        <BrandMark size={58} />
        <span className="splash-name">
          Inventra<span className="brand-dot">.</span>
        </span>
      </div>
      <div className="splash-loader">
        <Loader2 size={20} className="spin" />
        <span>Preparando tu inventario…</span>
      </div>
    </div>
  );
}

function ErrorScreen({ message }: { message: string }) {
  return (
    <div className="splash-screen">
      <div className="error-card">
        <span className="error-card-icon">
          <AlertTriangle size={28} />
        </span>
        <h1>No se pudo abrir el almacenamiento local</h1>
        <p>{message}</p>
        <p className="error-card-hint">
          Inventra necesita el almacenamiento local del navegador (IndexedDB). Verifica que no estés en una ventana
          privada con el almacenamiento bloqueado y vuelve a intentarlo.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          <RefreshCw size={17} /> Reintentar
        </button>
      </div>
    </div>
  );
}

function AppContent() {
  const { ready, initError, session, isStaff } = useApp();
  const [page, setPage] = useState<PageKey>('panel');
  const [inventoryPreset, setInventoryPreset] = useState<ProductPreset | null>(null);
  const [movementProductId, setMovementProductId] = useState<string | null>(null);

  /* Al cambiar de rol (administrador ↔ trabajador ↔ consulta) o cerrar sesión, volver siempre al panel. */
  const role = session?.role ?? 'none';
  useEffect(() => {
    setPage('panel');
    setInventoryPreset(null);
    setMovementProductId(null);
  }, [role]);

  useEffect(() => {
    if (!session) return;
    const allowed = isStaff ? STAFF_PAGES : GUEST_PAGES;
    if (!allowed.includes(page)) setPage('panel');
  }, [session, isStaff, page]);

  if (!ready) return <SplashScreen />;
  if (initError) return <ErrorScreen message={initError} />;

  if (!session) {
    return (
      <>
        <Welcome />
        <ToastHost />
      </>
    );
  }

  const navigate = (next: PageKey, params?: ProductPreset) => {
    const allowed = isStaff ? STAFF_PAGES : GUEST_PAGES;
    const target = allowed.includes(next) ? next : 'panel';
    if (target === 'inventario' && params) setInventoryPreset(params);
    if (target === 'movimientos' && params?.productId) setMovementProductId(params.productId);
    setPage(target);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  return (
    <>
      <Layout page={page} onNavigate={(next) => navigate(next)}>
        {page === 'panel' && <Dashboard onNavigate={navigate} />}
        {page === 'inventario' && (
          <Inventory
            preset={inventoryPreset}
            onPresetHandled={() => setInventoryPreset(null)}
            onRegisterMovement={(productId) => navigate('movimientos', { productId })}
          />
        )}
        {page === 'movimientos' && isStaff && (
          <Movements
            presetProductId={movementProductId}
            onPresetHandled={() => setMovementProductId(null)}
            onNavigate={navigate}
          />
        )}
        {page === 'historial' && isStaff && <History />}
        {page === 'ajustes' && <Settings />}
      </Layout>
      <ToastHost />
    </>
  );
}

export default function App() {
  return (
    <AppProvider>
      <AppContent />
    </AppProvider>
  );
}
