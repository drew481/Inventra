import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Camera,
  Check,
  Copy,
  Loader2,
  QrCode,
  RefreshCw,
  ScanLine,
  Smartphone,
} from 'lucide-react';
import { apiRequest, describeApiError } from '../lib/api';
import { buildServerQrPayload, parseServerQrPayload } from '../lib/qr';
import { Modal } from './Modal';

interface ConnectInfoResponse {
  preferredUrl: string;
  serverUrls: string[];
  qrPayload: string;
}

interface ServerQrCardProps {
  /** Dirección configurada en la app (vacía = mismo origen). */
  serverUrl: string;
  /** Abre el escáner para configurar otro servidor. */
  onScan?: () => void;
}

/** Tarjeta para mostrar el código QR de conexión desde la PC (PWA). */
export function ServerQrCard({ serverUrl, onScan }: ServerQrCardProps) {
  const [urls, setUrls] = useState<string[]>([]);
  const [selected, setSelected] = useState('');
  const [qrData, setQrData] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const info = await apiRequest<ConnectInfoResponse>(serverUrl, '/connect-info', { timeoutMs: 8000 });
        if (cancelled) return;
        const candidates = [info.preferredUrl, ...(info.serverUrls || [])].filter(Boolean);
        const unique = Array.from(new Set(candidates));
        if (unique.length === 0) {
          const fallback = typeof window !== 'undefined' ? window.location.origin : '';
          if (fallback) unique.push(fallback);
        }
        setUrls(unique);
        setSelected((current) => (current && unique.includes(current) ? current : unique[0] || ''));
      } catch (err) {
        if (cancelled) return;
        setError(describeApiError(err));
        setUrls([]);
        setSelected('');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [serverUrl, reloadKey]);

  useEffect(() => {
    if (!selected) {
      setQrData('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(buildServerQrPayload(selected), {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrData(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrData('');
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const handleCopy = async () => {
    if (!selected) return;
    try {
      await navigator.clipboard.writeText(selected);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="qr-card-inner">
      <div className="qr-box">
        {loading ? (
          <div className="qr-placeholder">
            <Loader2 size={24} className="spin" />
            <span>Obteniendo dirección…</span>
          </div>
        ) : error ? (
          <div className="qr-placeholder is-error">
            <AlertCircle size={24} />
            <span>{error}</span>
          </div>
        ) : qrData ? (
          <img src={qrData} alt="Código QR para configurar el servidor en el celular" width={220} height={220} />
        ) : (
          <div className="qr-placeholder">
            <QrCode size={28} />
            <span>Sin dirección disponible</span>
          </div>
        )}
      </div>

      <div className="qr-info">
        <p className="qr-lead">
          <Smartphone size={16} />
          <span>
            Escanéalo desde el celular (APK) en <strong>Configurar servidor → Escanear código QR</strong>. La dirección se
            guarda y la app sincroniza al instante.
          </span>
        </p>

        {urls.length > 0 && (
          <div className="field">
            <label htmlFor="qr-server-select">Dirección para el celular</label>
            <select
              id="qr-server-select"
              className="input"
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              {urls.map((url) => (
                <option key={url} value={url}>
                  {url}
                </option>
              ))}
            </select>
            <small className="field-hint">
              El celular y la PC deben estar conectados a la misma red Wi-Fi o de la empresa.
            </small>
          </div>
        )}

        {selected && (
          <div className="qr-url-row">
            <code>{selected}</code>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy} title="Copiar dirección">
              {copied ? <Check size={15} /> : <Copy size={15} />}
              {copied ? 'Copiada' : 'Copiar'}
            </button>
          </div>
        )}

        <div className="qr-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setReloadKey((key) => key + 1)}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'spin' : undefined} /> Actualizar
          </button>
          {onScan && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onScan}>
              <ScanLine size={15} /> Escanear otro QR
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface QrScannerModalProps {
  onClose: () => void;
  onDetected: (serverUrl: string) => void;
}

/** Escáner de QR con cámara (APK/PWA) y alternativa manual para pegar la dirección. */
export function QrScannerModal({ onClose, onDetected }: QrScannerModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onDetectedRef = useRef(onDetected);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [scanHint, setScanHint] = useState<string | null>(null);
  const [manualValue, setManualValue] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const finishedRef = useRef(false);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    finishedRef.current = false;
    setCameraError(null);
    setScanHint(null);
    setStarting(true);

    const stop = () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
      }
      if (videoRef.current) videoRef.current.srcObject = null;
    };

    const finish = (value: string) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      stop();
      onDetectedRef.current(value);
    };

    const scanFrame = () => {
      if (stopped) return;
      const video = videoRef.current;
      if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          const canvas = canvasRef.current ?? document.createElement('canvas');
          canvasRef.current = canvas;
          const maxSide = 720;
          const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
          const context = canvas.getContext('2d', { willReadFrequently: true });
          if (context) {
            context.drawImage(video, 0, 0, canvas.width, canvas.height);
            const image = context.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(image.data, image.width, image.height, { inversionAttempts: 'attemptBoth' });
            if (code?.data) {
              const parsed = parseServerQrPayload(code.data);
              if (parsed) {
                finish(parsed);
                return;
              }
              setScanHint('El código detectado no es un QR de conexión de Inventra. Acércate y vuelve a intentarlo.');
            }
          }
        } catch {
          // Si un fotograma falla, se reintenta en el siguiente ciclo.
        }
      }
      timer = window.setTimeout(scanFrame, 220);
    };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Este dispositivo o navegador no permite usar la cámara.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (stopped) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        setStarting(false);
        scanFrame();
      } catch (err) {
        if (stopped) return;
        setStarting(false);
        const name = (err as { name?: string })?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setCameraError('Permiso de cámara denegado. Habilita la cámara para Inventra o escribe la dirección manualmente.');
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setCameraError('No se encontró una cámara disponible en este dispositivo. Escribe la dirección manualmente.');
        } else if (err instanceof Error && err.message) {
          setCameraError(`${err.message} Puedes escribir la dirección manualmente.`);
        } else {
          setCameraError('No se pudo abrir la cámara. Escribe la dirección manualmente.');
        }
      }
    })();

    return stop;
  }, [cameraKey]);

  const handleManualSubmit = () => {
    setManualError(null);
    const parsed = parseServerQrPayload(manualValue);
    if (!parsed) {
      setManualError('Ingresa una dirección válida, por ejemplo http://192.168.1.50:3001.');
      return;
    }
    finishedRef.current = true;
    onDetected(parsed);
  };

  return (
    <Modal
      title="Escanear código QR"
      subtitle="Apunta la cámara al QR que muestra la PC en Ajustes → Conectar celulares por QR."
      icon={<ScanLine size={20} />}
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-foot-split">
          <div className="modal-foot-left">
            <span className="scanner-foot-hint">
              <Camera size={15} /> También puedes ingresar la dirección manualmente.
            </span>
          </div>
          <div className="modal-foot-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </div>
      }
    >
      <div className="qr-scanner">
        <div className="qr-video-wrap">
          <video ref={videoRef} className="qr-video" playsInline muted autoPlay aria-label="Vista de la cámara para escanear" />
          <div className="qr-frame" aria-hidden="true" />
          {starting && (
            <div className="qr-video-overlay">
              <Loader2 size={22} className="spin" />
              <span>Abriendo cámara…</span>
            </div>
          )}
          {cameraError && (
            <div className="qr-video-overlay is-error">
              <AlertCircle size={22} />
              <span>{cameraError}</span>
            </div>
          )}
        </div>

        {cameraError && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setCameraKey((key) => key + 1)}
          >
            <RefreshCw size={15} /> Reintentar cámara
          </button>
        )}

        {scanHint && (
          <div className="inline-status is-warning" role="status">
            <AlertCircle size={16} />
            <span>{scanHint}</span>
          </div>
        )}

        <div className="qr-manual">
          <div className="field">
            <label htmlFor="qr-manual-url">O ingresa la dirección del servidor</label>
            <div className="server-input-row">
              <input
                id="qr-manual-url"
                className="input"
                value={manualValue}
                onChange={(event) => {
                  setManualValue(event.target.value);
                  setManualError(null);
                }}
                placeholder="http://192.168.1.50:3001"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="btn btn-primary" onClick={handleManualSubmit}>
                Usar
              </button>
            </div>
            {manualError && (
              <div className="inline-status is-error" role="alert">
                <AlertCircle size={16} />
                <span>{manualError}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
