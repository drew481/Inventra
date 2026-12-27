import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  KeyRound,
  LogIn,
  PackagePlus,
  PackageX,
  Pencil,
  type LucideIcon,
} from 'lucide-react';
import type { ActivityAction } from '../types';

export type GlyphTone = 'success' | 'info' | 'danger' | 'violet' | 'neutral' | 'warning' | 'brand';

interface ActivityMeta {
  label: string;
  tone: GlyphTone;
  icon: LucideIcon;
}

const DEFAULT_META: ActivityMeta = { label: 'Actividad', tone: 'neutral', icon: Pencil };

export const ACTIVITY_META: Record<ActivityAction, ActivityMeta> = {
  entrada: { label: 'Entrada registrada', tone: 'success', icon: ArrowDownToLine },
  salida: { label: 'Salida registrada', tone: 'info', icon: ArrowUpFromLine },
  baja: { label: 'Baja registrada', tone: 'danger', icon: PackageX },
  producto_creado: { label: 'Producto creado', tone: 'brand', icon: PackagePlus },
  producto_editado: { label: 'Producto editado', tone: 'violet', icon: Pencil },
  producto_archivado: { label: 'Producto archivado', tone: 'warning', icon: Archive },
  producto_reactivado: { label: 'Producto reactivado', tone: 'success', icon: ArchiveRestore },
  sesion_iniciada: { label: 'Inicio de sesión', tone: 'neutral', icon: LogIn },
  password_cambiado: { label: 'Contraseña actualizada', tone: 'warning', icon: KeyRound },
};

export function getActivityMeta(action: ActivityAction | string): ActivityMeta {
  return (ACTIVITY_META as Record<string, ActivityMeta>)[action] ?? DEFAULT_META;
}

export function ActivityGlyph({
  action,
  size = 'md',
}: {
  action: ActivityAction | string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const meta = getActivityMeta(action);
  const Icon = meta.icon;
  const iconSize = size === 'sm' ? 15 : size === 'lg' ? 20 : 17;
  return (
    <span className={`glyph glyph-${size} tone-${meta.tone}`} aria-hidden="true">
      <Icon size={iconSize} strokeWidth={2.1} />
    </span>
  );
}
