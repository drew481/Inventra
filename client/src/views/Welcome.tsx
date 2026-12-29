import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Eye,
  Info,
  Loader2,
  Lock,
  LogIn,
  Mail,
  Moon,
  Package,
  QrCode,
  RefreshCw,
  ScanLine,
  Server,
  ShieldCheck,
  Sun,
  TrendingUp,
  WifiOff,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiRequest, describeApiError, normalizeServerUrlInput } from '../lib/api';
import { APP_VERSION, DEFAULT_ADMIN } from '../lib/catalog';
import { formatRelative } from '../lib/format';
import { useTheme } from '../lib/theme';
import { Logo } from '../components/Logo';
import { PasswordInput } from '../components/PasswordInput';
import { QrScannerModal } from '../components/ServerQr';

interface ServerStatus {
  kind: 'ok' | 'error';
  message: string;
}

export function Welcome() {
  const { login, enterGuest, saveServerUrl, serverUrl, toast } = useApp();
  const { theme, toggleTheme } = useTheme();

  const [email, setEmail] = useState(DEFAULT_ADMIN.email);
  const [password, setPassword] = useState(DEFAULT_ADMIN.password);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [serverOpen, setServerOpen] = useState(false);
  const [serverInput, setServerInput] = useState(serverUrl);
  const [testingServer, setTestingServer] = useState(false);
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setLoading(true);
    try {
      // Guarda la dirección escrita (si cambió) antes de intentar el inicio de sesión.
      await saveServerUrl(serverInput);
      setServerInput(normalizeServerUrlInput(serverInput));
      const result = await login(email, password);
      const firstName = result.name.split(' ')[0] || result.name;
      toast('success', `Bienvenido, ${firstName}.`);
      if (result.authMode === 'offline') {
        toast(
          'info',
          navigator.onLine
            ? 'No se pudo contactar al servidor: sesión iniciada con credenciales locales.'
            : 'Sin conexión: sesión iniciada con credenciales locales.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión. Inténtalo de nuevo.');
    } finally {
      setLoading(false);
    }
  };

  const handleTestServer = async () => {
    if (testingServer) return;
    setTestingServer(true);
    setServerStatus(null);
    try {
      const health = await apiRequest<{ version: string; demoMode: boolean }>(serverInput, '/health', {
        timeoutMs: 8000,
      });
      const changed = await saveServerUrl(serverInput);
      setServerInput(normalizeServerUrlInput(serverInput));
      setServerStatus({
        kind: 'ok',
        message: `Conexión correcta con el servidor (v${health.version}).${changed ? ' Dirección guardada.' : ''}`,
      });
    } catch (err) {
      setServerStatus({ kind: 'error', message: describeApiError(err) });
    } finally {
      setTestingServer(false);
    }
  };

  const handleEnterGuest = () => {
    enterGuest();
  };

  const handleQrDetected = async (detectedUrl: string) => {
    setScannerOpen(false);
    setServerStatus(null);
    try {
      const changed = await saveServerUrl(detectedUrl);
      setServerInput(detectedUrl);
      setServerOpen(true);
      const message = changed
        ? `Servidor configurado desde el código QR: ${detectedUrl}. Inicia sesión y la sincronización será automática.`
        : `El código QR apunta al servidor ya configurado: ${detectedUrl}.`;
      setServerStatus({ kind: 'ok', message });
      toast('success', 'Dirección del servidor configurada desde el código QR.');
    } catch (err) {
      setServerStatus({ kind: 'error', message: describeApiError(err) });
    }
  };

  return (
    <div className="welcome">
      <section className="welcome-hero">
        <div className="hero-orb orb-1" aria-hidden="true" />
        <div className="hero-orb orb-2" aria-hidden="true" />
        <div className="welcome-hero-top">
          <Logo light size={42} subtitle="Inventario inteligente" />
          <span className="hero-badge">
            <WifiOff size={14} /> Funciona sin conexión
          </span>
        </div>

        <div className="welcome-hero-body">
          <p className="hero-kicker">Control de inventario para tu empresa</p>
          <h1>
            Tu inventario,
            <br />
            <span>siempre bajo control.</span>
          </h1>
          <p className="hero-lead">
            Gestiona entradas, salidas y bajas desde el celular o la computadora. Sin internet también;
            cuando vuelve la conexión, todo se sincroniza.
          </p>

          <ul className="hero-features">
            <li>
              <span className="hero-feature-icon">
                <WifiOff size={19} />
              </span>
              <div>
                <strong>Offline de verdad</strong>
                <p>Consulta y registra acciones aunque no haya señal. Los datos viven en tu dispositivo.</p>
              </div>
            </li>
            <li>
              <span className="hero-feature-icon">
                <RefreshCw size={19} />
              </span>
              <div>
                <strong>Sincronización automática</strong>
                <p>Al conectarte se envían los cambios y se actualiza el catálogo con el servidor.</p>
              </div>
            </li>
            <li>
              <span className="hero-feature-icon">
                <ShieldCheck size={19} />
              </span>
              <div>
                <strong>Control por roles</strong>
                <p>Administradores y trabajadores registran movimientos con su cuenta; tu equipo consulta en modo lectura.</p>
              </div>
            </li>
          </ul>
        </div>

        <div className="welcome-hero-foot">
          <div className="hero-mini-card">
            <span className="hero-mini-icon">
              <Package size={18} />
            </span>
            <div>
              <strong>Catálogo clasificado</strong>
              <span>Filtra por nombre, código, unidad, precio y finalidad.</span>
            </div>
          </div>
          <div className="hero-mini-card">
            <span className="hero-mini-icon amber">
              <TrendingUp size={18} />
            </span>
            <div>
              <strong>Decisiones claras</strong>
              <span>Producto con mayor movimiento y disponibles para venta.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="welcome-panel">
        <div className="welcome-mobile-brand only-mobile">
          <Logo size={38} subtitle="Inventario offline-first" />
        </div>

        <button
          type="button"
          className="icon-btn welcome-theme"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
          title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
        >
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>

        <div className="welcome-card">
          <div className="welcome-card-head">
            <span className="welcome-eyebrow">Bienvenido</span>
            <h2>Accede a tu inventario</h2>
            <p>
              Ingresa con tu cuenta de administrador o trabajador para gestionar el inventario, o entra en modo
              consulta para ver la información.
            </p>
          </div>

          <form className="login-form" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label htmlFor="login-email">Correo electrónico</label>
              <div className="input-icon-wrap">
                <span className="input-leading">
                  <Mail size={18} />
                </span>
                <input
                  id="login-email"
                  className="input has-leading"
                  type="email"
                  inputMode="email"
                  autoComplete="username"
                  placeholder="tu@empresa.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="login-password">Contraseña</label>
              <PasswordInput
                id="login-password"
                icon={<Lock size={18} />}
                autoComplete="current-password"
                placeholder="Tu contraseña"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>

            {error && (
              <div className="form-error" role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={loading}>
              {loading ? <Loader2 size={19} className="spin" /> : <LogIn size={19} />}
              {loading ? 'Verificando…' : 'Iniciar sesión'}
            </button>
          </form>

          <div className="welcome-divider">
            <span>o</span>
          </div>

          <button type="button" className="guest-button" onClick={handleEnterGuest}>
            <span className="guest-icon">
              <Eye size={20} />
            </span>
            <span className="guest-copy">
              <strong>Entrar en modo consulta</strong>
              <small>
                Ve productos, precios, disponibilidad y el producto con mayor movimiento. Sin permisos para
                modificar.
              </small>
            </span>
            <ArrowRight size={18} className="guest-arrow" />
          </button>

          <div className="demo-hint">
            <Info size={17} />
            <p>
              Acceso inicial de administrador: <code>{DEFAULT_ADMIN.email}</code> ·{' '}
              <code>{DEFAULT_ADMIN.password}</code>
              <span>
                Cámbialo en Ajustes → Seguridad. El administrador crea las cuentas de trabajadores en Ajustes →
                Usuarios.
              </span>
            </p>
          </div>

          <div className="server-config">
            <button
              type="button"
              className="server-toggle"
              onClick={() => setServerOpen((open) => !open)}
              aria-expanded={serverOpen}
            >
              <Server size={16} />
              <span>Configurar servidor de sincronización</span>
              <ChevronDown size={16} className={serverOpen ? 'rotate' : undefined} />
            </button>

            {serverOpen && (
              <div className="server-panel">
                <p className="server-help">
                  Dirección del servidor de tu empresa. En el APK escríbela con IP o dominio, por ejemplo{' '}
                  <code>http://192.168.1.50:3001</code>, o escanea el código QR que muestra la PC en{' '}
                  <strong>Ajustes → Conectar celulares por QR</strong>. Déjala vacía si abres la PWA desde el mismo
                  servidor.
                </p>
                <div className="server-input-row">
                  <input
                    className="input"
                    value={serverInput}
                    onChange={(event) => {
                      setServerInput(event.target.value);
                      setServerStatus(null);
                    }}
                    placeholder="http://192.168.1.50:3001"
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Dirección del servidor"
                  />
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleTestServer}
                    disabled={testingServer}
                  >
                    {testingServer ? <Loader2 size={16} className="spin" /> : <Server size={16} />}
                    {testingServer ? 'Probando…' : 'Probar y guardar'}
                  </button>
                </div>
                <div className="server-qr-actions">
                  <button type="button" className="btn btn-primary" onClick={() => setScannerOpen(true)}>
                    <ScanLine size={17} /> Escanear código QR
                  </button>
                  <span className="field-hint">
                    <QrCode size={14} /> Configura la dirección automáticamente con la cámara del celular.
                  </span>
                </div>
                {serverStatus && (
                  <div className={`inline-status ${serverStatus.kind === 'ok' ? 'is-ok' : 'is-error'}`} role="status">
                    {serverStatus.kind === 'ok' ? <ShieldCheck size={16} /> : <AlertCircle size={16} />}
                    <span>{serverStatus.message}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="welcome-foot">
          Tus datos se guardan en este dispositivo y se sincronizan cuando hay conexión. · v{APP_VERSION}
        </p>
      </section>

      {scannerOpen && (
        <QrScannerModal onClose={() => setScannerOpen(false)} onDetected={(url) => void handleQrDetected(url)} />
      )}
    </div>
  );
}
