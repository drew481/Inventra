import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertCircle,
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Cloud,
  CloudOff,
  Coins,
  Database,
  Eye,
  Globe,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Moon,
  Palette,
  QrCode,
  RefreshCw,
  ScanLine,
  Server,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { AlertRow, UserAccount } from '../types';
import { useApp } from '../context/AppContext';
import { apiRequest, describeApiError, normalizeServerUrlInput } from '../lib/api';
import { roleLabel } from '../lib/auth';
import { APP_VERSION, CURRENCIES } from '../lib/catalog';
import { db } from '../lib/db';
import { formatDateTime, formatRelative, getInitials, normalizeEmail, pluralize } from '../lib/format';
import { useTheme } from '../lib/theme';
import { changeUserPassword, createWorkerAccount, deleteWorkerAccount, fetchUserAccounts } from '../lib/users';
import { Modal } from '../components/Modal';
import { PasswordInput } from '../components/PasswordInput';
import { QrScannerModal, ServerQrCard } from '../components/ServerQr';

interface StatusMessage {
  kind: 'ok' | 'error' | 'info';
  message: string;
}

export function Settings() {
  const { isStaff } = useApp();
  return isStaff ? <StaffSettings /> : <StaffGuestSettings />;
}

/* ------------------------------------------------------------------ */
/* Administrador y trabajador                                           */
/* ------------------------------------------------------------------ */

function StaffSettings() {
  const {
    session,
    isAdmin,
    online,
    syncing,
    reauthRequired,
    lastSyncAt,
    serverUrl,
    currency,
    pendingCount,
    alerts,
    syncNow,
    saveServerUrl,
    setCurrencyCode,
    clearAlerts,
    changePassword,
    logout,
    toast,
  } = useApp();
  const { theme, setTheme } = useTheme();

  const [serverInput, setServerInput] = useState(serverUrl);
  const [testing, setTesting] = useState(false);
  const [savingServer, setSavingServer] = useState(false);
  const [serverStatus, setServerStatus] = useState<StatusMessage | null>(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordOk, setPasswordOk] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const [users, setUsers] = useState<UserAccount[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [userFormError, setUserFormError] = useState<string | null>(null);
  const [creatingUser, setCreatingUser] = useState(false);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<UserAccount | null>(null);
  const [resetPassword, setResetPassword] = useState({ next: '', confirm: '' });
  const [resetPasswordError, setResetPasswordError] = useState<string | null>(null);
  const [resettingPassword, setResettingPassword] = useState(false);

  const pendingProducts = useLiveQuery(() => db.products.filter((p) => p.pending === true).count(), [], 0) ?? 0;
  const pendingMovements = useLiveQuery(() => db.movements.filter((m) => m.pending === true).count(), [], 0) ?? 0;
  const pendingActivities = useLiveQuery(() => db.activities.filter((a) => a.pending === true).count(), [], 0) ?? 0;
  const productCount = useLiveQuery(() => db.products.count(), [], 0) ?? 0;
  const movementCount = useLiveQuery(() => db.movements.count(), [], 0) ?? 0;

  const staffSession = session && session.role !== 'guest' ? session : null;
  const token = staffSession?.token ?? '';
  const roleText = staffSession ? roleLabel(staffSession.role) : 'personal';
  const normalizedInput = normalizeServerUrlInput(serverInput);
  const serverChanged = normalizedInput !== serverUrl;

  useEffect(() => {
    if (serverInput === serverUrl) return;
    // Si el servidor cambia desde otro lugar (p. ej. inicio de sesión), reflejarlo.
    setServerInput(serverUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin || !staffSession?.token) return;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const list = await fetchUserAccounts(staffSession);
      setUsers(list);
    } catch (error) {
      setUsersError(describeApiError(error));
    } finally {
      setUsersLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, token]);

  useEffect(() => {
    if (!isAdmin || !online || !token) return;
    void loadUsers();
  }, [isAdmin, online, token, loadUsers]);

  const handleTestServer = async () => {
    if (testing) return;
    setTesting(true);
    setServerStatus(null);
    try {
      const health = await apiRequest<{ status: string; version: string; demoMode: boolean; productCount: number }>(
        serverInput,
        '/health',
        { timeoutMs: 8000 },
      );
      setServerStatus({
        kind: 'ok',
        message: `Conexión correcta con el servidor Inventra v${health.version}. Productos en el servidor: ${health.productCount}.`,
      });
    } catch (error) {
      setServerStatus({ kind: 'error', message: describeApiError(error) });
    } finally {
      setTesting(false);
    }
  };

  const handleSaveServer = async () => {
    if (savingServer) return;
    setSavingServer(true);
    setServerStatus(null);
    try {
      const changed = await saveServerUrl(serverInput);
      setServerInput(normalizedInput);
      if (changed) {
        toast(
          'info',
          normalizedInput === ''
            ? 'Servidor restablecido al mismo origen. La próxima sincronización descargará el catálogo completo.'
            : 'Dirección del servidor guardada. La próxima sincronización descargará el catálogo de ese servidor.',
        );
      }
      await syncNow();
    } catch (error) {
      setServerStatus({ kind: 'error', message: describeApiError(error) });
    } finally {
      setSavingServer(false);
    }
  };

  const handleQrDetected = async (detectedUrl: string) => {
    setQrScanOpen(false);
    setServerStatus(null);
    try {
      const changed = await saveServerUrl(detectedUrl);
      setServerInput(detectedUrl);
      toast(
        'success',
        changed
          ? `Servidor configurado desde el código QR: ${detectedUrl}. Sincronizando…`
          : `El código QR apunta al servidor actual (${detectedUrl}). Sincronizando…`,
      );
      await syncNow();
    } catch (error) {
      setServerStatus({ kind: 'error', message: describeApiError(error) });
    }
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changingPassword) return;
    setPasswordError(null);
    setPasswordOk(null);

    if (!currentPassword) {
      setPasswordError('Ingresa tu contraseña actual.');
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('La nueva contraseña debe incluir al menos una letra y un número.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('La nueva contraseña debe ser diferente a la actual.');
      return;
    }

    setChangingPassword(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      const message = 'Contraseña actualizada. Úsala en tu próximo inicio de sesión.';
      setPasswordOk(message);
      toast('success', message);
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleClearAlerts = async () => {
    if (alerts.length === 0) return;
    await clearAlerts();
    toast('info', 'Alertas de sincronización descartadas.');
  };

  const handleCurrency = async (code: string) => {
    await setCurrencyCode(code);
    toast('info', `Moneda de visualización: ${code}.`);
  };

  const handleLogout = () => {
    toast('info', `Sesión de ${roleText.toLowerCase()} cerrada.`);
    logout();
  };

  const handleCreateUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingUser || !staffSession) return;
    setUserFormError(null);
    const name = userForm.name.trim();
    const email = normalizeEmail(userForm.email);
    if (name.length < 2) {
      setUserFormError('Ingresa el nombre del trabajador.');
      return;
    }
    if (name.length > 120) {
      setUserFormError('El nombre no puede superar los 120 caracteres.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
      setUserFormError('Ingresa un correo electrónico válido.');
      return;
    }
    if (userForm.password.length < 8 || userForm.password.length > 72) {
      setUserFormError('La contraseña debe tener entre 8 y 72 caracteres.');
      return;
    }
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(userForm.password) || !/\d/.test(userForm.password)) {
      setUserFormError('La contraseña debe incluir al menos una letra y un número.');
      return;
    }
    if (userForm.password !== userForm.confirm) {
      setUserFormError('La confirmación no coincide con la contraseña.');
      return;
    }

    setCreatingUser(true);
    try {
      const created = await createWorkerAccount(staffSession, {
        name,
        email,
        password: userForm.password,
      });
      setUserForm({ name: '', email: '', password: '', confirm: '' });
      toast('success', `Cuenta de trabajador creada: ${created.name}.`);
      await loadUsers();
    } catch (error) {
      setUserFormError(describeApiError(error));
    } finally {
      setCreatingUser(false);
    }
  };

  const openPasswordModal = (user: UserAccount) => {
    setConfirmingDeleteId(null);
    setPasswordTarget(user);
    setResetPassword({ next: '', confirm: '' });
    setResetPasswordError(null);
  };

  const closePasswordModal = () => {
    if (resettingPassword) return;
    setPasswordTarget(null);
    setResetPassword({ next: '', confirm: '' });
    setResetPasswordError(null);
  };

  const handleResetPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (resettingPassword || !staffSession || !passwordTarget) return;
    setResetPasswordError(null);
    const next = resetPassword.next;
    if (next.length < 8 || next.length > 72) {
      setResetPasswordError('La nueva contraseña debe tener entre 8 y 72 caracteres.');
      return;
    }
    if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(next) || !/\d/.test(next)) {
      setResetPasswordError('La nueva contraseña debe incluir al menos una letra y un número.');
      return;
    }
    if (next !== next.trim()) {
      setResetPasswordError('La contraseña no puede empezar ni terminar con espacios.');
      return;
    }
    if (next !== resetPassword.confirm) {
      setResetPasswordError('La confirmación no coincide con la nueva contraseña.');
      return;
    }

    setResettingPassword(true);
    try {
      await changeUserPassword(staffSession, passwordTarget, next);
      const name = passwordTarget.name;
      setPasswordTarget(null);
      setResetPassword({ next: '', confirm: '' });
      toast('success', `Contraseña actualizada para ${name}.`);
    } catch (error) {
      setResetPasswordError(describeApiError(error));
    } finally {
      setResettingPassword(false);
    }
  };

  const handleDeleteUser = async (user: UserAccount) => {
    if (!staffSession || deletingId) return;
    setUsersError(null);
    setDeletingId(user.id);
    try {
      await deleteWorkerAccount(staffSession, user);
      setConfirmingDeleteId(null);
      toast('success', `Cuenta de trabajador eliminada: ${user.name}.`);
      await loadUsers();
    } catch (error) {
      setUsersError(describeApiError(error));
    } finally {
      setDeletingId(null);
    }
  };

  const canManageUsers = isAdmin && Boolean(token);

  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Configuración</p>
          <h2>Ajustes</h2>
          <p className="page-subtitle">
            Conexión, sincronización, seguridad y apariencia de tu espacio de inventario.
          </p>
        </div>
      </div>

      {reauthRequired && (
        <div className="reauth-banner" role="alert">
          <span className="reauth-icon">
            <AlertTriangle size={20} />
          </span>
          <div>
            <strong>Tu sesión expiró</strong>
            <p>
              Por seguridad debes iniciar sesión de nuevo con conexión para sincronizar. Tus cambios locales
              siguen guardados en este dispositivo.
            </p>
          </div>
          <button type="button" className="btn btn-danger btn-sm" onClick={handleLogout}>
            <LogIn size={16} /> Volver a iniciar sesión
          </button>
        </div>
      )}

      <div className="settings-layout">
        <div className="settings-main">
          {/* Conexión y sincronización */}
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-info">
                <Server size={20} />
              </span>
              <div>
                <h3>Conexión y sincronización</h3>
                <p>Dirección del servidor de tu empresa y estado del envío de cambios.</p>
              </div>
              <span className={`conn-pill ${online ? 'is-online' : 'is-offline'}`}>
                {online ? <Wifi size={14} /> : <WifiOff size={14} />}
                {online ? 'En línea' : 'Sin conexión'}
              </span>
            </header>

            <div className="settings-card-body">
              <div className="field">
                <label htmlFor="settings-server-url">Dirección del servidor</label>
                <div className="server-input-row">
                  <input
                    id="settings-server-url"
                    className="input"
                    value={serverInput}
                    onChange={(event) => {
                      setServerInput(event.target.value);
                      setServerStatus(null);
                    }}
                    placeholder="Vacío = mismo servidor de la app (ej. http://192.168.1.50:3001 en el APK)"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleTestServer}
                    disabled={testing || savingServer}
                  >
                    {testing ? <Loader2 size={16} className="spin" /> : <Wifi size={16} />}
                    {testing ? 'Probando…' : 'Probar'}
                  </button>
                </div>
                <small className="field-hint">
                  En el APK Android escribe la IP de tu PC con el puerto, por ejemplo <code>http://192.168.1.50:3001</code>,
                  o escanea el código QR de la sección «Conectar celulares por QR». En la PWA servida por el propio
                  servidor puedes dejarlo vacío.
                </small>
              </div>

              {serverChanged && (
                <div className="inline-status is-warning" role="status">
                  <AlertTriangle size={16} />
                  <span>
                    La dirección cambió respecto a la guardada. Al guardar, la próxima sincronización descargará el
                    catálogo completo del nuevo servidor.
                  </span>
                </div>
              )}

              {serverStatus && (
                <div className={`inline-status ${serverStatus.kind === 'ok' ? 'is-ok' : 'is-error'}`} role="status">
                  {serverStatus.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{serverStatus.message}</span>
                </div>
              )}

              <div className="settings-actions-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleSaveServer}
                  disabled={savingServer || syncing || !serverChanged}
                >
                  {savingServer ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                  {savingServer ? 'Guardando…' : 'Guardar dirección y sincronizar'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setQrScanOpen(true)}
                  disabled={savingServer}
                >
                  <ScanLine size={16} /> Escanear QR
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void syncNow()}
                  disabled={syncing || savingServer}
                >
                  <RefreshCw size={16} className={syncing ? 'spin' : undefined} />
                  {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
                </button>
              </div>

              <div className="stat-tiles">
                <div className="stat-tile">
                  <span className="stat-tile-icon tone-warning">
                    <CloudOff size={18} />
                  </span>
                  <div>
                    <span>Cambios por enviar</span>
                    <strong>{pendingCount}</strong>
                    <small>
                      {pendingProducts} {pluralize(pendingProducts, 'producto', 'productos')} · {pendingMovements}{' '}
                      {pluralize(pendingMovements, 'movimiento', 'movimientos')} · {pendingActivities}{' '}
                      {pluralize(pendingActivities, 'actividad', 'actividades')}
                    </small>
                  </div>
                </div>
                <div className="stat-tile">
                  <span className="stat-tile-icon tone-info">
                    <Cloud size={18} />
                  </span>
                  <div>
                    <span>Última sincronización</span>
                    <strong className="stat-tile-date">{lastSyncAt ? formatRelative(lastSyncAt) : 'Nunca'}</strong>
                    <small>{lastSyncAt ? formatDateTime(lastSyncAt) : 'Aún sin sincronizar'}</small>
                  </div>
                </div>
                <div className="stat-tile">
                  <span className="stat-tile-icon tone-success">
                    <Database size={18} />
                  </span>
                  <div>
                    <span>Datos en este dispositivo</span>
                    <strong>
                      {productCount} {pluralize(productCount, 'producto', 'productos')}
                    </strong>
                    <small>
                      {movementCount} {pluralize(movementCount, 'movimiento', 'movimientos')} guardados localmente
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* QR para celulares */}
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-info">
                <QrCode size={20} />
              </span>
              <div>
                <h3>Conectar celulares por QR</h3>
                <p>Muestra este código en la PC y escanéalo desde el celular para configurar la dirección del servidor.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <ServerQrCard serverUrl={serverUrl} onScan={() => setQrScanOpen(true)} />
            </div>
          </section>

          {/* Usuarios (solo administradores) */}
          {isAdmin && (
            <section className="card settings-card">
              <header className="settings-card-head">
                <span className="settings-icon tone-brand">
                  <Users size={20} />
                </span>
                <div>
                  <h3>Usuarios y trabajadores</h3>
                  <p>
                    Crea o elimina cuentas de trabajadores para que registren movimientos con su propio correo. Las
                    cuentas de administrador están protegidas.
                  </p>
                </div>
                {canManageUsers && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void loadUsers()}
                    disabled={usersLoading || !online}
                  >
                    <RefreshCw size={15} className={usersLoading ? 'spin' : undefined} /> Actualizar
                  </button>
                )}
              </header>
              <div className="settings-card-body">
                {!online ? (
                  <div className="inline-status is-warning">
                    <WifiOff size={16} />
                    <span>Necesitas conexión con el servidor para gestionar las cuentas de trabajadores.</span>
                  </div>
                ) : !canManageUsers ? (
                  <div className="inline-status is-warning">
                    <AlertTriangle size={16} />
                    <span>Inicia sesión nuevamente con conexión para gestionar las cuentas de trabajadores.</span>
                  </div>
                ) : (
                  <>
                    <form className="worker-form" onSubmit={handleCreateUser} noValidate>
                      <div className="field">
                        <label htmlFor="user-name">Nombre del trabajador *</label>
                        <input
                          id="user-name"
                          className="input"
                          value={userForm.name}
                          onChange={(event) => {
                            setUserForm((current) => ({ ...current, name: event.target.value }));
                            setUserFormError(null);
                          }}
                          placeholder="Ej. María López"
                          maxLength={120}
                          autoComplete="off"
                          disabled={creatingUser}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="user-email">Correo electrónico *</label>
                        <input
                          id="user-email"
                          className="input"
                          type="email"
                          inputMode="email"
                          value={userForm.email}
                          onChange={(event) => {
                            setUserForm((current) => ({ ...current, email: event.target.value }));
                            setUserFormError(null);
                          }}
                          placeholder="trabajador@tuempresa.com"
                          maxLength={160}
                          autoComplete="off"
                          spellCheck={false}
                          disabled={creatingUser}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="user-password">Contraseña inicial *</label>
                        <PasswordInput
                          id="user-password"
                          icon={<Lock size={17} />}
                          autoComplete="new-password"
                          placeholder="Mínimo 8 caracteres"
                          value={userForm.password}
                          onChange={(event) => {
                            setUserForm((current) => ({ ...current, password: event.target.value }));
                            setUserFormError(null);
                          }}
                          disabled={creatingUser}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="user-password-confirm">Confirmar contraseña *</label>
                        <PasswordInput
                          id="user-password-confirm"
                          icon={<ShieldCheck size={17} />}
                          autoComplete="new-password"
                          placeholder="Repite la contraseña"
                          value={userForm.confirm}
                          onChange={(event) => {
                            setUserForm((current) => ({ ...current, confirm: event.target.value }));
                            setUserFormError(null);
                          }}
                          disabled={creatingUser}
                        />
                      </div>
                      <div className="worker-form-actions">
                        <small className="field-hint">
                          Usa al menos 8 caracteres, con letras y números. Solo el administrador puede crear cuentas
                          y cambiar contraseñas.
                        </small>
                        <button type="submit" className="btn btn-primary" disabled={creatingUser}>
                          {creatingUser ? <Loader2 size={16} className="spin" /> : <UserPlus size={16} />}
                          {creatingUser ? 'Creando…' : 'Crear trabajador'}
                        </button>
                      </div>
                      {userFormError && (
                        <div className="form-error worker-form-error" role="alert">
                          <AlertCircle size={18} />
                          <span>{userFormError}</span>
                        </div>
                      )}
                    </form>

                    {usersError && (
                      <div className="inline-status is-error" role="alert">
                        <AlertCircle size={16} />
                        <span>{usersError}</span>
                      </div>
                    )}

                    {usersLoading && users.length === 0 ? (
                      <div className="mini-empty compact">
                        <span className="mini-empty-icon tone-neutral">
                          <Loader2 size={22} className="spin" />
                        </span>
                        <strong>Cargando usuarios…</strong>
                      </div>
                    ) : users.length === 0 ? (
                      <p className="side-note">
                        <Info size={15} />
                        Todavía no hay cuentas para mostrar.
                      </p>
                    ) : (
                      <ul className="users-list" aria-label="Cuentas de usuario">
                        {users.map((user) => {
                          const isSelf = normalizeEmail(user.email) === normalizeEmail(staffSession?.email ?? '');
                          return (
                            <li className="user-row" key={user.id}>
                              <span className={`user-avatar ${user.role === 'admin' ? 'is-admin' : ''}`}>
                                {getInitials(user.name)}
                              </span>
                              <div className="user-row-info">
                                <strong>
                                  {user.name}
                                  {isSelf && <span className="tag tag-unit">Tú</span>}
                                </strong>
                                <span>{user.email}</span>
                              </div>
                              <span className={`tag ${user.role === 'admin' ? 'tag-sale' : 'tag-purpose'}`}>
                                {roleLabel(user.role)}
                              </span>
                              {user.role === 'worker' ? (
                                confirmingDeleteId === user.id ? (
                                  <div className="user-row-confirm" role="group" aria-label={`Confirmar eliminación de ${user.name}`}>
                                    <button
                                      type="button"
                                      className="btn btn-danger btn-sm"
                                      onClick={() => void handleDeleteUser(user)}
                                      disabled={deletingId === user.id}
                                    >
                                      {deletingId === user.id ? (
                                        <Loader2 size={15} className="spin" />
                                      ) : (
                                        <UserMinus size={15} />
                                      )}
                                      {deletingId === user.id ? 'Eliminando…' : 'Sí, eliminar'}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => setConfirmingDeleteId(null)}
                                      disabled={deletingId === user.id}
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                ) : (
                                  <div className="user-row-actions">
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() => openPasswordModal(user)}
                                      disabled={deletingId !== null}
                                      title={`Cambiar la contraseña de ${user.name}`}
                                    >
                                      <KeyRound size={15} /> Contraseña
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-ghost-danger btn-sm"
                                      onClick={() => {
                                        setPasswordTarget(null);
                                        setConfirmingDeleteId(user.id);
                                      }}
                                      disabled={deletingId !== null}
                                      title={`Eliminar la cuenta de ${user.name}`}
                                    >
                                      <UserMinus size={15} /> Eliminar
                                    </button>
                                  </div>
                                )
                              ) : (
                                <span className="user-protected" title="Las cuentas de administrador no se pueden eliminar">
                                  <Lock size={13} /> Protegida
                                </span>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          {/* Alertas */}
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-warning">
                <BellRing size={20} />
              </span>
              <div>
                <h3>Alertas de sincronización</h3>
                <p>
                  Conflictos detectados por el servidor: movimientos o anulaciones rechazados por stock insuficiente o
                  productos archivados.
                </p>
              </div>
              {alerts.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleClearAlerts}>
                  <Trash2 size={15} /> Descartar
                </button>
              )}
            </header>
            <div className="settings-card-body">
              {alerts.length === 0 ? (
                <div className="mini-empty compact">
                  <span className="mini-empty-icon tone-success">
                    <CheckCircle2 size={22} />
                  </span>
                  <strong>Sin alertas</strong>
                  <p>No hay conflictos de sincronización pendientes de revisar.</p>
                </div>
              ) : (
                <ul className="alerts-list">
                  {alerts.map((alert: AlertRow) => (
                    <li key={alert.id ?? `${alert.createdAt}-${alert.message}`} className="alert-item">
                      <span className="alert-item-icon">
                        <AlertTriangle size={17} />
                      </span>
                      <div>
                        <p>{alert.message}</p>
                        <span>
                          {formatDateTime(alert.createdAt)}
                          {alert.code ? ` · ${alert.code}` : ''}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Seguridad (solo administrador) */}
          {isAdmin && (
            <section className="card settings-card">
              <header className="settings-card-head">
                <span className="settings-icon tone-danger">
                  <KeyRound size={20} />
                </span>
                <div>
                  <h3>Seguridad de la cuenta</h3>
                  <p>
                    Cambia tu contraseña de administrador. Las contraseñas de los trabajadores se restablecen desde
                    «Usuarios y trabajadores».
                  </p>
                </div>
              </header>
              <div className="settings-card-body">
                {!online ? (
                  <div className="inline-status is-warning">
                    <WifiOff size={16} />
                    <span>Necesitas conexión con el servidor para cambiar la contraseña.</span>
                  </div>
                ) : reauthRequired || !token ? (
                  <div className="inline-status is-warning">
                    <AlertTriangle size={16} />
                    <span>Inicia sesión nuevamente con conexión para poder cambiar la contraseña.</span>
                  </div>
                ) : null}

                <form className="password-form" onSubmit={handlePasswordSubmit} noValidate>
                  <div className="field">
                    <label htmlFor="pw-current">Contraseña actual</label>
                    <PasswordInput
                      id="pw-current"
                      icon={<Lock size={17} />}
                      autoComplete="current-password"
                      placeholder="Tu contraseña actual"
                      value={currentPassword}
                      onChange={(event) => setCurrentPassword(event.target.value)}
                      disabled={changingPassword}
                    />
                  </div>
                  <div className="password-grid">
                    <div className="field">
                      <label htmlFor="pw-new">Nueva contraseña</label>
                      <PasswordInput
                        id="pw-new"
                        icon={<KeyRound size={17} />}
                        autoComplete="new-password"
                        placeholder="Mínimo 8 caracteres"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        disabled={changingPassword}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="pw-confirm">Confirmar nueva contraseña</label>
                      <PasswordInput
                        id="pw-confirm"
                        icon={<ShieldCheck size={17} />}
                        autoComplete="new-password"
                        placeholder="Repite la nueva contraseña"
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        disabled={changingPassword}
                      />
                    </div>
                  </div>
                  <small className="field-hint">
                    Usa al menos 8 caracteres, con letras y números. Evita reutilizar la contraseña inicial de demostración.
                  </small>

                  {passwordError && (
                    <div className="form-error" role="alert">
                      <AlertCircle size={18} />
                      <span>{passwordError}</span>
                    </div>
                  )}
                  {passwordOk && (
                    <div className="form-success" role="status">
                      <CheckCircle2 size={18} />
                      <span>{passwordOk}</span>
                    </div>
                  )}

                  <div className="settings-actions-row">
                    <button type="submit" className="btn btn-primary" disabled={changingPassword}>
                      {changingPassword ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
                      {changingPassword ? 'Actualizando…' : 'Actualizar contraseña'}
                    </button>
                  </div>
                </form>
              </div>
            </section>
          )}
        </div>

        <aside className="settings-side">
          {/* Apariencia */}
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-violet">
                <Palette size={20} />
              </span>
              <div>
                <h3>Apariencia y moneda</h3>
                <p>Preferencias de este dispositivo.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <div className="field">
                <label>Tema</label>
                <div className="theme-toggle" role="group" aria-label="Tema de la aplicación">
                  <button
                    type="button"
                    className={`theme-option ${theme === 'light' ? 'is-active' : ''}`}
                    onClick={() => setTheme('light')}
                    aria-pressed={theme === 'light'}
                  >
                    <Sun size={17} /> Claro
                  </button>
                  <button
                    type="button"
                    className={`theme-option ${theme === 'dark' ? 'is-active' : ''}`}
                    onClick={() => setTheme('dark')}
                    aria-pressed={theme === 'dark'}
                  >
                    <Moon size={17} /> Oscuro
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="settings-currency">
                  <Coins size={13} /> Moneda de visualización
                </label>
                <select
                  id="settings-currency"
                  className="input"
                  value={currency}
                  onChange={(event) => void handleCurrency(event.target.value)}
                >
                  {CURRENCIES.map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <small className="field-hint">
                  Solo cambia cómo se muestran los precios en este dispositivo. Los valores no se convierten.
                </small>
              </div>
            </div>
          </section>

          {/* Sesión */}
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-brand">
                <ShieldCheck size={20} />
              </span>
              <div>
                <h3>Sesión activa</h3>
                <p>Cuenta de {roleText.toLowerCase()} en este dispositivo.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <div className="session-box">
                <div>
                  <strong>{staffSession?.name ?? roleText}</strong>
                  <span>{staffSession?.email ?? '—'}</span>
                </div>
                <span className={`auth-mode-pill ${staffSession?.authMode === 'online' ? 'is-online' : 'is-offline'}`}>
                  {staffSession?.authMode === 'online' ? 'Verificado en línea' : 'Sesión local sin conexión'}
                </span>
              </div>
              {staffSession?.authMode === 'offline' && (
                <p className="side-note">
                  <Info size={15} />
                  Iniciaste sesión sin conexión. Para enviar cambios necesitas conexión; si tu sesión expiró, vuelve a
                  iniciar sesión con internet.
                </p>
              )}
              <button type="button" className="btn btn-danger-soft btn-block" onClick={handleLogout}>
                <LogOut size={17} /> Cerrar sesión
              </button>
            </div>
          </section>

          <div className="about-strip">
            <span>Inventra v{APP_VERSION}</span>
            <span>Offline-first · PWA + Android</span>
          </div>
        </aside>
      </div>

      {qrScanOpen && (
        <QrScannerModal onClose={() => setQrScanOpen(false)} onDetected={(url) => void handleQrDetected(url)} />
      )}

      {passwordTarget && (
        <Modal
          title="Cambiar contraseña del trabajador"
          subtitle={`${passwordTarget.name} · ${passwordTarget.email}`}
          icon={<KeyRound size={20} />}
          onClose={closePasswordModal}
          size="sm"
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={closePasswordModal}
                disabled={resettingPassword}
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="reset-worker-password-form"
                className="btn btn-primary"
                disabled={resettingPassword}
              >
                {resettingPassword ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
                {resettingPassword ? 'Actualizando…' : 'Actualizar contraseña'}
              </button>
            </>
          }
        >
          <form id="reset-worker-password-form" className="cancel-form" onSubmit={handleResetPassword} noValidate>
            <div className="field">
              <label htmlFor="reset-password-new">Nueva contraseña</label>
              <PasswordInput
                id="reset-password-new"
                icon={<Lock size={17} />}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                value={resetPassword.next}
                onChange={(event) => {
                  setResetPassword((current) => ({ ...current, next: event.target.value }));
                  setResetPasswordError(null);
                }}
                disabled={resettingPassword}
              />
            </div>
            <div className="field">
              <label htmlFor="reset-password-confirm">Confirmar nueva contraseña</label>
              <PasswordInput
                id="reset-password-confirm"
                icon={<ShieldCheck size={17} />}
                autoComplete="new-password"
                placeholder="Repite la nueva contraseña"
                value={resetPassword.confirm}
                onChange={(event) => {
                  setResetPassword((current) => ({ ...current, confirm: event.target.value }));
                  setResetPasswordError(null);
                }}
                disabled={resettingPassword}
              />
            </div>
            <small className="field-hint">
              Usa al menos 8 caracteres, con letras y números. El trabajador deberá iniciar sesión de nuevo con la nueva
              contraseña; su sesión actual se cerrará.
            </small>
            {resetPasswordError && (
              <div className="form-error" role="alert">
                <AlertCircle size={18} />
                <span>{resetPasswordError}</span>
              </div>
            )}
          </form>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Invitado / consulta                                                 */
/* ------------------------------------------------------------------ */

function StaffGuestSettings() {
  const {
    online,
    syncing,
    lastSyncAt,
    serverUrl,
    saveServerUrl,
    syncNow,
    logout,
    pendingDataCount,
    toast,
  } = useApp();
  const { theme, toggleTheme } = useTheme();

  const [serverInput, setServerInput] = useState(serverUrl);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);
  const [qrScanOpen, setQrScanOpen] = useState(false);

  const activeProducts = useLiveQuery(() => db.products.filter((p) => p.active === true).count(), [], 0) ?? 0;
  const catalogAtRow = useLiveQuery(() => db.settings.get('publicCatalogAt'), [], undefined);
  const catalogAt = catalogAtRow?.value || lastSyncAt;

  useEffect(() => {
    if (serverInput === serverUrl) return;
    setServerInput(serverUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverUrl]);

  const normalizedInput = normalizeServerUrlInput(serverInput);
  const serverChanged = normalizedInput !== serverUrl;

  const handleTest = async () => {
    if (testing) return;
    setTesting(true);
    setStatus(null);
    try {
      const health = await apiRequest<{ version: string; productCount: number }>(serverInput, '/health', {
        timeoutMs: 8000,
      });
      setStatus({ kind: 'ok', message: `Conexión correcta con el servidor Inventra v${health.version}.` });
    } catch (error) {
      setStatus({ kind: 'error', message: describeApiError(error) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const changed = await saveServerUrl(serverInput);
      setServerInput(normalizedInput);
      if (changed) toast('info', 'Dirección del servidor actualizada.');
      await syncNow();
    } catch (error) {
      setStatus({ kind: 'error', message: describeApiError(error) });
    } finally {
      setSaving(false);
    }
  };

  const handleRefresh = () => {
    void syncNow();
  };

  const handleQrDetected = async (detectedUrl: string) => {
    setQrScanOpen(false);
    setStatus(null);
    try {
      const changed = await saveServerUrl(detectedUrl);
      setServerInput(detectedUrl);
      toast(
        'success',
        changed
          ? `Servidor configurado desde el código QR: ${detectedUrl}. Actualizando catálogo…`
          : `El código QR apunta al servidor actual (${detectedUrl}). Actualizando catálogo…`,
      );
      await syncNow();
    } catch (error) {
      setStatus({ kind: 'error', message: describeApiError(error) });
    }
  };

  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">Modo consulta</p>
          <h2>Conexión y catálogo</h2>
          <p className="page-subtitle">
            Este dispositivo muestra información en solo lectura. El catálogo se actualiza automáticamente cuando hay
            conexión.
          </p>
        </div>
        <div className="heading-actions">
          <button type="button" className="btn btn-secondary" onClick={toggleTheme}>
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
            {theme === 'dark' ? 'Tema claro' : 'Tema oscuro'}
          </button>
        </div>
      </div>

      <div className="settings-layout">
        <div className="settings-main">
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-info">
                <Wifi size={20} />
              </span>
              <div>
                <h3>Estado de la conexión</h3>
                <p>Última actualización y servidor configurado en este dispositivo.</p>
              </div>
              <span className={`conn-pill ${online ? 'is-online' : 'is-offline'}`}>
                {online ? <Wifi size={14} /> : <WifiOff size={14} />}
                {online ? 'En línea' : 'Sin conexión'}
              </span>
            </header>
            <div className="settings-card-body">
              <div className="stat-tiles">
                <div className="stat-tile">
                  <span className="stat-tile-icon tone-success">
                    <CheckCircle2 size={18} />
                  </span>
                  <div>
                    <span>Productos disponibles</span>
                    <strong>{activeProducts}</strong>
                    <small>Productos activos en el catálogo local</small>
                  </div>
                </div>
                <div className="stat-tile">
                  <span className="stat-tile-icon tone-info">
                    <RefreshCw size={18} />
                  </span>
                  <div>
                    <span>Última actualización</span>
                    <strong className="stat-tile-date">{catalogAt ? formatRelative(catalogAt) : 'Nunca'}</strong>
                    <small>{catalogAt ? formatDateTime(catalogAt) : 'Aún sin actualizar'}</small>
                  </div>
                </div>
              </div>

              <div className="field">
                <label htmlFor="guest-server-url">Dirección del servidor</label>
                <div className="server-input-row">
                  <input
                    id="guest-server-url"
                    className="input"
                    value={serverInput}
                    onChange={(event) => {
                      setServerInput(event.target.value);
                      setStatus(null);
                    }}
                    placeholder="Vacío = mismo servidor de la app (ej. http://192.168.1.50:3001 en el APK)"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <button type="button" className="btn btn-secondary" onClick={handleTest} disabled={testing}>
                    {testing ? <Loader2 size={16} className="spin" /> : <Wifi size={16} />}
                    {testing ? 'Probando…' : 'Probar'}
                  </button>
                </div>
                <small className="field-hint">
                  En el APK Android escribe la IP de tu PC con el puerto, por ejemplo <code>http://192.168.1.50:3001</code>,
                  o escanea el código QR que muestra la PC en «Conectar celulares por QR».
                </small>
              </div>

              {serverChanged && (
                <div className="inline-status is-warning">
                  <AlertTriangle size={16} />
                  <span>
                    La dirección cambió. Guarda para descargar el catálogo de ese servidor (se reemplazarán los
                    productos locales).
                  </span>
                </div>
              )}

              {status && (
                <div className={`inline-status ${status.kind === 'ok' ? 'is-ok' : 'is-error'}`}>
                  {status.kind === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{status.message}</span>
                </div>
              )}

              <div className="settings-actions-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleSave}
                  disabled={saving || syncing || (!serverChanged && pendingDataCount === 0)}
                >
                  {saving ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}
                  {saving ? 'Guardando…' : 'Guardar dirección'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setQrScanOpen(true)} disabled={saving}>
                  <ScanLine size={16} /> Escanear QR
                </button>
                <button type="button" className="btn btn-primary" onClick={handleRefresh} disabled={syncing}>
                  <RefreshCw size={16} className={syncing ? 'spin' : undefined} />
                  {syncing ? 'Actualizando…' : 'Actualizar catálogo ahora'}
                </button>
              </div>

              {pendingDataCount > 0 && (
                <div className="inline-status is-warning">
                  <AlertTriangle size={16} />
                  <span>
                    Este dispositivo tiene {pendingDataCount} {pluralize(pendingDataCount, 'cambio', 'cambios')} de
                    administrador o trabajador sin sincronizar. Inicia sesión con tu cuenta y conexión para enviarlos.
                  </span>
                </div>
              )}

              {!online && (
                <p className="side-note">
                  <Info size={15} />
                  Sin conexión puedes seguir consultando el último catálogo guardado en este dispositivo.
                </p>
              )}
            </div>
          </section>

          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-info">
                <QrCode size={20} />
              </span>
              <div>
                <h3>Conectar celulares por QR</h3>
                <p>Muestra este código en la PC y escanéalo desde el celular para configurar la dirección del servidor.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <ServerQrCard serverUrl={serverUrl} onScan={() => setQrScanOpen(true)} />
            </div>
          </section>

          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-brand">
                <Eye size={20} />
              </span>
              <div>
                <h3>Modo consulta</h3>
                <p>Información disponible para tu equipo sin permisos de administrador.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <ul className="info-list">
                <li>
                  <CheckCircle2 size={17} />
                  <span>Consultar productos, precios, unidades, contenido, existencias y disponibilidad para la venta.</span>
                </li>
                <li>
                  <CheckCircle2 size={17} />
                  <span>Filtrar por nombre, código, categoría, finalidad, unidad, contenido y rango de precio.</span>
                </li>
                <li>
                  <CheckCircle2 size={17} />
                  <span>Exportar un PDF con los productos que tienen existencias y ver el producto con mayor movimiento.</span>
                </li>
                <li>
                  <Lock size={17} />
                  <span>
                    Registrar o anular movimientos y administrar productos requiere una cuenta de administrador o
                    trabajador.
                  </span>
                </li>
              </ul>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  logout();
                  toast('info', 'Ingresa con tu cuenta para gestionar el inventario.');
                }}
              >
                <LogIn size={17} /> Iniciar sesión
              </button>
            </div>
          </section>
        </div>

        <aside className="settings-side">
          <section className="card settings-card">
            <header className="settings-card-head">
              <span className="settings-icon tone-violet">
                <Smartphone size={20} />
              </span>
              <div>
                <h3>Cómo funciona</h3>
                <p>Inventra en tu celular y computadora.</p>
              </div>
            </header>
            <div className="settings-card-body">
              <ul className="info-list compact">
                <li>
                  <Globe size={17} />
                  <span>Los datos se guardan en este dispositivo, por lo que puedes consultar sin conexión.</span>
                </li>
                <li>
                  <RefreshCw size={17} />
                  <span>Cada vez que hay conexión, el catálogo se actualiza con el servidor de tu empresa.</span>
                </li>
                <li>
                  <ShieldCheck size={17} />
                  <span>
                    Administradores y trabajadores pueden modificar el inventario según su rol; el resto del equipo
                    consulta.
                  </span>
                </li>
              </ul>
              <div className="about-strip">
                <span>Inventra v{APP_VERSION}</span>
                <span>Offline-first · PWA + Android</span>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {qrScanOpen && (
        <QrScannerModal onClose={() => setQrScanOpen(false)} onDetected={(url) => void handleQrDetected(url)} />
      )}
    </div>
  );
}
