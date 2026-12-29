import type { StaffSession, UserAccount } from '../types';
import { apiRequest } from './api';
import { createCredential, randomId } from './crypto';
import { db, getServerUrl } from './db';
import { normalizeEmail } from './format';

function requireAdminToken(session: StaffSession): string {
  if (session.role !== 'admin') {
    throw new Error('Solo un administrador puede gestionar las cuentas de trabajadores.');
  }
  if (!session.token) {
    throw new Error('Inicia sesión como administrador con conexión para gestionar las cuentas.');
  }
  return session.token;
}

export async function fetchUserAccounts(session: StaffSession): Promise<UserAccount[]> {
  const token = requireAdminToken(session);
  const serverUrl = await getServerUrl();
  const response = await apiRequest<{ users: UserAccount[] }>(serverUrl, '/users', { token, timeoutMs: 12000 });
  return Array.isArray(response.users) ? response.users : [];
}

export async function createWorkerAccount(
  session: StaffSession,
  input: { name: string; email: string; password: string },
): Promise<UserAccount> {
  const token = requireAdminToken(session);
  const serverUrl = await getServerUrl();
  const response = await apiRequest<{ user: UserAccount }>(serverUrl, '/users', {
    method: 'POST',
    token,
    body: { name: input.name.trim(), email: normalizeEmail(input.email), password: input.password },
    timeoutMs: 15000,
  });
  const user = response.user;

  // Permite que la cuenta recién creada pueda iniciar sesión sin conexión en este dispositivo.
  try {
    if (input.password) {
      await db.credentials.put(createCredential(user.email, user.name, input.password, 'worker'));
    }
  } catch {
    // La caché local de credenciales es opcional; el alta ya se completó en el servidor.
  }

  await db.activities.add({
    id: `act-${randomId()}`,
    timestamp: new Date().toISOString(),
    actorEmail: session.email,
    actorName: session.name,
    action: 'usuario_creado',
    productId: '',
    productName: '',
    detail: `Cuenta de trabajador creada: ${user.name} (${user.email})`,
    pending: true,
    isDemo: false,
  });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('inventra:mutated'));
  return user;
}

export async function changeUserPassword(
  session: StaffSession,
  user: UserAccount,
  newPassword: string,
): Promise<void> {
  const token = requireAdminToken(session);
  const serverUrl = await getServerUrl();
  await apiRequest<{ user: UserAccount }>(serverUrl, `/users/${encodeURIComponent(user.id)}/password`, {
    method: 'POST',
    token,
    body: { newPassword },
    timeoutMs: 15000,
  });

  // Si este dispositivo tenía guardada la credencial del trabajador, actualizarla para el ingreso offline.
  try {
    const email = normalizeEmail(user.email);
    const existing = await db.credentials.get(email);
    if (existing) {
      await db.credentials.put(createCredential(email, user.name, newPassword, user.role));
    }
  } catch {
    // La caché local de credenciales es opcional.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('inventra:mutated'));
}

export async function deleteWorkerAccount(session: StaffSession, user: UserAccount): Promise<void> {
  const token = requireAdminToken(session);
  const serverUrl = await getServerUrl();
  await apiRequest<{ ok: boolean }>(serverUrl, `/users/${encodeURIComponent(user.id)}`, {
    method: 'DELETE',
    token,
    timeoutMs: 12000,
  });

  // En este dispositivo la cuenta eliminada ya no podrá iniciar sesión sin conexión.
  try {
    await db.credentials.delete(normalizeEmail(user.email));
  } catch {
    // Sin caché local que limpiar.
  }

  await db.activities.add({
    id: `act-${randomId()}`,
    timestamp: new Date().toISOString(),
    actorEmail: session.email,
    actorName: session.name,
    action: 'usuario_eliminado',
    productId: '',
    productName: '',
    detail: `Cuenta de trabajador eliminada: ${user.name} (${user.email})`,
    pending: true,
    isDemo: false,
  });
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('inventra:mutated'));
}
