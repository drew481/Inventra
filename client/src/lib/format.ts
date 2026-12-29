import { CURRENCIES } from './catalog';

const numberFormatter = new Intl.NumberFormat('es-EC', { maximumFractionDigits: 3 });

export function formatQty(value: number | string | null | undefined): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return numberFormatter.format(num);
}

export function formatUnitQty(value: number | string | null | undefined, unit: string): string {
  return `${formatQty(value)} ${unit}`;
}

/** Devuelve "500 ml" o "1,5 L" si el producto tiene contenido registrado; si no, "". */
export function formatContent(
  product: { contentQuantity?: number | null; contentUnit?: string | null } | null | undefined,
): string {
  if (!product) return '';
  const qty = Number(product.contentQuantity || 0);
  const unit = (product.contentUnit || '').trim();
  if (!Number.isFinite(qty) || qty <= 0 || !unit) return '';
  return `${formatQty(qty)} ${unit}`;
}

export function getCurrencyInfo(code: string) {
  return CURRENCIES.find((item) => item.code === code) ?? CURRENCIES[0];
}

export function formatMoney(value: number | string | null | undefined, currency = 'USD'): string {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  const info = getCurrencyInfo(currency);
  try {
    return new Intl.NumberFormat(info.locale, {
      style: 'currency',
      currency: info.code,
    }).format(safe);
  } catch {
    return `$${safe.toFixed(2)}`;
  }
}

export function formatMoneyCompact(value: number, currency = 'USD'): string {
  const info = getCurrencyInfo(currency);
  try {
    return new Intl.NumberFormat(info.locale, {
      style: 'currency',
      currency: info.code,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return formatMoney(value, currency);
  }
}

const dateTimeFormatter = new Intl.DateTimeFormat('es-ES', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat('es-ES', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const longDateFormatter = new Intl.DateTimeFormat('es-ES', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const monthYearFormatter = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

function safeDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTime(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return dateTimeFormatter.format(date).replace(',', ' ·');
}

export function formatDate(iso: string | null | undefined): string {
  const date = safeDate(iso);
  if (!date) return '—';
  return dateFormatter.format(date).replace('.', '');
}

export function formatLongDate(date = new Date()): string {
  const text = longDateFormatter.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatMonthYear(date = new Date()): string {
  const text = monthYearFormatter.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatRelative(iso: string | null | undefined, now = Date.now()): string {
  const date = safeDate(iso);
  if (!date) return 'Nunca';
  const diff = now - date.getTime();
  if (diff < 0) return 'hace un momento';
  const seconds = Math.floor(diff / 1000);
  if (seconds < 45) return 'hace un momento';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 7) return `hace ${days} días`;
  return formatDate(iso);
}

/** Fecha local en formato YYYY-MM-DD (para inputs date) */
export function toDateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '-');
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

export function getInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

/** Convierte texto numérico con coma o punto decimal. Devuelve null si no es válido. */
export function parseDecimalInput(value: string): number | null {
  const normalized = value.trim().replace(/\s/g, '').replace(',', '.');
  if (normalized === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}
