import { normalizeServerUrlInput } from './api';

/** Prefijo del código QR que identifica una configuración de servidor Inventra. */
export const SERVER_QR_PREFIX = 'inventra://server?url=';

export function buildServerQrPayload(url: string): string {
  return `${SERVER_QR_PREFIX}${encodeURIComponent(normalizeServerUrlInput(url))}`;
}

/**
 * Extrae la dirección del servidor desde el contenido de un código QR.
 * Acepta el formato oficial `inventra://server?url=...`, URLs http(s) directas
 * y direcciones tipo `192.168.1.50:3001`.
 */
export function parseServerQrPayload(raw: string): string | null {
  let text = String(raw || '').trim();
  if (!text) return null;

  if (/^inventra:\/\//i.test(text)) {
    try {
      const parsed = new URL(text);
      const fromQuery = parsed.searchParams.get('url');
      if (fromQuery) {
        text = decodeURIComponent(fromQuery);
      } else {
        const rest = text.replace(/^inventra:\/\/server\/?/i, '');
        text = decodeURIComponent(rest);
      }
    } catch {
      return null;
    }
  }

  const normalized = normalizeServerUrlInput(text.trim());
  if (!normalized) return null;
  // Solo direcciones http(s) o host:puerto; evita aceptar texto arbitrario de un QR.
  const isHttp = /^https?:\/\/[^\s/]+/i.test(normalized);
  const isHostPort = /^[a-z0-9.-]+(:\d{2,5})(\/.*)?$/i.test(normalized);
  if (!isHttp && !isHostPort) return null;
  return normalized;
}
