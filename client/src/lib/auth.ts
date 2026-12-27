import type { Activity, Session } from '../types';
import { ApiError, apiRequest } from './api';
import { createCredential, randomId, verifyCredentialPassword } from './crypto';
import { db, getServerUrl } from './db';
import { formatDateTime, normalizeEmail } from './format';

const SESSION_KEY = 'inventra_session_v1';

export class LoginError extends Error {
  code: string;

  constructor(message: string, code = 'LOGIN_ERROR') {
    super(message);
    this.name = 'LoginError';
    this.code = code;
  }
}

export function readStoredSession(): Session {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.role === 'guest') return { role: 'guest' };
    if (parsed?.role === 'admin' && typeof parsed.email === 'string' && typeof parsed.name === 'string') {
      return {
        role: 'admin',
        email: parsed.email,
        name: parsed.name,
        token: typeof parsed.token === 'string' && parsed.token ? parsed.token : undefined,
        authMode: parsed.authMode === 'online' ? 'online' : 'offline',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredSession(session: Session): void {
  try {
    if (!session) {
      localStorage.removeItem(SESSION_KEY);
      return;
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Si el almacenamiento no está disponible, la sesión vivirá solo en memoria.
  }
}

async function logSessionActivity(email: string, name: string, mode: 'online' | 'offline' | 'fallback'): Promise<void> {
  const detail =
    mode === 'online'
      ? 'Inicio de sesión de administrador'
      : mode === 'fallback'
        ? 'Inicio de sesión de administrador (servidor no disponible, autenticación local)'
        : 'Inicio de sesión de administrador (sin conexión, autenticación local)';
  const activity: Activity = {
    id: `act-login-${randomId()}`,
    timestamp: new Date().toISOString(),
    actorEmail: email,
    actorName: name,
    action: 'sesion_iniciada',
    productId: '',
    productName: '',
    detail,
    pending: false,
    isDemo: false,
  };
  try {
    await db.activities.add(activity);
  } catch {
    // La bitácora no debe impedir el inicio de sesión.
  }
}

interface OnlineLoginResponse {
  token: string;
  user: { id: string; email: string; name: string; role: string };
}

export async function loginAdmin(emailInput: string, password: string): Promise<Extract<Session, { role: 'admin' }>> {
  const email = normalizeEmail(emailInput);
  const trimmedPassword = password ?? '';
  if (!email) throw new LoginError('Ingresa tu correo de administrador.');
  if (!trimmedPassword) throw new LoginError('Ingresa tu contraseña.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new LoginError('Ingresa un correo electrónico válido.');

  const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  let fallbackMode: 'offline' | 'fallback' = browserOnline ? 'fallback' : 'offline';

  if (browserOnline) {
    const serverUrl = await getServerUrl();
    try {
      const response = await apiRequest<OnlineLoginResponse>(serverUrl, '/auth/login', {
        method: 'POST',
        body: { email, password: trimmedPassword },
        timeoutMs: 7000,
      });
      const user = response.user;
      const credential = createCredential(user.email, user.name, trimmedPassword);
      await db.credentials.put(credential);
      await logSessionActivity(user.email, user.name, 'online');
      return {
        role: 'admin',
        email: user.email,
        name: user.name,
        token: response.token,
        authMode: 'online',
      };
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 401 || error.status === 429 || error.status === 400) {
          throw new LoginError(error.message, error.code);
        }
        // Error de red, timeout o error del servidor: se intenta la autenticación local.
        fallbackMode = 'fallback';
      } else {
        fallbackMode = 'fallback';
      }
    }
  }

  const credential = await db.credentials.get(email);
  if (!credential) {
    throw new LoginError(
      fallbackMode === 'offline'
        ? 'Sin conexión. Este correo no ha iniciado sesión antes en este dispositivo, así que no puede autenticarse sin internet.'
        : 'No se pudo conectar con el servidor y este correo no tiene acceso registrado en este dispositivo.',
      'NOT_CACHED_OFFLINE',
    );
  }
  if (!verifyCredentialPassword(trimmedPassword, credential)) {
    throw new LoginError('Correo o contraseña incorrectos.', 'INVALID_CREDENTIALS');
  }

  await logSessionActivity(credential.email, credential.name, fallbackMode);
  return {
    role: 'admin',
    email: credential.email,
    name: credential.name,
    token: undefined,
    authMode: 'offline',
  };
}

export async function changeAdminPassword(
  session: Extract<Session, { role: 'admin' }>,
  currentPassword: string,
  newPassword: string,
): Promise<Extract<Session, { role: 'admin' }>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new LoginError('Necesitas conexión con el servidor para cambiar la contraseña.', 'OFFLINE');
  }
  if (!session.token) {
    throw new LoginError('Inicia sesión nuevamente con conexión para cambiar la contraseña.', 'NO_TOKEN');
  }
  if (newPassword.length < 8) throw new LoginError('La nueva contraseña debe tener al menos 8 caracteres.', 'VALIDATION_ERROR');
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(newPassword) || !/\d/.test(newPassword)) {
    throw new LoginError('La nueva contraseña debe incluir al menos una letra y un número.', 'VALIDATION_ERROR');
  }
  if (newPassword !== newPassword.trim()) {
    throw new LoginError('La contraseña no puede empezar ni terminar con espacios.', 'VALIDATION_ERROR');
  }

  const serverUrl = await getServerUrl();
  let response: { token: string; user: { email: string; name: string } };
  try {
    response = await apiRequest(serverUrl, '/auth/password', {
      method: 'POST',
      token: session.token,
      body: { currentPassword, newPassword },
    });
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        throw new LoginError('Tu sesión expiró. Vuelve a iniciar sesión con conexión e inténtalo de nuevo.', 'SESSION_EXPIRED');
      }
      throw new LoginError(error.message, error.code);
    }
    throw error;
  }

  const email = normalizeEmail(response.user.email || session.email);
  const credential = createCredential(email, response.user.name || session.name, newPassword);
  await db.credentials.put(credential);

  const updated: Extract<Session, { role: 'admin' }> = {
    ...session,
    email,
    name: response.user.name || session.name,
    token: response.token,
    authMode: 'online',
  };
  writeStoredSession(updated);

  await db.activities.add({
    id: `act-${randomId()}`,
    timestamp: new Date().toISOString(),
    actorEmail: updated.email,
    actorName: updated.name,
    action: 'password_cambiado',
    productId: '',
    productName: '',
    detail: `Contraseña de administrador actualizada el ${formatDateTime(new Date().toISOString())}`,
    pending: true,
    isDemo: false,
  });
  window.dispatchEvent(new CustomEvent('inventra:mutated'));

  return updated;
}
