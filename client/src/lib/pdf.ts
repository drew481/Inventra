import type { InventoryFilters, Product } from '../types';
import { CONTENT_UNIT_LABELS, UNIT_LABELS } from './catalog';
import { formatContent, formatMoney } from './format';

export interface StockPdfResult {
  filename: string;
  count: number;
  totalValue: number;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function moneyNumber(value: number): string {
  return new Intl.NumberFormat('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

function describeFilters(filters: InventoryFilters, currency: string): string {
  const parts: string[] = [];
  if (filters.search.trim()) parts.push(`Búsqueda: "${filters.search.trim()}"`);
  if (filters.category !== 'all') parts.push(`Categoría: ${filters.category}`);
  if (filters.purpose !== 'all') parts.push(`Finalidad: ${filters.purpose}`);
  if (filters.unit !== 'all') parts.push(`Unidad: ${UNIT_LABELS[filters.unit] ?? filters.unit}`);
  if (filters.contentUnit !== 'all') {
    parts.push(
      filters.contentUnit === 'none'
        ? 'Contenido: sin contenido'
        : `Contenido: ${CONTENT_UNIT_LABELS[filters.contentUnit] ?? filters.contentUnit}`,
    );
  }
  if (filters.priceMin.trim() !== '') parts.push(`Precio mín.: ${filters.priceMin.trim()} ${currency}`);
  if (filters.priceMax.trim() !== '') parts.push(`Precio máx.: ${filters.priceMax.trim()} ${currency}`);
  const availabilityLabels: Record<InventoryFilters['availability'], string> = {
    all: '',
    on_sale: 'Disponibles para venta',
    in_stock: 'Con stock',
    critical: 'Stock crítico',
    low: 'Stock bajo',
    out: 'Agotados',
  };
  if (filters.availability !== 'all') parts.push(`Disponibilidad: ${availabilityLabels[filters.availability]}`);
  return parts.length > 0 ? parts.join(' · ') : 'Sin filtros adicionales (catálogo completo)';
}

/**
 * Genera y descarga un PDF con los productos activos que tienen existencias (stock > 0),
 * respetando los filtros y el orden actuales del catálogo. Funciona sin conexión.
 */
export async function exportStockPdf(
  products: Product[],
  filters: InventoryFilters,
  currency: string,
): Promise<StockPdfResult> {
  const rows = products.filter((product) => product.active && Number(product.stock) > 0);
  if (rows.length === 0) {
    return { filename: '', count: 0, totalValue: 0 };
  }

  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const now = new Date();
  const dateLabel = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short' }).format(now);
  const totalValue = rows.reduce((sum, product) => sum + product.stock * product.price, 0);
  const filterText = describeFilters(filters, currency);

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('Inventra · Productos con existencias', marginX, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Generado: ${dateLabel}`, marginX, 21.5);
  doc.text(
    `Productos listados: ${rows.length} · Valor total del stock: ${moneyNumber(totalValue)} ${currency}`,
    marginX,
    26.5,
  );
  doc.setFontSize(8);
  doc.text(`Filtros aplicados: ${filterText}`, marginX, 31.5, { maxWidth: pageWidth - marginX * 2 });

  autoTable(doc, {
    startY: 36,
    head: [
      [
        'Código',
        'Producto',
        'Categoría',
        'Finalidad',
        'Unidad',
        'Contenido',
        'Stock',
        'Precio',
        'Valor',
      ],
    ],
    body: rows.map((product) => [
      product.code,
      product.name,
      product.category,
      product.purpose,
      UNIT_LABELS[product.unit] ?? product.unit,
      formatContent(product) || '—',
      `${new Intl.NumberFormat('es-EC', { maximumFractionDigits: 3 }).format(product.stock)} ${product.unit}`,
      `${moneyNumber(product.price)} ${currency}`,
      `${moneyNumber(product.stock * product.price)} ${currency}`,
    ]),
    theme: 'grid',
    margin: { top: 36, left: marginX, right: marginX, bottom: 16 },
    styles: {
      font: 'helvetica',
      fontSize: 8,
      cellPadding: 2.6,
      overflow: 'linebreak',
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 118, 110],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8.2,
    },
    alternateRowStyles: { fillColor: [244, 248, 247] },
    columnStyles: {
      0: { cellWidth: 23, fontStyle: 'bold' },
      1: { cellWidth: 'auto' },
      2: { cellWidth: 34 },
      3: { cellWidth: 22 },
      4: { cellWidth: 20 },
      5: { cellWidth: 20 },
      6: { cellWidth: 22, halign: 'right' },
      7: { cellWidth: 26, halign: 'right' },
      8: { cellWidth: 28, halign: 'right' },
    },
    didDrawPage: () => {
      const page = doc.getCurrentPageInfo().pageNumber;
      if (page > 1) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Inventra · Productos con existencias', marginX, 9);
        doc.text(`Generado: ${dateLabel}`, pageWidth - marginX, 9, { align: 'right' });
      }
    },
  });

  const pageCount = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 133, 150);
    doc.text(
      'Documento generado por Inventra · Stock al momento de la exportación',
      marginX,
      pageHeight - 7,
    );
    doc.text(`Página ${page} de ${pageCount}`, pageWidth - marginX, pageHeight - 7, { align: 'right' });
  }

  const filename = `inventra-existencias-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}.pdf`;

  // En celulares compatibles se abre el menú para guardar/compartir el PDF; en PC se descarga.
  let shared = false;
  try {
    const isTouchDevice =
      typeof navigator !== 'undefined' && (navigator.maxTouchPoints > 0 || /Android|iPhone|iPad/i.test(navigator.userAgent));
    const nav = navigator as Navigator & {
      canShare?: (data?: { files?: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
    };
    if (isTouchDevice && typeof File !== 'undefined' && typeof nav.canShare === 'function' && typeof nav.share === 'function') {
      const file = new File([doc.output('blob')], filename, { type: 'application/pdf' });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: 'Inventra · Productos con existencias' });
        shared = true;
      }
    }
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') {
      // El usuario cerró el menú de compartir: el PDF ya fue generado, no es un error.
      return { filename, count: rows.length, totalValue };
    }
    shared = false;
  }

  if (!shared) {
    doc.save(filename);
  }
  return { filename, count: rows.length, totalValue };
}

/** Ejemplo de importe formateado para el PDF (se conserva para pruebas/uso futuro). */
export function pdfMoney(value: number, currency: string): string {
  return formatMoney(value, currency);
}
