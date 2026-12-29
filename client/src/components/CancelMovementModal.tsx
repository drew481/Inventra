import { useState, type FormEvent } from 'react';
import { AlertCircle, AlertTriangle, Ban, Loader2 } from 'lucide-react';
import type { Movement, Product } from '../types';
import { useApp } from '../context/AppContext';
import { isDiscreteUnit, roundQty } from '../lib/catalog';
import { formatDateTime, formatQty } from '../lib/format';
import { AppError, cancelMovement } from '../lib/repo';
import { Modal } from './Modal';

const TYPE_LABEL: Record<Movement['type'], string> = {
  entrada: 'Entrada',
  salida: 'Salida',
  baja: 'Baja',
};

interface CancelMovementModalProps {
  movement: Movement;
  product: Product | null;
  onClose: () => void;
  onCancelled?: (movementId: string, productId: string) => void;
}

export function CancelMovementModal({ movement, product, onClose, onCancelled }: CancelMovementModalProps) {
  const { session, toast } = useApp();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isStaff = session?.role === 'admin' || session?.role === 'worker';
  const newStock = product ? roundQty(product.stock - Number(movement.delta || 0)) : null;
  const resultingStock = newStock !== null ? Math.max(0, newStock) : null;
  const insufficient = newStock !== null && newStock < -1e-9;
  const archived = Boolean(product && !product.active);
  const typeLabel = TYPE_LABEL[movement.type];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    if (!isStaff || !session) {
      setError('Inicia sesión como administrador o trabajador para anular movimientos.');
      return;
    }
    if (!reason.trim()) {
      setError('Indica el motivo de la anulación.');
      return;
    }
    setSaving(true);
    try {
      const result = await cancelMovement(movement.id, reason, { email: session.email, name: session.name });
      toast(
        'success',
        `Se anuló la ${typeLabel.toLowerCase()} de ${formatQty(movement.quantity)} ${product?.unit ?? ''} de «${result.movement.productName}». Stock actualizado.`.replace(/\s+/g, ' '),
      );
      onCancelled?.(movement.id, movement.productId);
      onClose();
    } catch (err) {
      setError(err instanceof AppError ? err.message : 'No se pudo anular el movimiento. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Anular ${typeLabel.toLowerCase()}`}
      subtitle="El movimiento no se borra: queda marcado como anulado y el stock se revierte."
      icon={<Ban size={20} />}
      onClose={() => {
        if (!saving) onClose();
      }}
      size="sm"
      footer={
        <div className="modal-foot-actions modal-foot-right">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
            Volver
          </button>
          <button
            type="submit"
            form="cancel-movement-form"
            className="btn btn-danger"
            disabled={saving || !isStaff || insufficient || archived}
          >
            {saving ? <Loader2 size={16} className="spin" /> : <Ban size={16} />}
            {saving ? 'Anulando…' : 'Anular movimiento'}
          </button>
        </div>
      }
    >
      <form id="cancel-movement-form" className="cancel-form" onSubmit={handleSubmit} noValidate>
        <div className="cancel-summary">
          <div className="cancel-summary-row">
            <span>Tipo</span>
            <strong>{typeLabel}</strong>
          </div>
          <div className="cancel-summary-row">
            <span>Producto</span>
            <strong>{movement.productName || product?.name || 'Producto'}</strong>
          </div>
          <div className="cancel-summary-row">
            <span>Cantidad</span>
            <strong>
              {movement.type === 'entrada' ? '+' : '−'}
              {formatQty(movement.quantity)} {product?.unit ?? ''}
            </strong>
          </div>
          <div className="cancel-summary-row">
            <span>Registrado</span>
            <strong>{formatDateTime(movement.createdAt)}</strong>
          </div>
          {movement.reason && (
            <div className="cancel-summary-row">
              <span>Motivo original</span>
              <strong>{movement.reason}</strong>
            </div>
          )}
          {product && (
            <div className="cancel-summary-row cancel-stock-row">
              <span>Stock</span>
              <strong>
                {formatQty(product.stock)} {product.unit}
                <span className="cancel-stock-arrow">→</span>
                {formatQty(resultingStock ?? product.stock)} {product.unit}
              </strong>
            </div>
          )}
        </div>

        {!isDiscreteUnit(product?.unit ?? '') && product && (
          <p className="cancel-note">
            El stock se ajustará automáticamente al revertir esta {typeLabel.toLowerCase()}.
          </p>
        )}

        {insufficient && (
          <div className="form-error" role="alert">
            <AlertTriangle size={18} />
            <span>
              No se puede anular: el stock actual ({formatQty(product?.stock ?? 0)} {product?.unit}) no alcanza para
              revertir esta {typeLabel.toLowerCase()} de {formatQty(movement.quantity)} {product?.unit}.
            </span>
          </div>
        )}
        {archived && (
          <div className="form-error" role="alert">
            <AlertTriangle size={18} />
            <span>El producto está archivado. Reactívalo antes de anular sus movimientos.</span>
          </div>
        )}

        <div className="field">
          <label htmlFor="cancel-reason">Motivo de la anulación *</label>
          <textarea
            id="cancel-reason"
            className="input textarea"
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
            placeholder="Ej. Se registró por error, cantidad equivocada, producto incorrecto…"
            disabled={saving}
            autoFocus
          />
          <small className="field-hint">Quedará guardado en el historial junto con tu nombre y la fecha.</small>
        </div>

        {error && (
          <div className="form-error" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
