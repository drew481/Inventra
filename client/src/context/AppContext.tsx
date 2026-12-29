import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { AlertRow, Session, StaffSession, SyncResult } from '../types';
import {
  changeStaffPassword,
  isStaffSession,
  loginUser,
  readStoredSession,
  writeStoredSession,
} from '../lib/auth';
import { describeApiError, normalizeServerUrlInput } from '../lib/api';
import { CURRENCIES } from '../lib/catalog';
import { db, getCurrencyCode, getServerUrl, initDatabase, removeSetting, setSetting } from '../lib/db';
import { formatMoney as formatMoneyWithCurrency } from '../lib/format';
import { PendingChangesError, SessionExpiredError, syncAdmin, syncPublicCatalog } from '../lib/sync';

export type ToastKind = 'success' | 'error' | 'info' | 'warning';

export interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface AppContextValue {
  ready: boolean;
  initError: string | null;
  session: Session;
  isAdmin: boolean;
  isWorker: boolean;
  /** Administrador o trabajador con sesión iniciada (puede registrar y anular movimientos). */
  isStaff: boolean;
  isGuest: boolean;
  online: boolean;
  syncing: boolean;
  reauthRequired: boolean;
  lastSyncAt: string | null;
  currency: string;
  serverUrl: string;
  pendingCount: number;
  /** Cambios de producto/movimiento que bloquean la actualización del catálogo de consulta. */
  pendingDataCount: number;
  alerts: AlertRow[];
  toasts: ToastItem[];
  toast: (kind: ToastKind, message: string) => void;
  dismissToast: (id: number) => void;
  login: (email: string, password: string) => Promise<StaffSession>;
  enterGuest: () => void;
  logout: () => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  syncNow: (options?: { silent?: boolean }) => Promise<SyncResult | null>;
  saveServerUrl: (value: string) => Promise<boolean>;
  setCurrencyCode: (code: string) => Promise<void>;
  clearAlerts: () => Promise<void>;
  formatMoney: (value: number | string | null | undefined) => string;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp debe usarse dentro de AppProvider');
  return context;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [session, setSession] = useState<Session>(null);
  const [online, setOnline] = useState<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [syncing, setSyncing] = useState(false);
  const [reauthRequired, setReauthRequired] = useState(false);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [currency, setCurrency] = useState('USD');
  const [serverUrl, setServerUrl] = useState('');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const sessionRef = useRef<Session>(null);
  const onlineRef = useRef(online);
  const reauthRef = useRef(false);
  const syncInFlightRef = useRef<Promise<SyncResult | null> | null>(null);
  const syncQueuedRef = useRef(false);
  const syncNowRef = useRef<(options?: { silent?: boolean }) => Promise<SyncResult | null>>(async () => null);
  const mutationTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const onlineNow = online;

  const applySession = useCallback((next: Session) => {
    sessionRef.current = next;
    writeStoredSession(next);
    setSession(next);
  }, []);

  const markReauth = useCallback((value: boolean) => {
    reauthRef.current = value;
    setReauthRequired(value);
  }, []);

  /* ----------------------------- Toasts ----------------------------- */

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const toast = useCallback((kind: ToastKind, message: string) => {
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((current) => [...current.slice(-3), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, kind === 'error' ? 7000 : 4500);
  }, []);

  /* --------------------------- Inicialización ------------------------ */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initDatabase();
        const [storedSession, lastSync, storedCurrency, storedServerUrl] = await Promise.all([
          Promise.resolve(readStoredSession()),
          db.settings.get('lastSyncAt').then((row) => row?.value || null),
          getCurrencyCode(),
          getServerUrl(),
        ]);
        if (cancelled) return;
        sessionRef.current = storedSession;
        setSession(storedSession);
        setLastSyncAt(lastSync);
        setCurrency(storedCurrency);
        setServerUrl(storedServerUrl);
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
        onlineRef.current = isOnline;
        setOnline(isOnline);
        setReady(true);
      } catch (error) {
        if (!cancelled) {
          setInitError(describeApiError(error));
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ------------------------- Estado de conexión ---------------------- */

  useEffect(() => {
    const handleOnline = () => {
      onlineRef.current = true;
      setOnline(true);
    };
    const handleOffline = () => {
      onlineRef.current = false;
      setOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  /* ---------------------------- Sincronizar -------------------------- */

  const syncNow = useCallback(
    async (options?: { silent?: boolean }): Promise<SyncResult | null> => {
      const silent = options?.silent === true;
      const currentSession = sessionRef.current;
      if (!currentSession) return null;

      if (syncInFlightRef.current) {
        if (silent) {
          // Hay una sincronización en curso: al terminar se encadena otra para no perder
          // los cambios locales que ocurran mientras tanto.
          syncQueuedRef.current = true;
          return null;
        }
        return syncInFlightRef.current;
      }
      if (!onlineRef.current) {
        if (!silent) {
          toast(
            'info',
            'Sin conexión. Los cambios quedan guardados en este dispositivo y se enviarán cuando vuelvas a conectarte.',
          );
        }
        return null;
      }
      if (isStaffSession(currentSession) && reauthRef.current) {
        if (!silent) {
          toast('error', 'Inicia sesión nuevamente con conexión para poder sincronizar.');
        }
        return null;
      }

      const run = (async (): Promise<SyncResult | null> => {
        setSyncing(true);
        try {
          const result = isStaffSession(currentSession)
            ? await syncAdmin(currentSession)
            : await syncPublicCatalog();
          markReauth(false);
          setLastSyncAt(result.syncedAt);
          if (!silent) {
            const rejected =
              (result.pushed?.rejectedMovements ?? 0) + (result.pushed?.rejectedCancellations ?? 0);
            const kind: ToastKind = rejected > 0 ? 'warning' : 'success';
            toast(kind, result.message);
          }
          return result;
        } catch (error) {
          if (error instanceof SessionExpiredError) {
            const alreadyFlagged = reauthRef.current;
            markReauth(true);
            if (!silent || !alreadyFlagged) {
              toast('error', error.message);
            }
          } else if (error instanceof PendingChangesError) {
            if (!silent) toast('info', error.message);
          } else if (!silent) {
            toast('error', describeApiError(error));
          }
          return null;
        } finally {
          setSyncing(false);
          syncInFlightRef.current = null;
          if (syncQueuedRef.current) {
            syncQueuedRef.current = false;
            window.setTimeout(() => {
              void syncNowRef.current({ silent: true });
            }, 40);
          }
        }
      })();

      syncInFlightRef.current = run;
      return run;
    },
    [markReauth, toast],
  );

  useEffect(() => {
    syncNowRef.current = syncNow;
  }, [syncNow]);

  /* ------------------- Auto-sync al iniciar / reconectar ------------- */

  useEffect(() => {
    if (!ready || !session || !onlineNow) return;
    if (isStaffSession(session) && reauthRequired) return;
    const timer = window.setTimeout(() => {
      void syncNow({ silent: true });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [ready, session, onlineNow, reauthRequired, syncNow]);

  /* ----------------- Auto-sync tras cambios locales ------------------ */

  useEffect(() => {
    const handleMutation = () => {
      const currentSession = sessionRef.current;
      if (!currentSession || !onlineRef.current) return;
      if (isStaffSession(currentSession) && reauthRef.current) return;
      if (mutationTimerRef.current) window.clearTimeout(mutationTimerRef.current);
      mutationTimerRef.current = window.setTimeout(() => {
        mutationTimerRef.current = null;
        void syncNow({ silent: true });
      }, 1400);
    };
    window.addEventListener('inventra:mutated', handleMutation);
    return () => {
      window.removeEventListener('inventra:mutated', handleMutation);
      if (mutationTimerRef.current) window.clearTimeout(mutationTimerRef.current);
    };
  }, [syncNow]);

  /* --------------------- Actualización periódica --------------------- */

  useEffect(() => {
    if (!ready) return;
    const interval = window.setInterval(() => {
      if (!onlineRef.current || !sessionRef.current) return;
      if (isStaffSession(sessionRef.current) && reauthRef.current) return;
      if (document.visibilityState === 'hidden') return;
      void syncNow({ silent: true });
    }, 60000);
    return () => window.clearInterval(interval);
  }, [ready, syncNow]);

  /* ------------------------------ Acciones --------------------------- */

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await loginUser(email, password);
      markReauth(false);
      applySession(result);
      return result;
    },
    [applySession, markReauth],
  );

  const enterGuest = useCallback(() => {
    markReauth(false);
    applySession({ role: 'guest' });
  }, [applySession, markReauth]);

  const logout = useCallback(() => {
    if (mutationTimerRef.current) {
      window.clearTimeout(mutationTimerRef.current);
      mutationTimerRef.current = null;
    }
    markReauth(false);
    applySession(null);
  }, [applySession, markReauth]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const currentSession = sessionRef.current;
      if (!isStaffSession(currentSession) || currentSession.role !== 'admin') {
        throw new Error('Solo un administrador puede cambiar contraseñas.');
      }
      const updated = await changeStaffPassword(currentSession, currentPassword, newPassword);
      markReauth(false);
      applySession(updated);
    },
    [applySession, markReauth],
  );

  const saveServerUrl = useCallback(
    async (value: string) => {
      const normalized = normalizeServerUrlInput(value);
      const previous = await getServerUrl();
      const changed = normalized !== previous;
      await setSetting('serverUrl', normalized);
      if (changed) {
        await Promise.all([
          removeSetting('cursor'),
          removeSetting('serverEpoch'),
          removeSetting('publicTopProducts'),
          removeSetting('publicCatalogAt'),
        ]);
        await setSetting('forceReset', '1');
        await setSetting('lastSyncAt', '');
        setLastSyncAt(null);
        markReauth(false);
      }
      setServerUrl(normalized);
      return changed;
    },
    [markReauth],
  );

  const setCurrencyCode = useCallback(async (code: string) => {
    const valid = CURRENCIES.some((item) => item.code === code) ? code : 'USD';
    await setSetting('currency', valid);
    setCurrency(valid);
  }, []);

  const clearAlerts = useCallback(async () => {
    await db.alerts.clear();
  }, []);

  /* ------------------------ Consultas reactivas ---------------------- */

  const pendingProducts = useLiveQuery(() => db.products.filter((p) => p.pending === true).count(), [], 0);
  const pendingMovements = useLiveQuery(() => db.movements.filter((m) => m.pending === true).count(), [], 0);
  const pendingActivities = useLiveQuery(() => db.activities.filter((a) => a.pending === true).count(), [], 0);
  const alerts =
    useLiveQuery(() => db.alerts.orderBy('createdAt').reverse().toArray(), [], [] as AlertRow[]) ?? [];

  const pendingCount = (pendingProducts ?? 0) + (pendingMovements ?? 0) + (pendingActivities ?? 0);
  const pendingDataCount = (pendingProducts ?? 0) + (pendingMovements ?? 0);

  const formatMoney = useCallback(
    (value: number | string | null | undefined) => formatMoneyWithCurrency(value, currency),
    [currency],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      initError,
      session,
      isAdmin: session?.role === 'admin',
      isWorker: session?.role === 'worker',
      isStaff: session?.role === 'admin' || session?.role === 'worker',
      isGuest: session?.role === 'guest',
      online,
      syncing,
      reauthRequired,
      lastSyncAt,
      currency,
      serverUrl,
      pendingCount,
      pendingDataCount,
      alerts,
      toasts,
      toast,
      dismissToast,
      login,
      enterGuest,
      logout,
      changePassword,
      syncNow,
      saveServerUrl,
      setCurrencyCode,
      clearAlerts,
      formatMoney,
    }),
    [
      ready,
      initError,
      session,
      online,
      syncing,
      reauthRequired,
      lastSyncAt,
      currency,
      serverUrl,
      pendingCount,
      pendingDataCount,
      alerts,
      toasts,
      toast,
      dismissToast,
      login,
      enterGuest,
      logout,
      changePassword,
      syncNow,
      saveServerUrl,
      setCurrencyCode,
      clearAlerts,
      formatMoney,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
