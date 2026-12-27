import { APP_NAME } from '../lib/catalog';

interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 36, className = '' }: BrandMarkProps) {
  return (
    <span
      className={`brand-mark ${className}`.trim()}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" width={size} height={size} fill="none" xmlns="http://www.w3.org/2000/svg">
        <polygon points="24,10 38,17 24,24 10,17" fill="#ffffff" />
        <polygon points="10,17 24,24 24,39 10,32" fill="#ffffff" opacity="0.78" />
        <polygon points="38,17 24,24 24,39 38,32" fill="#ffffff" opacity="0.52" />
        <circle cx="38" cy="10.5" r="4" fill="#fbbf24" />
      </svg>
    </span>
  );
}

interface LogoProps {
  light?: boolean;
  compact?: boolean;
  size?: number;
  subtitle?: string;
}

export function Logo({ light = false, compact = false, size = 36, subtitle }: LogoProps) {
  return (
    <div className={`brand ${light ? 'brand-light' : ''}`}>
      <BrandMark size={size} />
      {!compact && (
        <div className="brand-copy">
          <span className="brand-name">
            {APP_NAME}
            <span className="brand-dot">.</span>
          </span>
          {subtitle && <span className="brand-sub">{subtitle}</span>}
        </div>
      )}
    </div>
  );
}
