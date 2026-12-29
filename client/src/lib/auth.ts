import type { Activity, Session, StaffRole, StaffSession } from '../types';
import { ApiError, apiRequest } from './api';
import { createCredential, randomId, verifyCredentialPassword } from './crypto';
import { db, getServerUrl } from './db';
import { normalizeEmail } from './format';

const SESSION_KEY = 'inventra_session_v1';

export class LoginError extends Error {
  code: string;

  constructor(message: string, code = 'LOGIN_ERROR') {
    super(message);
    this.name = 'LoginError';
    this.code = code;
  }
}

export function normalizeStaffRole(value: unknown): StaffRole {
  return value === 'admin' ? 'admin' : 'worker';
}

export function roleLabel(role: StaffRole | 'guest'): string {
  if (role === 'admin') return 'Administrador';
  if (role === 'worker') return 'Trabajador';
  return 'Consulta';
}

export function readStoredSession(): Session {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.role === 'guest') return { role: 'guest' };
    if (
      (parsed?.role === 'admin' || parsed?.role === 'worker') &&
      typeof parsed.email === 'string' &&
      typeof parsed.name === 'string'
    ) {
      return {
        role: parsed.role,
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

export function isStaffSession(session: Session | null | undefined): session is StaffSession {
  return Boolean(session && (session.role === 'admin' || session.role === 'worker'));
}

async function logOfflineSessionActivity(
  email: string,
  name: string,
  role: StaffRole,
  mode: 'offline' | 'fallback',
): Promise<void> {
  const who = role === 'admin' ? 'administrador' : 'trabajador';
  const detail =
    mode === 'fallback'
      ? `Inicio de sesión (${who}, servidor no disponible, autenticación local)`
      : `Inicio de sesión (${who}, sin conexión, autenticación local)`;
  const activity: Activity = {
    id: `act-login-${randomId()}`,
    timestamp: new Date().toISOString(),
    actorEmail: email,
    actorName: name,
    action: 'sesion_iniciada',
    productId: '',
    productName: '',
    detail,
    // Se sincroniza cuando vuelva la conexión para que el administrador pueda verlo.
    pending: true,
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

export async function loginUser(emailInput: string, password: string): Promise<StaffSession> {
  const email = normalizeEmail(emailInput);
  const trimmedPassword = password ?? '';
  if (!email) throw new LoginError('Ingresa tu correo electrónico.');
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
      const role = normalizeStaffRole(user.role);
      const credential = createCredential(user.email, user.name, trimmedPassword, role);
      await db.credentials.put(credential);
      // El inicio de sesión en línea lo registra el servidor; solo el administrador puede verlo.
      return {
        role,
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

  const role = normalizeStaffRole(credential.role);
  await logOfflineSessionActivity(credential.email, credential.name, role, fallbackMode);
  return {
    role,
    email: credential.email,
    name: credential.name,
    token: undefined,
    authMode: 'offline',
  };
}

/** Alias mantenido por compatibilidad con versiones anteriores. */
export const loginAdmin = loginUser;

export async function changeStaffPassword(
  session: StaffSession,
  currentPassword: string,
  newPassword: string,
): Promise<StaffSession> {
  if (session.role !== 'admin') {
    throw new LoginError('Solo un administrador puede cambiar contraseñas.', 'ADMIN_ONLY');
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new LoginError('Necesitas conexión con el servidor para cambiar la contraseña.', 'OFFLINE');
  }
  if (!session.token) {
    throw new LoginError('Inicia sesión nuevamente con conexión para cambiar la contraseña.', 'NO_TOKEN');
  }
  if (newPassword.length < 8 || newPassword.length > 72) {
    throw new LoginError('La nueva contraseña debe tener entre 8 y 72 caracteres.', 'VALIDATION_ERROR');
  }
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(newPassword) || !/\d/.test(newPassword)) {
    throw new LoginError('La nueva contraseña debe incluir al menos una letra y un número.', 'VALIDATION_ERROR');
  }
  if (newPassword !== newPassword.trim()) {
    throw new LoginError('La contraseña no puede empezar ni terminar con espacios.', 'VALIDATION_ERROR');
  }

  const serverUrl = await getServerUrl();
  let response: { token: string; user: { email: string; name: string; role?: string } };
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
  const role = response.user.role ? normalizeStaffRole(response.user.role) : session.role;
  const credential = createCredential(email, response.user.name || session.name, newPassword, role);
  await db.credentials.put(credential);

  const updated: StaffSession = {
    ...session,
    role,
    email,
    name: response.user.name || session.name,
    token: response.token,
    authMode: 'online',
  };
  writeStoredSession(updated);

  // El cambio de contraseña queda registrado por el servidor en la bitácora.
  window.dispatchEvent(new CustomEvent('inventra:mutated'));

  return updated;
}

/** Alias mantenido por compatibilidad con versiones anteriores. */
export const changeAdminPassword = changeStaffPassword;
