import type { Credential, StaffRole } from '../types';
import {
  PBKDF2_ITERATIONS,
  base64ToBytes,
  bytesToBase64,
  pbkdf2Sha256,
  timingSafeEqualStrings,
} from './pbkdf2';

export function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomSalt(): Uint8Array {
  const salt = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(salt);
    return salt;
  }
  for (let i = 0; i < salt.length; i += 1) salt[i] = Math.floor(Math.random() * 256);
  return salt;
}

export function createCredential(email: string, name: string, password: string, role: StaffRole = 'worker'): Credential {
  const salt = randomSalt();
  const hash = pbkdf2Sha256(password, salt, PBKDF2_ITERATIONS);
  return {
    email,
    name,
    role,
    passwordHash: bytesToBase64(hash),
    salt: bytesToBase64(salt),
    iterations: PBKDF2_ITERATIONS,
    updatedAt: new Date().toISOString(),
  };
}

export function verifyCredentialPassword(password: string, credential: Credential): boolean {
  try {
    const salt = base64ToBytes(credential.salt);
    const hash = pbkdf2Sha256(password, salt, credential.iterations);
    return timingSafeEqualStrings(bytesToBase64(hash), credential.passwordHash);
  } catch {
    return false;
  }
}
