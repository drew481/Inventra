export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/**
 * Convierte la URL configurada por el usuario en la base de la API.
 * - Vacía => mismo origen ("/api"), ideal para la PWA servida por Express.
 * - "192.168.1.50:3001" => "http://192.168.1.50:3001/api"
 * - "http://servidor:3001/api" => se respeta tal cual.
 */
export function getApiBase(serverUrl: string): string {
  const raw = (serverUrl || '').trim().replace(/\/+$/, '');
  if (!raw) return '/api';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw.endsWith('/api') ? raw : `${raw}/api`;
  }
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  return withProtocol.endsWith('/api') ? withProtocol : `${withProtocol}/api`;
}

export function normalizeServerUrlInput(value: string): string {
  let raw = (value || '').trim();
  if (!raw) return '';
  raw = raw.replace(/\/+$/, '');
  if (raw === '/api') return '';
  if (raw.endsWith('/api')) raw = raw.slice(0, -4);
  return raw;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string;
  timeoutMs?: number;
}

export async function apiRequest<T>(serverUrl: string, path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, timeoutMs = 15000 } = options;
  const base = getApiBase(serverUrl);
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw new ApiError('El servidor tardó demasiado en responder. Verifica la dirección y tu conexión.', 0, 'TIMEOUT');
    }
    throw new ApiError('No se pudo conectar con el servidor. Revisa la dirección y que el servidor esté encendido.', 0, 'NETWORK_ERROR');
  } finally {
    window.clearTimeout(timeout);
  }

  const text = await response.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      data?.error || `El servidor respondió con un error (${response.status}).`,
      response.status,
      data?.code || 'HTTP_ERROR',
    );
  }
  if (data === null || typeof data !== 'object') {
    throw new ApiError(
      'El servidor no respondió como la API de Inventra. Revisa la dirección del servidor.',
      response.status,
      'INVALID_RESPONSE',
    );
  }
  return data as T;
}

export function describeApiError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Ocurrió un error inesperado.';
}
