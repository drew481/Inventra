import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  Loader2,
  PackagePlus,
  Pencil,
  Sparkles,
} from 'lucide-react';
import type { Product, ProductInput } from '../types';
import { useApp } from '../context/AppContext';
import {
  CATEGORIES,
  CONTENT_UNITS,
  CONTENT_UNIT_LABELS,
  PURPOSES,
  UNITS,
  UNIT_LABELS,
  isDiscreteUnit,
} from '../lib/catalog';
import { formatContent, formatQty, parseDecimalInput } from '../lib/format';
import {
  getAllCategories,
  suggestNextCode,
  validateProductInput,
} from '../lib/product-utils';
import {
  AppError,
  createProduct,
  setProductActive,
  updateProduct,
} from '../lib/repo';
import { Modal } from './Modal';

interface ProductFormModalProps {
  product: Product | null;
  products: Product[];
  onClose: () => void;
}

export function ProductFormModal({ product, products, onClose }: ProductFormModalProps) {
  const { session, currency, toast } = useApp();
  const isEdit = Boolean(product);
  const [code, setCode] = useState(product?.code ?? '');
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [category, setCategory] = useState(product?.category ?? '');
  const [purpose, setPurpose] = useState(product?.purpose ?? 'Venta');
  const [unit, setUnit] = useState(product?.unit ?? 'Unidad');
  const [contentQuantity, setContentQuantity] = useState(
    product && product.contentQuantity > 0 ? String(product.contentQuantity).replace('.', ',') : '',
  );
  const [contentUnit, setContentUnit] = useState(product?.contentUnit || 'ml');
  const [price, setPrice] = useState(product ? String(product.price) : '');
  const [minStock, setMinStock] = useState(product ? String(product.minStock) : '5');
  const [initialStock, setInitialStock] = useState('0');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);

  const categories = getAllCategories(products, CATEGORIES);
  const discrete = isDiscreteUnit(unit);
  const decimalStepHint = discrete ? 'Cantidad entera' : 'Puedes usar decimales (ej. 2,5)';
  const parsedContentPreview = contentQuantity.trim() === '' ? 0 : parseDecimalInput(contentQuantity);
  const contentPreview =
    parsedContentPreview && parsedContentPreview > 0
      ? formatContent({ contentQuantity: parsedContentPreview, contentUnit })
      : '';

  const handleClose = () => {
    if (saving || changingStatus) return;
    onClose();
  };

  const requireActor = () => {
    if (!session || session.role !== 'admin') {
      setError('Solo un administrador puede crear o editar productos. Inicia sesión como administrador.');
      return null;
    }
    return { email: session.email, name: session.name, role: session.role };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const actor = requireActor();
    if (!actor) return;

    const priceValue = parseDecimalInput(price);
    if (priceValue === null) {
      setError('Ingresa un precio válido (mayor o igual a cero).');
      return;
    }
    const minValue = minStock.trim() === '' ? 0 : parseDecimalInput(minStock);
    if (minValue === null) {
      setError('Ingresa un stock mínimo válido (mayor o igual a cero).');
      return;
    }
    let initialValue: number | undefined;
    if (!isEdit) {
      const parsedInitial = initialStock.trim() === '' ? 0 : parseDecimalInput(initialStock);
      if (parsedInitial === null) {
        setError('Ingresa un stock inicial válido (mayor o igual a cero).');
        return;
      }
      initialValue = parsedInitial;
    }
    const contentValue = contentQuantity.trim() === '' ? 0 : parseDecimalInput(contentQuantity);
    if (contentValue === null || contentValue < 0) {
      setError('Ingresa una cantidad de contenido válida (mayor que cero) o déjala vacía.');
      return;
    }

    const input: ProductInput = {
      code,
      name,
      description,
      category,
      purpose,
      unit,
      contentQuantity: contentValue,
      contentUnit: contentValue > 0 ? contentUnit : '',
      price: priceValue,
      minStock: minValue,
      ...(isEdit ? {} : { initialStock: initialValue }),
    };

    const validationError = validateProductInput(input, products, product?.id);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSaving(true);
    try {
      if (isEdit && product) {
        const result = await updateProduct(product.id, input, actor);
        if (result.changes.length === 0) {
          toast('info', 'No hay cambios por guardar.');
        } else {
          toast('success', `Cambios guardados en "${result.product.name}".`);
        }
      } else {
        const created = await createProduct(input, actor);
        toast('success', `Producto creado: "${created.name}".`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof AppError ? err.message : 'No se pudo guardar el producto. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSuggestCode = () => {
    const suggestion = suggestNextCode(category, products);
    setCode(suggestion);
    setError(null);
  };

  const handleArchive = async () => {
    if (!product) return;
    setError(null);
    if (product.stock > 0) {
      setConfirmArchive(false);
      setError(
        `Para archivar "${product.name}" primero debes dejar su stock en cero registrando una baja o salida. Stock actual: ${formatQty(product.stock)} ${product.unit}.`,
      );
      return;
    }
    setConfirmArchive(true);
  };

  const confirmArchiveAction = async () => {
    if (!product) return;
    const actor = requireActor();
    if (!actor) return;
    setChangingStatus(true);
    setError(null);
    try {
      await setProductActive(product.id, false, actor);
      toast('success', `"${product.name}" fue archivado. Su historial se conserva.`);
      onClose();
    } catch (err) {
      setError(err instanceof AppError ? err.message : 'No se pudo archivar el producto.');
      setConfirmArchive(false);
    } finally {
      setChangingStatus(false);
    }
  };

  const handleReactivate = async () => {
    if (!product) return;
    const actor = requireActor();
    if (!actor) return;
    setChangingStatus(true);
    setError(null);
    try {
      await setProductActive(product.id, true, actor);
      toast('success', `"${product.name}" está activo nuevamente.`);
      onClose();
    } catch (err) {
      setError(err instanceof AppError ? err.message : 'No se pudo reactivar el producto.');
    } finally {
      setChangingStatus(false);
    }
  };

  const busy = saving || changingStatus;

  const footer = confirmArchive && product ? (
    <div className="confirm-archive">
      <div>
        <strong>¿Archivar “{product.name}”?</strong>
        <p>Dejará de mostrarse en el catálogo y no admitirá movimientos hasta que lo reactives.</p>
      </div>
      <div className="confirm-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setConfirmArchive(false)}
          disabled={changingStatus}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="btn btn-danger btn-sm"
          onClick={confirmArchiveAction}
          disabled={changingStatus}
        >
          {changingStatus ? <Loader2 size={16} className="spin" /> : <Archive size={16} />}
          Sí, archivar
        </button>
      </div>
    </div>
  ) : (
    <div className="modal-foot-split">
      <div className="modal-foot-left">
        {isEdit && product?.active && (
          <button
            type="button"
            className="btn btn-ghost-danger btn-sm"
            onClick={handleArchive}
            disabled={busy}
          >
            <Archive size={16} /> Archivar producto
          </button>
        )}
        {isEdit && product && !product.active && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleReactivate}
            disabled={busy}
          >
            {changingStatus ? <Loader2 size={16} className="spin" /> : <ArchiveRestore size={16} />}
            Reactivar producto
          </button>
        )}
      </div>
      <div className="modal-foot-actions">
        <button type="button" className="btn btn-secondary" onClick={handleClose} disabled={busy}>
          Cancelar
        </button>
        <button type="submit" form="product-form" className="btn btn-primary" disabled={busy}>
          {saving ? <Loader2 size={17} className="spin" /> : isEdit ? <Pencil size={16} /> : <PackagePlus size={17} />}
          {saving ? 'Guardando…' : isEdit ? 'Guardar cambios' : 'Crear producto'}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      title={isEdit ? 'Editar producto' : 'Nuevo producto'}
      subtitle={
        isEdit
          ? 'Actualiza la información del producto. El stock solo cambia con movimientos.'
          : 'Completa los datos para agregarlo al inventario.'
      }
      icon={isEdit ? <Pencil size={20} /> : <PackagePlus size={20} />}
      onClose={handleClose}
      footer={footer}
      size="lg"
    >
      <form id="product-form" className="form-grid" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="product-code">Código del producto *</label>
          <div className="input-with-button">
            <input
              id="product-code"
              className="input code-input"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="Ej. ALM-007"
              maxLength={40}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleSuggestCode} title="Generar código según la categoría">
              <Sparkles size={15} /> Sugerir
            </button>
          </div>
          <small className="field-hint">Debe ser único. Se guarda en mayúsculas.</small>
        </div>

        <div className="field">
          <label htmlFor="product-name">Nombre del producto *</label>
          <input
            id="product-name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Ej. Café molido premium 500 g"
            maxLength={160}
            autoComplete="off"
            autoFocus
          />
        </div>

        <div className="field">
          <label htmlFor="product-category">Categoría *</label>
          <input
            id="product-category"
            className="input"
            list="product-category-options"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            placeholder="Selecciona o escribe una categoría"
            maxLength={80}
            autoComplete="off"
          />
          <datalist id="product-category-options">
            {categories.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          <small className="field-hint">Puedes elegir una existente o escribir una nueva clasificación.</small>
        </div>

        <div className="field">
          <label htmlFor="product-purpose">Finalidad *</label>
          <select
            id="product-purpose"
            className="input"
            value={purpose}
            onChange={(event) => setPurpose(event.target.value)}
          >
            {PURPOSES.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
          <small className="field-hint">Solo la finalidad «Venta» con stock disponible aparece como disponible para la venta.</small>
        </div>

        <div className="field">
          <label htmlFor="product-unit">Unidad de medida *</label>
          <select id="product-unit" className="input" value={unit} onChange={(event) => setUnit(event.target.value)}>
            {UNITS.map((item) => (
              <option key={item} value={item}>
                {UNIT_LABELS[item] ?? item}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label htmlFor="product-content-quantity">
            Contenido del envase <span className="optional">(opcional)</span>
          </label>
          <div className="content-input-row">
            <input
              id="product-content-quantity"
              className="input"
              inputMode="decimal"
              value={contentQuantity}
              onChange={(event) => setContentQuantity(event.target.value)}
              placeholder="Ej. 500"
              maxLength={12}
              autoComplete="off"
            />
            <select
              id="product-content-unit"
              className="input"
              value={contentUnit}
              onChange={(event) => setContentUnit(event.target.value)}
              aria-label="Unidad de contenido"
            >
              {CONTENT_UNITS.map((item) => (
                <option key={item} value={item}>
                  {CONTENT_UNIT_LABELS[item] ?? item}
                </option>
              ))}
            </select>
          </div>
          <small className="field-hint">
            {contentPreview
              ? `Se mostrará como «${contentPreview}» por ${unit.toLowerCase()}.`
              : '¿Cuánto trae cada envase? Ej.: detergente líquido de 500 ml, 120 ml, 160 ml o 1 L; café de 500 g. Déjalo vacío si no aplica.'}
          </small>
        </div>

        <div className="field">
          <label htmlFor="product-price">Precio unitario *</label>
          <div className="input-affix">
            <input
              id="product-price"
              className="input"
              inputMode="decimal"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              placeholder="0,00"
              autoComplete="off"
            />
            <span className="affix">{currency}</span>
          </div>
        </div>

        <div className="field">
          {isEdit && product ? (
            <>
              <label>Stock actual</label>
              <div className="readonly-box">
                <strong>
                  {formatQty(product.stock)} {product.unit}
                </strong>
                <span>Se modifica con entradas, salidas y bajas</span>
              </div>
            </>
          ) : (
            <>
              <label htmlFor="product-initial-stock">Stock inicial</label>
              <div className="input-affix">
                <input
                  id="product-initial-stock"
                  className="input"
                  inputMode="decimal"
                  value={initialStock}
                  onChange={(event) => setInitialStock(event.target.value)}
                  placeholder="0"
                  autoComplete="off"
                />
                <span className="affix">{unit}</span>
              </div>
              <small className="field-hint">
                {initialStock.trim() !== '' && initialStock.trim() !== '0'
                  ? 'Se registrará una entrada por «Stock inicial» en el historial.'
                  : decimalStepHint}
              </small>
            </>
          )}
        </div>

        <div className="field">
          <label htmlFor="product-min-stock">Stock mínimo de alerta</label>
          <div className="input-affix">
            <input
              id="product-min-stock"
              className="input"
              inputMode="decimal"
              value={minStock}
              onChange={(event) => setMinStock(event.target.value)}
              placeholder="0"
              autoComplete="off"
            />
            <span className="affix">{unit}</span>
          </div>
          <small className="field-hint">{decimalStepHint}. Se avisará cuando el stock esté en este nivel o por debajo.</small>
        </div>

        <div className="field span-2">
          <label htmlFor="product-description">
            Descripción <span className="optional">(opcional)</span>
          </label>
          <textarea
            id="product-description"
            className="input textarea"
            rows={3}
            maxLength={600}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Detalles, presentación, proveedor o uso del producto…"
          />
        </div>

        {error && (
          <div className="form-error span-2" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}
      </form>
    </Modal>
  );
}
