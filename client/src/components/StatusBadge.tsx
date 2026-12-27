import type { Product } from '../types';
import { getProductStatus, type ProductStatus } from '../lib/product-utils';

interface StatusBadgeProps {
  status?: ProductStatus;
  product?: Product;
}

export function StatusBadge({ status, product }: StatusBadgeProps) {
  const resolved = status ?? (product ? getProductStatus(product) : null);
  if (!resolved) return null;
  return (
    <span className={`status-badge tone-${resolved.tone}`}>
      <span className="status-dot" aria-hidden="true" />
      {resolved.label}
    </span>
  );
}
