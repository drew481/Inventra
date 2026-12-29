import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { BASE, launch, shot, waitFor } from './helpers.mjs';

const EMAIL = 'admin@inventra.local';
const DEFAULT_PASSWORD = 'Admin123!';
const NEW_PASSWORD = 'ClaveSegura2026';
const CODE = 'E2E-001';
const BASE_NAME = 'Producto Prueba E2E';
const NAME = 'Producto Prueba E2E editado';
const CANCEL_CODE = 'E2E-002';
const CANCEL_NAME = 'Producto Anulable E2E';
const WORKER_NAME = 'Trabajador E2E';
const WORKER_EMAIL = 'trabajador.e2e@inventra.local';
const WORKER_PASSWORD = 'Trabajo123';
const WORKER_NEW_PASSWORD = 'NuevaClave456';

const results = [];
let failures = 0;
function check(name, condition, extra = '') {
  const ok = Boolean(condition);
  if (!ok) failures += 1;
  results.push({ ok, name, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  →  ${extra}` : ''}`);
  return ok;
}
function section(title) {
  console.log(`\n========== ${title} ==========`);
}

/* ------------------------------ API helpers ------------------------------ */
async function apiLogin(password = DEFAULT_PASSWORD) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`apiLogin ${res.status}: ${JSON.stringify(data)}`);
  return data;
}
async function apiSync(token, body) {
  const res = await fetch(`${BASE}/api/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`apiSync ${res.status}: ${JSON.stringify(data)}`);
  return data;
}
async function publicCatalog() {
  const res = await fetch(`${BASE}/api/public/catalog`);
  if (!res.ok) throw new Error(`public catalog ${res.status}`);
  return res.json();
}
async function serverProduct(code) {
  const catalog = await publicCatalog();
  return catalog.products.find((p) => p.code === code) || null;
}
async function waitServerStock(code, stock, label) {
  return waitFor(async () => {
    const p = await serverProduct(code);
    return p && Math.abs(Number(p.stock) - stock) < 1e-6 ? p : false;
  }, { timeout: 25000, interval: 350, label: label || `${code} stock servidor = ${stock}` });
}

/* ------------------------------ UI helpers ------------------------------- */
const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();
async function pill(page) {
  return clean(await page.textContent('.sync-pill'));
}
async function waitPill(page, regex, label, timeout = 25000) {
  return waitFor(async () => {
    const text = await pill(page);
    return regex.test(text) && !/Sincronizando/.test(text) ? text : false;
  }, { timeout, interval: 250, label: label || `sync pill ${regex}` });
}
async function go(page, label) {
  await page.click(`.sidebar .nav-item:has-text("${label}")`);
  await page.waitForTimeout(350);
}
async function toastTexts(page) {
  return page.$$eval('.toast-message', (els) => els.map((el) => el.textContent || ''));
}
async function waitToast(page, text, timeout = 8000) {
  return waitFor(async () => {
    const toasts = await toastTexts(page);
    const found = toasts.find((t) => t.includes(text));
    return found || false;
  }, { timeout, interval: 150, label: `toast "${text}"` });
}
async function searchInventory(page, text) {
  await page.fill('.filter-card .search-input', text);
  await page.waitForTimeout(350);
}
async function resultsCount(page) {
  const raw = await page.textContent('.results-bar');
  return Number((clean(raw).match(/^(\d+)/) || [])[1] || 0);
}
async function rowText(page, index = 0) {
  return clean(await page.locator('.data-table tbody tr').nth(index).innerText());
}
async function pickMovementProduct(page, namePart) {
  const value = await page.$$eval('#movement-product option', (options, needle) => {
    const found = options.find((option) => (option.textContent || '').includes(needle));
    return found ? found.value : '';
  }, namePart);
  if (!value) throw new Error(`No se encontró la opción de producto "${namePart}"`);
  await page.selectOption('#movement-product', value);
  await page.waitForTimeout(250);
  return value;
}
async function submitMovement(page, typeLabel) {
  await page.click(`.segmented-btn:has-text("${typeLabel}")`);
  await page.waitForTimeout(150);
}
async function waitFlash(page, text, timeout = 6000) {
  return waitFor(async () => {
    const el = page.locator('.movement-form .form-success');
    if ((await el.count()) === 0) return false;
    const content = clean(await el.first().innerText());
    return content.includes(text) ? content : false;
  }, { timeout, interval: 120, label: `flash "${text}"` });
}

async function getServerState(token) {
  return apiSync(token, { since: 0, products: [], movements: [], activities: [] });
}
async function exportPdf(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20000 }),
    page.click('.inventory-page .heading-actions button:has-text("Exportar PDF")'),
  ]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inventra-pdf-'));
  const file = path.join(dir, download.suggestedFilename());
  await download.saveAs(file);
  const buffer = fs.readFileSync(file);
  fs.rmSync(dir, { recursive: true, force: true });
  return { filename: download.suggestedFilename(), buffer };
}
/** Extrae el texto de los flujos FlateDecode de un PDF generado por jsPDF (para comprobar su contenido). */
function extractPdfText(buffer) {
  const raw = buffer.toString('latin1');
  const parts = [];
  let index = 0;
  while (index < raw.length) {
    const start = raw.indexOf('stream', index);
    if (start === -1) break;
    if (raw.slice(Math.max(0, start - 3), start) === 'end') {
      index = start + 6;
      continue;
    }
    let dataStart = start + 6;
    if (raw[dataStart] === '\r') dataStart += 1;
    if (raw[dataStart] === '\n') dataStart += 1;
    const end = raw.indexOf('endstream', dataStart);
    if (end === -1) break;
    const slice = buffer.subarray(dataStart, end);
    try {
      parts.push(zlib.inflateSync(slice).toString('latin1'));
    } catch {
      // jsPDF sin compresión: el contenido del flujo está en texto plano.
      parts.push(slice.toString('latin1'));
    }
    index = end + 9;
  }
  return parts.join('\n');
}

const { browser, context, page, problems } = await launch();

try {
  /* ====================================================================== */
  section('1. Inicio de sesión y panel');
  const connectInfoRes = await fetch(`${BASE}/api/connect-info`);
  const connectInfo = await connectInfoRes.json().catch(() => ({}));
  check(
    'API connect-info devuelve URL preferida y payload QR',
    connectInfoRes.ok && /^https?:\/\//.test(connectInfo.preferredUrl || '') && String(connectInfo.qrPayload || '').startsWith('inventra://server?url='),
    JSON.stringify(connectInfo).slice(0, 220),
  );
  const qrSvgRes = await fetch(`${BASE}/api/connect/qr.svg`);
  const qrSvg = await qrSvgRes.text();
  check(
    'API connect/qr.svg devuelve un SVG',
    qrSvgRes.ok && String(qrSvgRes.headers.get('content-type')).includes('image/svg+xml') && qrSvg.includes('<svg'),
    `${qrSvgRes.status} ${qrSvgRes.headers.get('content-type')}`,
  );

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 20000 });
  check('Acceso pide correo electrónico (admin o trabajador)', clean(await page.textContent('label[for="login-email"]')) === 'Correo electrónico');
  check('Portada explica el control por roles', (await page.locator('text=Control por roles').count()) >= 1);

  /* Escáner QR disponible desde la configuración de servidor del acceso */
  await page.click('.server-toggle');
  await page.waitForSelector('.server-qr-actions button:has-text("Escanear código QR")');
  await page.click('.server-qr-actions button:has-text("Escanear código QR")');
  await page.waitForSelector('.qr-scanner');
  check(
    'Acceso: el escáner QR abre con alternativa manual',
    /Escanear código QR/.test(clean(await page.locator('.modal-head h2').innerText())) && (await page.locator('#qr-manual-url').count()) === 1,
  );
  await page.click('.modal-foot button:has-text("Cerrar")');
  await page.waitForSelector('.qr-scanner', { state: 'detached' });
  await page.click('.server-toggle');

  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'sincronización inicial');
  check('Inicio de sesión admin + sync inicial', true, await pill(page));
  await page.waitForTimeout(300);
  const kpiLabels = await page.$$eval('.kpi-label', (els) => els.map((el) => el.textContent));
  check('KPIs del panel', kpiLabels.length === 4 && kpiLabels.includes('Productos activos'), kpiLabels.join(' / '));
  check('Producto con mayor movimiento visible', /Caja de cartón corrugado/.test(await page.textContent('.top-card-info h3')));
  check('Lista de disponibles para venta visible', (await page.locator('.sale-row').count()) === 5);

  /* ====================================================================== */
  section('2. Inventario, filtros y tabla');
  await go(page, 'Inventario');
  check('Inventario lista 26 productos', (await resultsCount(page)) === 26, `resultados=${await resultsCount(page)}`);
  for (const [width, height] of [[1440, 900], [1366, 768], [1280, 800]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(200);
    const overflow = await page.evaluate(() => {
      const scroller = document.querySelector('.table-scroll');
      return scroller ? { scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth } : null;
    });
    check(`Tabla sin desbordamiento horizontal a ${width}px`, overflow && overflow.scrollWidth <= overflow.clientWidth + 1, JSON.stringify(overflow));
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(200);
  await shot(page, '10-inventory-desktop');

  await searchInventory(page, 'café');
  check('Buscar por nombre "café"', (await resultsCount(page)) === 1 && /Café molido premium/.test(await rowText(page)));
  check(
    'La tabla muestra el contenido por unidad (500 g)',
    clean(await page.locator('.data-table tbody tr .cell-content').first().innerText()) === 'Contenido: 500 g',
    clean(await page.locator('.data-table tbody tr .cell-content').first().innerText()),
  );

  /* Exportar PDF respetando el filtro actual */
  check(
    'Botón Exportar PDF refleja los productos con existencias del filtro',
    /Exportar PDF \(1\)/.test(clean(await page.locator('.inventory-page .heading-actions').innerText())),
    clean(await page.locator('.inventory-page .heading-actions').innerText()),
  );
  const pdfCafe = await exportPdf(page);
  check(
    'PDF descargado con nombre y cabecera válidos',
    /^inventra-existencias-\d{8}-\d{4}\.pdf$/.test(pdfCafe.filename) &&
      pdfCafe.buffer.subarray(0, 5).toString('latin1') === '%PDF-' &&
      pdfCafe.buffer.length > 1500,
    `${pdfCafe.filename} · ${pdfCafe.buffer.length} bytes`,
  );
  const pdfCafeText = extractPdfText(pdfCafe.buffer);
  check(
    'PDF contiene solo el producto filtrado con su contenido',
    /Caf/.test(pdfCafeText) && /ALM-001/.test(pdfCafeText) && /500 g/.test(pdfCafeText) && !/TEC-001/.test(pdfCafeText),
    pdfCafeText.slice(0, 160).replace(/\s+/g, ' '),
  );
  check('Toast de PDF generado', Boolean(await waitToast(page, 'PDF generado con 1 producto con existencias')));

  await searchInventory(page, 'Guantes de seguridad');
  check(
    'Exportar PDF se deshabilita sin productos con existencias',
    (await page.locator('.inventory-page .heading-actions button:has-text("Exportar PDF")').isDisabled()) &&
      /Exportar PDF \(0\)/.test(clean(await page.locator('.inventory-page .heading-actions').innerText())),
    clean(await page.locator('.inventory-page .heading-actions').innerText()),
  );

  await searchInventory(page, 'TEC-00');
  check('Buscar por código "TEC-00"', (await resultsCount(page)) === 4);
  await searchInventory(page, 'no-existe-xyz');
  check('Estado vacío de búsqueda', (await page.locator('.empty-state h3').textContent()) === 'Sin resultados');
  await page.click('.filter-reset');
  await page.waitForTimeout(250);

  /* Filtro por contenido por unidad */
  await page.selectOption('#filter-content-unit', 'ml');
  await page.waitForTimeout(300);
  check('Filtro de contenido por unidad (ml)', (await resultsCount(page)) === 3, `resultados=${await resultsCount(page)}`);
  check('Resultados filtrados por ml muestran su contenido', /ml$/.test(clean(await page.locator('.data-table tbody tr .cell-content').first().innerText())));
  await page.selectOption('#filter-content-unit', 'L');
  await page.waitForTimeout(300);
  check(
    'Filtro de contenido por unidad (L)',
    (await resultsCount(page)) === 1 && /Detergente líquido multiusos 1 L/.test(await rowText(page)),
    `resultados=${await resultsCount(page)}`,
  );
  await page.selectOption('#filter-content-unit', 'none');
  await page.waitForTimeout(300);
  check('Filtro de productos sin contenido', (await resultsCount(page)) === 20, `resultados=${await resultsCount(page)}`);
  await page.click('.filter-reset');
  await page.waitForTimeout(250);

  await page.click('.quick-chip:has-text("Disponibles venta")');
  await page.waitForTimeout(300);
  check('Chip Disponibles venta', (await resultsCount(page)) === 16);
  await page.click('.quick-chip:has-text("Stock crítico")');
  await page.waitForTimeout(300);
  check('Chip Stock crítico', (await resultsCount(page)) === 4);
  await page.click('.quick-chip:has-text("Todos")');
  await page.waitForTimeout(250);

  await page.selectOption('#filter-category', 'Tecnología');
  await page.selectOption('#filter-purpose', 'Venta');
  await page.selectOption('#filter-unit', 'Unidad');
  await page.waitForTimeout(300);
  check('Filtros categoría + finalidad + unidad', (await resultsCount(page)) === 3, `resultados=${await resultsCount(page)}`);
  await page.fill('input[aria-label="Precio mínimo"]', '10');
  await page.waitForTimeout(250);
  check('Filtro precio mínimo', (await resultsCount(page)) === 2);
  await page.fill('input[aria-label="Precio máximo"]', '30');
  await page.waitForTimeout(250);
  check('Filtro precio máximo', (await resultsCount(page)) === 1 && /Mouse inalámbrico/.test(await rowText(page)));
  await page.fill('input[aria-label="Precio máximo"]', '1');
  await page.waitForTimeout(250);
  check('Rango de precio sin coincidencias', (await resultsCount(page)) === 0);
  await page.click('.filter-reset');
  await page.waitForTimeout(250);

  /* ====================================================================== */
  section('3. Crear producto');
  await page.click('.heading-actions .btn:has-text("Nuevo producto")');
  await page.waitForSelector('#product-form');
  await shot(page, '11-product-modal');
  await page.fill('#product-code', 'e2e-001');
  check('Código se guarda en mayúsculas en el campo', (await page.inputValue('#product-code')) === CODE);
  await page.fill('#product-name', BASE_NAME);
  await page.fill('#product-category', 'Pruebas');
  await page.selectOption('#product-purpose', 'Venta');
  await page.selectOption('#product-unit', 'Unidad');
  await page.fill('#product-price', '12,5');
  await page.fill('#product-initial-stock', '10');
  await page.fill('#product-min-stock', '3');
  await page.fill('#product-description', 'Producto creado por la prueba automatizada.');
  check(
    'El formulario pide el contenido del envase (p. ej. pomo de 500 ml)',
    /Contenido del envase/.test(clean(await page.locator('#product-form').innerText())) &&
      /detergente líquido de 500 ml, 120 ml, 160 ml o 1 L/.test(clean(await page.locator('#product-form').innerText())),
  );
  await page.fill('#product-content-quantity', 'abc');
  await page.click('button[form="product-form"]');
  await page.waitForTimeout(250);
  const contentError = clean(await page.locator('#product-form .form-error').innerText());
  check('Valida cantidad de contenido no numérica', /cantidad de contenido válida/.test(contentError), contentError);
  check('No crea el producto con contenido inválido', (await page.locator('#product-form').count()) === 1);
  await page.fill('#product-content-quantity', '500');
  await page.selectOption('#product-content-unit', 'ml');
  await page.waitForTimeout(200);
  check(
    'Vista previa del contenido por unidad',
    /Se mostrará como «500 ml» por unidad/.test(clean(await page.locator('#product-form').innerText())),
    clean(await page.locator('#product-form .field-hint').filter({ hasText: 'Se mostrará' }).innerText().catch(() => '')),
  );
  await page.click('button[form="product-form"]');
  await waitToast(page, 'Producto creado');
  await page.waitForSelector('#product-form', { state: 'detached' });
  check('Producto creado (toast)', true, clean(await toastTexts(page).then((t) => t.join(' | '))));

  await searchInventory(page, CODE);
  let text = await rowText(page);
  check(
    'Producto aparece en inventario con stock inicial 10 y contenido 500 ml',
    /Producto Prueba E2E/.test(text) && /10 Unidad/.test(text) && /\$12,50/.test(text) && /500 ml/.test(text),
    text,
  );
  await waitPill(page, /Sincronizado/, 'sync tras crear');
  let sp = await waitServerStock(CODE, 10, 'stock servidor tras crear');
  check(
    'Servidor recibió el producto (stock 10, precio 12.5, contenido 500 ml)',
    sp && sp.price === 12.5 && sp.category === 'Pruebas' && sp.active === true && sp.contentQuantity === 500 && sp.contentUnit === 'ml',
    JSON.stringify({ price: sp?.price, stock: sp?.stock, category: sp?.category, content: sp?.contentQuantity, unit: sp?.contentUnit }),
  );

  /* ====================================================================== */
  section('4. Editar producto');
  await page.click(`.data-table button[aria-label="Editar ${BASE_NAME}"]`);
  await page.waitForSelector('#product-form');
  const readonlyStock = clean(await page.locator('.readonly-box').innerText());
  check('Stock actual de solo lectura en edición', /10 Unidad/.test(readonlyStock), readonlyStock);
  await page.fill('#product-price', '15.75');
  await page.fill('#product-name', NAME);
  await page.fill('#product-description', 'Descripción actualizada por la prueba E2E.');
  await page.fill('#product-content-quantity', '1,5');
  await page.selectOption('#product-content-unit', 'L');
  await page.waitForTimeout(200);
  check('Vista previa del contenido editado (1,5 L)', /Se mostrará como «1,5 L» por unidad/.test(clean(await page.locator('#product-form').innerText())));
  await page.click('button[form="product-form"]');
  await waitToast(page, 'Cambios guardados');
  await page.waitForSelector('#product-form', { state: 'detached' });
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Cambios reflejados en inventario (nombre, precio y contenido 1,5 L)', text.includes(NAME) && text.includes('$15,75') && text.includes('1,5 L'), text);
  await waitPill(page, /Sincronizado/, 'sync tras editar');
  sp = await waitFor(async () => {
    const p = await serverProduct(CODE);
    return p && p.name === NAME && p.price === 15.75 && p.contentQuantity === 1.5 && p.contentUnit === 'L' ? p : false;
  }, { timeout: 25000, interval: 350, label: 'nombre/precio/contenido en servidor' });
  check('Servidor recibió la edición (nombre, precio y contenido 1,5 L)', sp.name === NAME && sp.price === 15.75 && sp.contentQuantity === 1.5 && sp.contentUnit === 'L', `${sp.name} · ${sp.price} · ${sp.contentQuantity} ${sp.contentUnit}`);

  /* ====================================================================== */
  section('5. Movimientos (entrada, salida, baja y validaciones)');
  await page.click(`.data-table button[aria-label="Registrar movimiento de ${NAME}"]`);
  await page.waitForSelector('h2:has-text("Movimientos")');
  await page.waitForTimeout(400);
  check('Producto preseleccionado desde inventario', clean(await page.textContent('.summary-title strong')) === NAME, clean(await page.textContent('.summary-title strong')));
  check('Stock inicial mostrado en resumen', /10 Unidad/.test(clean(await page.locator('.summary-stats dd').first().innerText())));

  /* Cantidad decimal en unidad discreta */
  await page.fill('#movement-quantity', '1,5');
  await page.waitForTimeout(200);
  check('Rechaza decimales en unidad discreta', /requiere una cantidad entera/.test(clean(await page.locator('.movement-form').innerText())));
  check('Botón deshabilitado con cantidad inválida', await page.locator('.btn-movement').isDisabled());

  /* Entrada 4 */
  await page.fill('#movement-quantity', '4');
  await page.waitForTimeout(200);
  check('Vista previa de entrada', /El stock pasará de 10 a 14 Unidad/.test(clean(await page.locator('.stock-preview').innerText())), clean(await page.locator('.stock-preview').innerText()));
  await page.fill('#movement-note', 'Factura E2E-1');
  await shot(page, '12-movement-entrada');
  await page.click('.btn-movement');
  let flash = await waitFlash(page, 'Entrada registrada: 4 Unidad');
  check('Entrada registrada (stock 14)', /Stock actual: 14 Unidad/.test(flash), flash);
  check('Resumen actualizado a 14', /14 Unidad/.test(clean(await page.locator('.summary-stats dd').first().innerText())));

  /* Salida 5 */
  await submitMovement(page, 'Salida');
  await page.fill('#movement-quantity', '5');
  await page.waitForTimeout(200);
  check('Vista previa de salida', /de 14 a 9 Unidad/.test(clean(await page.locator('.stock-preview').innerText())));
  await page.fill('#movement-note', 'Venta mostrador E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Salida registrada: 5 Unidad');
  check('Salida registrada (stock 9)', /Stock actual: 9 Unidad/.test(flash), flash);

  /* Stock insuficiente */
  await page.fill('#movement-quantity', '50');
  await page.waitForTimeout(200);
  const formText = clean(await page.locator('.movement-form').innerText());
  check('Aviso de stock insuficiente', /Stock insuficiente: solo hay 9 Unidad/.test(formText));
  check('Botón deshabilitado con stock insuficiente', await page.locator('.btn-movement').isDisabled());
  await page.fill('#movement-quantity', '');
  await page.waitForTimeout(150);

  /* Baja 2 */
  await submitMovement(page, 'Baja');
  check('Motivo cambia al elegir Baja', (await page.inputValue('#movement-reason')) !== 'Compra a proveedor', await page.inputValue('#movement-reason'));
  await page.fill('#movement-quantity', '2');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Producto dañado E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Baja registrada: 2 Unidad');
  check('Baja registrada (stock 7)', /Stock actual: 7 Unidad/.test(flash), flash);
  await shot(page, '13-movement-baja');

  await waitPill(page, /Sincronizado/, 'sync tras movimientos');
  sp = await waitServerStock(CODE, 7, 'stock servidor tras movimientos');
  check('Servidor sincronizó los movimientos (stock 7)', Number(sp.stock) === 7, `stock=${sp.stock}`);

  /* ====================================================================== */
  section('6. Archivar, reactivar y validación de stock');
  await go(page, 'Inventario');
  await searchInventory(page, CODE);
  await page.click(`.data-table button[aria-label="Editar ${NAME}"]`);
  await page.waitForSelector('#product-form');
  await page.click('.modal-foot button:has-text("Archivar producto")');
  await page.waitForTimeout(250);
  let modalError = clean(await page.locator('#product-form .form-error').innerText());
  check('No permite archivar con stock > 0', /primero debes dejar su stock en cero/.test(modalError) && /Stock actual: 7 Unidad/.test(modalError), modalError);
  await page.click('.modal-foot button:has-text("Cancelar")');
  await page.waitForSelector('#product-form', { state: 'detached' });

  /* Baja del stock restante (7) */
  await page.click(`.data-table button[aria-label="Registrar movimiento de ${NAME}"]`);
  await page.waitForSelector('h2:has-text("Movimientos")');
  await page.waitForTimeout(350);
  await submitMovement(page, 'Baja');
  await page.fill('#movement-quantity', '7');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Merma total E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Baja registrada: 7 Unidad');
  check('Baja total registrada (stock 0)', /Stock actual: 0 Unidad/.test(flash), flash);
  await waitPill(page, /Sincronizado/, 'sync tras baja total');
  await waitServerStock(CODE, 0, 'stock servidor 0');

  await go(page, 'Inventario');
  await searchInventory(page, CODE);
  await page.click(`.data-table button[aria-label="Editar ${NAME}"]`);
  await page.waitForSelector('#product-form');
  await page.click('.modal-foot button:has-text("Archivar producto")');
  await page.waitForSelector('.confirm-archive');
  check('Pide confirmación para archivar', /¿Archivar/.test(clean(await page.locator('.confirm-archive').innerText())));
  await page.click('.confirm-archive button:has-text("Sí, archivar")');
  await waitToast(page, 'fue archivado');
  await page.waitForSelector('#product-form', { state: 'detached' });
  await page.waitForTimeout(350);
  check('Archivado desaparece del filtro Solo activos', (await resultsCount(page)) === 0);
  await page.click('.quick-chip:has-text("Archivados")');
  await page.waitForTimeout(350);
  text = await rowText(page);
  check('Producto visible en Archivados con estado Archivado', text.includes(NAME) && /Archivado/.test(text), text);
  await shot(page, '14-inventory-archived');

  await page.click(`.data-table button[aria-label="Editar ${NAME}"]`);
  await page.waitForSelector('#product-form');
  check('Producto archivado ofrece Reactivar y no Archivar', (await page.locator('.modal-foot button:has-text("Reactivar producto")').count()) === 1 && (await page.locator('.modal-foot button:has-text("Archivar producto")').count()) === 0);
  await page.click('.modal-foot button:has-text("Reactivar producto")');
  await waitToast(page, 'está activo nuevamente');
  await page.waitForSelector('#product-form', { state: 'detached' });
  await page.waitForTimeout(300);
  await page.click('.quick-chip:has-text("Todos")');
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Producto reactivado visible y agotado', text.includes(NAME) && /Agotado/.test(text), text);
  await waitPill(page, /Sincronizado/, 'sync tras reactivar');
  sp = await waitFor(async () => {
    const p = await serverProduct(CODE);
    return p && p.active === true && Number(p.stock) === 0 ? p : false;
  }, { timeout: 25000, interval: 350, label: 'producto reactivado en servidor' });
  check('Servidor tiene el producto activo y en cero', sp.active && Number(sp.stock) === 0);

  /* ====================================================================== */
  section('7. Historial y filtros');
  await go(page, 'Historial');
  await page.waitForTimeout(400);
  await page.fill('.history-filters .search-input', 'Producto Prueba E2E');
  await page.waitForTimeout(350);
  let historyRows = await page.$$eval('.history-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check('Historial registra las acciones del producto', historyRows.length === 9, `filas=${historyRows.length}`);
  const joined = historyRows.join('\n');
  for (const label of [
    'Producto reactivado',
    'Producto archivado',
    'Baja registrada',
    'Salida registrada',
    'Entrada registrada',
    'Producto editado',
    'Producto creado',
  ]) {
    check(`Historial contiene "${label}"`, joined.includes(label));
  }
  check('Historial muestra fecha y hora', /\d{2} \w{3} \d{4} · \d{2}:\d{2}/.test(historyRows[0]), historyRows[0].slice(-60));
  check('Historial sin pendientes tras sincronizar', !joined.includes('Pendiente'));

  await page.selectOption('#history-action', 'salida');
  await page.waitForTimeout(300);
  historyRows = await page.$$eval('.history-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check('Filtro por tipo de acción (salida)', historyRows.length === 1 && historyRows.every((r) => r.includes('Salida registrada')), `filas=${historyRows.length}`);
  await page.selectOption('#history-action', 'all');
  const todayDate = new Date();
  const today = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`;
  await page.fill('#history-from', today);
  await page.fill('#history-to', today);
  await page.waitForTimeout(350);
  check('Filtro por fecha (hoy)', (await page.locator('.history-row').count()) >= 7, `filas=${await page.locator('.history-row').count()}`);
  await page.fill('.history-filters .search-input', 'zzzz-sin-resultados');
  await page.waitForTimeout(350);
  check('Historial sin resultados', (await page.locator('.empty-state h3').textContent()) === 'Sin resultados');
  await page.click('.history-filters .filter-search-row .btn:has-text("Limpiar filtros")');
  await page.waitForTimeout(350);
  await shot(page, '15-history');

  /* ====================================================================== */
  section('8. Sin conexión, recarga offline y reconexión');
  await context.setOffline(true);
  await waitPill(page, /Sin conexión/, 'pill sin conexión');
  check('Indicador Sin conexión', true, await pill(page));

  await go(page, 'Movimientos');
  await pickMovementProduct(page, CODE);
  await page.fill('#movement-quantity', '5');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Entrada registrada sin conexión E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Entrada registrada: 5 Unidad');
  check('Entrada registrada sin conexión (stock 5)', /Stock actual: 5 Unidad/.test(flash), flash);
  await page.waitForTimeout(300);
  check('Pill muestra cambios pendientes sin conexión', /Sin conexión · 2 pendientes/.test(await pill(page)), await pill(page));

  await go(page, 'Historial');
  await page.fill('.history-filters .search-input', 'Producto Prueba E2E');
  await page.waitForTimeout(350);
  check('Historial muestra banner de cambios pendientes', (await page.locator('.sync-banner').count()) === 1 && /cambios pendientes/.test(clean(await page.locator('.sync-banner').innerText())));
  check('Actividad pendiente marcada en historial', (await page.locator('.history-row .pending-tag').count()) >= 1);
  await shot(page, '16-history-offline-pending');

  /* Recarga completa sin conexión (service worker + IndexedDB) */
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitFor(async () => /Sin conexión/.test(await pill(page)), { timeout: 10000, label: 'pill offline tras recargar' });
  check('La app carga sin conexión tras recargar', /Sin conexión/.test(await pill(page)), await pill(page));
  await go(page, 'Inventario');
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Datos locales persistentes tras recargar offline', text.includes(NAME) && /5 Unidad/.test(text), text);

  /* Reconexión */
  await context.setOffline(false);
  await waitPill(page, /Sincronizado/, 'auto-sync tras reconectar', 30000);
  check('Reconexión: sincronización automática', true, await pill(page));
  sp = await waitServerStock(CODE, 5, 'stock servidor tras reconectar');
  check('Servidor recibe el cambio pendiente (stock 5)', Number(sp.stock) === 5);

  await go(page, 'Historial');
  await page.fill('.history-filters .search-input', 'Producto Prueba E2E');
  await page.waitForTimeout(400);
  check('Sin actividades pendientes tras sincronizar', (await page.locator('.pending-tag').count()) === 0);
  check('Banner de pendientes desaparece', (await page.locator('.sync-banner').count()) === 0);
  await page.fill('.history-filters .search-input', '');
  await page.waitForTimeout(200);

  /* ====================================================================== */
  section('9. Conflicto de stock entre dispositivos');
  await context.setOffline(true);
  await waitPill(page, /Sin conexión/, 'pill sin conexión (conflicto)');
  await go(page, 'Movimientos');
  await submitMovement(page, 'Salida');
  await pickMovementProduct(page, CODE);
  await page.fill('#movement-quantity', '4');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Salida que debe ser rechazada E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Salida registrada: 4 Unidad');
  check('Salida local registrada sin conexión (stock 1)', /Stock actual: 1 Unidad/.test(flash), flash);

  /* Otro dispositivo consume stock en el servidor: 5 → 3 */
  const token = (await apiLogin()).token;
  const remoteMovement = {
    id: `mov-e2e-otro-${Date.now()}`,
    productId: sp.id,
    type: 'salida',
    quantity: 2,
    reason: 'Venta en línea',
    note: 'Movimiento desde otro dispositivo E2E',
    createdAt: new Date().toISOString(),
    createdBy: EMAIL,
    createdByName: 'Administrador',
    deviceId: 'otro-dispositivo-e2e',
  };
  const remoteResult = await apiSync(token, { since: 0, products: [], movements: [remoteMovement], activities: [] });
  check('Otro dispositivo sincroniza una salida de 2', remoteResult.acceptedMovementIds.includes(remoteMovement.id));
  const afterRemote = await waitServerStock(CODE, 3, 'stock servidor tras otro dispositivo');
  check('Stock del servidor queda en 3', Number(afterRemote.stock) === 3);

  await context.setOffline(false);
  await waitPill(page, /Sincronizado/, 'sync tras reconectar con conflicto', 30000);
  sp = await waitServerStock(CODE, 3, 'stock servidor tras resolver conflicto');
  check('El servidor mantiene stock 3 (movimiento rechazado)', Number(sp.stock) === 3);
  await waitFor(async () => {
    const p = await pill(page);
    return !/pendiente|cambio/.test(p) && /Sincronizado/.test(p);
  }, { timeout: 15000, label: 'pill sin pendientes tras conflicto' });

  await go(page, 'Inventario');
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Stock local revertido al valor del servidor (3 Unidad)', /3 Unidad/.test(text) && !/\b1 Unidad/.test(text), text);

  await go(page, 'Ajustes');
  await page.waitForTimeout(500);
  const alertItems = await page.$$eval('.alert-item', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  check('Alerta de sincronización visible en Ajustes', alertItems.length === 1 && /rechazó una salida de 4 Unidad/.test(alertItems[0] || '') && /INSUFFICIENT_STOCK/.test(alertItems[0] || ''), alertItems[0] || 'sin alertas');
  await shot(page, '17-settings-alert');
  await go(page, 'Historial');
  await page.fill('.history-filters .search-input', 'Producto Prueba E2E');
  await page.waitForTimeout(400);
  historyRows = await page.$$eval('.history-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check('La salida rechazada no queda en la bitácora', !historyRows.some((r) => r.includes('Salida que debe ser rechazada')) && historyRows.filter((r) => r.includes('Salida registrada')).length === 1, `salidas=${historyRows.filter((r) => r.includes('Salida registrada')).length}`);
  await page.fill('.history-filters .search-input', '');
  await go(page, 'Ajustes');
  await page.click('.settings-card button:has-text("Descartar")');
  await waitToast(page, 'Alertas de sincronización descartadas');
  await page.waitForTimeout(300);
  check('Alertas descartadas', (await page.locator('.alert-item').count()) === 0);

  /* ====================================================================== */
  section('10. Anulación de movimientos (reversión de stock y conflictos)');
  await go(page, 'Inventario');
  await page.click('.inventory-page .heading-actions .btn:has-text("Nuevo producto")');
  await page.waitForSelector('#product-form');
  await page.fill('#product-code', CANCEL_CODE.toLowerCase());
  await page.fill('#product-name', CANCEL_NAME);
  await page.fill('#product-category', 'Pruebas');
  await page.selectOption('#product-purpose', 'Venta');
  await page.selectOption('#product-unit', 'Unidad');
  await page.fill('#product-content-quantity', '500');
  await page.selectOption('#product-content-unit', 'ml');
  await page.fill('#product-price', '7');
  await page.fill('#product-initial-stock', '0');
  await page.fill('#product-min-stock', '2');
  await page.click('button[form="product-form"]');
  await waitToast(page, 'Producto creado');
  await page.waitForSelector('#product-form', { state: 'detached' });
  await waitPill(page, /Sincronizado/, 'sync tras crear producto anulable');
  const cancelProduct = await waitFor(async () => {
    const p = await serverProduct(CANCEL_CODE);
    return p && p.name === CANCEL_NAME ? p : false;
  }, { timeout: 25000, interval: 350, label: 'producto anulable en servidor' });
  check(
    'Producto anulable creado y sincronizado (stock 0, contenido 500 ml)',
    Number(cancelProduct.stock) === 0 && cancelProduct.contentQuantity === 500 && cancelProduct.contentUnit === 'ml',
    JSON.stringify({ stock: cancelProduct.stock, content: cancelProduct.contentQuantity, unit: cancelProduct.contentUnit }),
  );

  /* Entrada de 6 para luego anularla */
  await go(page, 'Movimientos');
  await pickMovementProduct(page, CANCEL_NAME);
  await page.fill('#movement-quantity', '6');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Entrada que se anulará E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Entrada registrada: 6 Unidad');
  check('Entrada de 6 registrada para el producto anulable', /Stock actual: 6 Unidad/.test(flash), flash);
  await waitPill(page, /Sincronizado/, 'sync tras entrada anulable');
  await waitServerStock(CANCEL_CODE, 6, 'stock servidor 6 antes de anular');

  /* Anular desde el registro de movimientos */
  await page.fill('.movement-log-search input', CANCEL_CODE);
  await page.waitForTimeout(400);
  const logRow = page.locator('.movement-log-table tbody tr').first();
  const logRowText = clean(await logRow.innerText());
  check('Registro de movimientos muestra la entrada vigente', /Entrada/.test(logRowText) && /Vigente/.test(logRowText) && /\+6 Unidad/.test(logRowText), logRowText);
  await logRow.locator('button:has-text("Anular")').click();
  await page.waitForSelector('#cancel-movement-form');
  const cancelSummary = clean(await page.locator('.cancel-summary').innerText());
  check(
    'Modal de anulación muestra tipo, producto y stock 6 → 0',
    /Tipo Entrada/.test(cancelSummary) && cancelSummary.includes(CANCEL_NAME) && /6 Unidad → 0 Unidad/.test(cancelSummary),
    cancelSummary,
  );
  await page.click('button[form="cancel-movement-form"]');
  await page.waitForTimeout(250);
  check('Exige motivo de anulación', /Indica el motivo de la anulación/.test(clean(await page.locator('#cancel-movement-form .form-error').innerText())));
  await page.fill('#cancel-reason', 'Entrada registrada por error E2E');
  await shot(page, '28-cancel-modal');
  await page.click('button[form="cancel-movement-form"]');
  const cancelToast = await waitToast(page, 'Se anuló la entrada de 6 Unidad');
  check('Anulación confirmada y stock revertido (toast)', /Se anuló la entrada de 6 Unidad/.test(cancelToast), cancelToast);
  await page.waitForSelector('#cancel-movement-form', { state: 'detached' });
  await page.waitForTimeout(400);

  const cancelledRow = page.locator('.movement-log-table tbody tr').first();
  const cancelledRowText = clean(await cancelledRow.innerText());
  const cancelledRowClass = (await cancelledRow.getAttribute('class')) || '';
  check(
    'Fila anulada marcada: tachada, estado Anulada y sin botón Anular',
    /row-cancelled/.test(cancelledRowClass) &&
      /Anulada/.test(cancelledRowText) &&
      (await cancelledRow.locator('.text-strike').count()) === 1 &&
      (await cancelledRow.locator('button:has-text("Anular")').count()) === 0,
    `${cancelledRowClass} · ${cancelledRowText}`,
  );
  await waitPill(page, /Sincronizado/, 'sync tras anular');
  const afterCancelStock = await waitServerStock(CANCEL_CODE, 0, 'stock servidor tras anular');
  check('El servidor revirtió el stock a 0', Number(afterCancelStock.stock) === 0);
  const state1 = await getServerState(token);
  const cancelledMovement = state1.movements.find((m) => m.productId === cancelProduct.id && m.type === 'entrada' && m.cancelledAt);
  check(
    'Servidor guarda la anulación con autor, motivo y actividad',
    Boolean(cancelledMovement) &&
      cancelledMovement.cancelledBy === EMAIL &&
      cancelledMovement.cancelReason === 'Entrada registrada por error E2E' &&
      state1.activities.some((a) => a.id === `cancel-${cancelledMovement.id}` && a.action === 'movimiento_cancelado'),
    JSON.stringify(cancelledMovement || null).slice(0, 240),
  );

  await go(page, 'Historial');
  await page.fill('.history-filters .search-input', CANCEL_NAME);
  await page.waitForTimeout(400);
  const cancelHistoryJoin = (await page.$$eval('.history-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()))).join('\n');
  check(
    'Historial registra la anulación con su motivo',
    /Movimiento anulado/.test(cancelHistoryJoin) && /Entrada anulada: 6 Unidad/.test(cancelHistoryJoin) && /Entrada registrada por error E2E/.test(cancelHistoryJoin),
    cancelHistoryJoin.slice(0, 320),
  );
  await page.fill('.history-filters .search-input', '');
  await page.waitForTimeout(200);

  /* Anulación rechazada por el servidor: otro dispositivo consumió el stock */
  await go(page, 'Movimientos');
  await pickMovementProduct(page, CANCEL_NAME);
  await page.fill('#movement-quantity', '8');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Entrada para anulación rechazada E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Entrada registrada: 8 Unidad');
  check('Entrada de 8 registrada (stock 8)', /Stock actual: 8 Unidad/.test(flash), flash);
  await waitPill(page, /Sincronizado/, 'sync tras entrada 8');
  await waitServerStock(CANCEL_CODE, 8, 'stock servidor 8 antes de conflicto de anulación');
  const stateBeforeConflict = await getServerState(token);
  const entrada8 = stateBeforeConflict.movements.find(
    (m) => m.productId === cancelProduct.id && m.type === 'entrada' && !m.cancelledAt && Number(m.quantity) === 8,
  );
  check('Movimiento de entrada 8 localizado en el servidor', Boolean(entrada8));

  await context.setOffline(true);
  await waitPill(page, /Sin conexión/, 'pill sin conexión antes de anular');
  const remoteOut = {
    id: `mov-e2e-cancel-out-${Date.now()}`,
    productId: cancelProduct.id,
    type: 'salida',
    quantity: 5,
    reason: 'Venta en otro dispositivo',
    note: 'Consume stock antes de la anulación E2E',
    createdAt: new Date().toISOString(),
    createdBy: EMAIL,
    createdByName: 'Administrador',
    deviceId: 'otro-dispositivo-e2e',
  };
  const remoteOutRes = await apiSync(token, { since: 0, products: [], movements: [remoteOut], activities: [] });
  check('Otro dispositivo sincroniza una salida de 5', remoteOutRes.acceptedMovementIds.includes(remoteOut.id));
  await waitServerStock(CANCEL_CODE, 3, 'stock servidor 3 antes de anular sin conexión');

  await page.fill('.movement-log-search input', CANCEL_CODE);
  await page.waitForTimeout(400);
  const entrada8Row = page.locator('.movement-log-table tbody tr', { hasText: '+8 Unidad' }).first();
  check('Fila de entrada 8 disponible sin conexión', (await entrada8Row.count()) === 1 && /Vigente/.test(clean(await entrada8Row.innerText())));
  await entrada8Row.locator('button:has-text("Anular")').click();
  await page.waitForSelector('#cancel-movement-form');
  check(
    'Anulación local permitida sin conexión (previsualiza 8 → 0)',
    /8 Unidad → 0 Unidad/.test(clean(await page.locator('.cancel-summary').innerText())),
    clean(await page.locator('.cancel-summary').innerText()),
  );
  await page.fill('#cancel-reason', 'Anulación que el servidor debe rechazar E2E');
  await page.click('button[form="cancel-movement-form"]');
  const localCancelToast = await waitToast(page, 'Se anuló la entrada de 8 Unidad');
  check('Anulación local registrada sin conexión', /Se anuló la entrada de 8 Unidad/.test(localCancelToast), localCancelToast);
  await page.waitForSelector('#cancel-movement-form', { state: 'detached' });
  await page.waitForTimeout(400);
  check('Pill muestra cambios pendientes de la anulación', /Sin conexión · \d+ pendientes/.test(await pill(page)), await pill(page));
  const cancelledRow8Class = (await page.locator('.movement-log-table tbody tr', { hasText: '+8 Unidad' }).first().getAttribute('class')) || '';
  check('Fila de entrada 8 marcada como anulada localmente', /row-cancelled/.test(cancelledRow8Class), cancelledRow8Class);

  /* Reconectar: el servidor rechaza la anulación por stock insuficiente */
  await context.setOffline(false);
  await waitPill(page, /Sincronizado/, 'sync tras rechazo de anulación', 30000);
  const stockAfterReject = await waitServerStock(CANCEL_CODE, 3, 'stock servidor se mantiene en 3');
  check('El servidor mantiene stock 3 tras rechazar la anulación', Number(stockAfterReject.stock) === 3);
  await waitFor(async () => {
    const p = await pill(page);
    return !/pendiente|cambio/.test(p) && /Sincronizado/.test(p);
  }, { timeout: 15000, label: 'pill sin pendientes tras rechazo de anulación' });
  const stateAfterReject = await getServerState(token);
  const serverEntrada8 = stateAfterReject.movements.find((m) => m.id === entrada8.id);
  check(
    'El servidor conserva la entrada 8 vigente y sin actividad de anulación',
    serverEntrada8 && !serverEntrada8.cancelledAt && !stateAfterReject.activities.some((a) => a.id === `cancel-${entrada8.id}`),
    JSON.stringify(serverEntrada8 || null).slice(0, 200),
  );

  await go(page, 'Inventario');
  await searchInventory(page, CANCEL_CODE);
  await waitFor(async () => /3 Unidad/.test(await rowText(page)), { timeout: 10000, interval: 250, label: 'stock local revertido a 3 Unidad' });
  text = await rowText(page);
  check('Stock local revertido al del servidor (3 Unidad) y contenido visible', /3 Unidad/.test(text) && /500 ml/.test(text) && !/\b8 Unidad/.test(text) && !/\b0 Unidad/.test(text), text);

  await go(page, 'Movimientos');
  await page.fill('.movement-log-search input', CANCEL_CODE);
  await page.waitForTimeout(400);
  const row8After = clean(await page.locator('.movement-log-table tbody tr', { hasText: '+8 Unidad' }).first().innerText());
  check('La entrada 8 vuelve a estar Vigente con opción de anular', /Vigente/.test(row8After) && (await page.locator('.movement-log-table tbody tr', { hasText: '+8 Unidad' }).first().locator('button:has-text("Anular")').count()) === 1, row8After);

  await go(page, 'Historial');
  await page.fill('.history-filters .search-input', CANCEL_NAME);
  await page.waitForTimeout(400);
  const rejectedHistory = await page.$$eval('.history-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check(
    'La anulación rechazada se retira del historial (solo queda la válida)',
    rejectedHistory.filter((r) => r.includes('Movimiento anulado')).length === 1 && !rejectedHistory.some((r) => r.includes('Anulación que el servidor debe rechazar')),
    `anulaciones=${rejectedHistory.filter((r) => r.includes('Movimiento anulado')).length}`,
  );
  await page.fill('.history-filters .search-input', '');
  await page.waitForTimeout(200);

  await go(page, 'Ajustes');
  await page.waitForTimeout(500);
  const rejectAlerts = await page.$$eval('.alert-item', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
  check(
    'Alerta de anulación rechazada visible en Ajustes',
    rejectAlerts.length === 1 && /No se pudo anular una entrada de 8 Unidad/.test(rejectAlerts[0] || '') && /INSUFFICIENT_STOCK/.test(rejectAlerts[0] || '') && rejectAlerts[0].includes(CANCEL_NAME),
    rejectAlerts[0] || 'sin alertas',
  );
  await shot(page, '29-settings-cancel-alert');
  await page.click('.settings-card button:has-text("Descartar")');
  await waitToast(page, 'Alertas de sincronización descartadas');
  await page.waitForTimeout(300);
  check('Alerta de anulación descartada', (await page.locator('.alert-item').count()) === 0);

  /* ====================================================================== */
  section('11. Código QR de conexión en Ajustes');
  const qrImg = page.locator('.qr-box img');
  await qrImg.waitFor({ timeout: 10000 });
  const qrSrc = (await qrImg.getAttribute('src')) || '';
  check('Tarjeta QR muestra la imagen generada', qrSrc.startsWith('data:image/png;base64,') && qrSrc.length > 500, `${qrSrc.slice(0, 32)}… (${qrSrc.length})`);
  const qrSelectValue = await page.inputValue('#qr-server-select');
  check('Selector QR muestra la dirección preferida del servidor', qrSelectValue === connectInfo.preferredUrl, `${qrSelectValue} vs ${connectInfo.preferredUrl}`);
  check('Tarjeta QR explica cómo escanear desde el celular', /Configurar servidor → Escanear código QR/.test(clean(await page.locator('.qr-card-inner').innerText())));
  check('Botón Copiar dirección disponible', (await page.locator('.qr-url-row button:has-text("Copiar")').count()) === 1);

  /* Escanear (o pegar) un QR de conexión: configura la dirección y sincroniza al instante */
  await page.click('.settings-card button:has-text("Escanear QR")');
  await page.waitForSelector('.qr-scanner');
  await page.waitForSelector('#qr-manual-url');
  await page.fill('#qr-manual-url', 'no-es-una-direccion');
  await page.click('.qr-manual button:has-text("Usar")');
  await page.waitForTimeout(250);
  check(
    'El escáner valida direcciones inválidas',
    /Ingresa una dirección válida/.test(clean(await page.locator('.qr-manual .inline-status.is-error').innerText())),
  );
  await page.fill('#qr-manual-url', `inventra://server?url=${encodeURIComponent(BASE)}`);
  await page.click('.qr-manual button:has-text("Usar")');
  const qrToast = await waitToast(page, 'Servidor configurado desde el código QR');
  check('QR configurado en Ajustes: guarda la dirección y sincroniza', /Servidor configurado desde el código QR:/.test(qrToast) && /Sincronizando/.test(qrToast), qrToast);
  await page.waitForSelector('.qr-scanner', { state: 'detached' });
  await waitPill(page, /Sincronizado/, 'sync tras configurar servidor por QR', 30000);
  check('El campo de dirección refleja la URL del QR', (await page.inputValue('#settings-server-url')) === BASE, await page.inputValue('#settings-server-url'));

  /* Restablecer la dirección al mismo origen para continuar */
  await page.fill('#settings-server-url', '');
  await page.click('.settings-card-body button:has-text("Guardar dirección y sincronizar")');
  await waitToast(page, 'Servidor restablecido al mismo origen');
  await page.waitForTimeout(400);
  await waitPill(page, /Sincronizado/, 'sync tras restablecer servidor', 30000);
  check('Dirección del servidor restablecida al mismo origen', true);

  /* Moneda: el peso cubano (CUP) está disponible y formatea los precios */
  const currencyOptions = await page.$$eval('#settings-currency option', (options) =>
    options.map((option) => ({ value: option.value, label: (option.textContent || '').trim() })),
  );
  check(
    'Selector de moneda incluye el peso cubano (CUP)',
    currencyOptions.some((option) => option.value === 'CUP' && option.label === 'Peso cubano (CUP)'),
    currencyOptions.map((option) => option.value).join(', '),
  );
  await page.selectOption('#settings-currency', 'CUP');
  await waitToast(page, 'Moneda de visualización: CUP');
  await go(page, 'Inventario');
  await searchInventory(page, 'ALM-001');
  const cupRow = await rowText(page);
  check('Precios formateados en peso cubano (CUP)', /\$18\.90/.test(cupRow), cupRow);
  await go(page, 'Ajustes');
  await page.waitForSelector('#settings-currency');
  await page.selectOption('#settings-currency', 'USD');
  await waitToast(page, 'Moneda de visualización: USD');
  await page.waitForTimeout(250);
  check('Moneda restablecida a USD', (await page.inputValue('#settings-currency')) === 'USD');

  /* ====================================================================== */
  section('12. Cambio de contraseña');
  await page.fill('#pw-current', DEFAULT_PASSWORD);
  await page.fill('#pw-new', NEW_PASSWORD);
  await page.fill('#pw-confirm', 'OtraCosa123');
  await page.click('.password-form button[type="submit"]');
  await page.waitForTimeout(250);
  check('Valida confirmación de contraseña', /no coincide/.test(clean(await page.locator('.password-form .form-error').innerText())));
  await page.fill('#pw-new', 'corta1');
  await page.fill('#pw-confirm', 'corta1');
  await page.click('.password-form button[type="submit"]');
  await page.waitForTimeout(250);
  check('Valida longitud mínima de contraseña', /al menos 8 caracteres/.test(clean(await page.locator('.password-form .form-error').innerText())));
  await page.fill('#pw-current', DEFAULT_PASSWORD);
  await page.fill('#pw-new', NEW_PASSWORD);
  await page.fill('#pw-confirm', NEW_PASSWORD);
  await page.click('.password-form button[type="submit"]');
  const pwOk = await waitFor(async () => {
    const el = page.locator('.password-form .form-success');
    return (await el.count()) > 0 ? clean(await el.first().innerText()) : false;
  }, { timeout: 10000, interval: 150, label: 'mensaje de contraseña actualizada' });
  check('Contraseña actualizada', /Contraseña actualizada/.test(pwOk), pwOk);
  await shot(page, '18-settings-password');

  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  check('Cierre de sesión vuelve a la pantalla de acceso', true);
  await page.fill('#login-password', NEW_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'sync con nueva contraseña');
  check('Inicio de sesión con la nueva contraseña', true);

  /* Restaurar contraseña inicial */
  await go(page, 'Ajustes');
  await page.fill('#pw-current', NEW_PASSWORD);
  await page.fill('#pw-new', DEFAULT_PASSWORD);
  await page.fill('#pw-confirm', DEFAULT_PASSWORD);
  await page.click('.password-form button[type="submit"]');
  await waitFor(async () => (await page.locator('.password-form .form-success').count()) > 0, { timeout: 10000, label: 'restaurar contraseña' });
  check('Contraseña restaurada a la inicial', true);
  const apiOld = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: DEFAULT_PASSWORD }),
  });
  check('El servidor acepta de nuevo la contraseña inicial', apiOld.ok);

  /* Cerrar sesión para probar la gestión de trabajadores */
  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });

  /* ====================================================================== */
  section('13. Cuentas de trabajador (solo administradores)');
  await page.fill('#login-email', EMAIL);
  await page.fill('#login-password', DEFAULT_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'login admin para gestionar trabajadores');
  /* El cambio de contraseña de la sección anterior revocó el token anterior: se obtiene uno nuevo. */
  const adminToken = (await apiLogin()).token;

  await go(page, 'Ajustes');
  await page.waitForTimeout(600);
  const usersSettingsCard = page
    .locator('.settings-card')
    .filter({ has: page.locator('h3', { hasText: 'Usuarios y trabajadores' }) });
  check('Sección Usuarios visible para administradores', (await usersSettingsCard.count()) === 1);
  await waitFor(async () => (await page.locator('.users-list .user-row').count()) >= 1, { timeout: 10000, label: 'lista de usuarios cargada' });
  const initialUserRows = await page.$$eval('.users-list .user-row', (rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  check(
    'Lista de usuarios incluye al administrador protegido',
    initialUserRows.length === 1 && initialUserRows[0].includes(EMAIL) && /Administrador/.test(initialUserRows[0]) && /Protegida/.test(initialUserRows[0]) && !/Eliminar/.test(initialUserRows[0]),
    initialUserRows.join(' | '),
  );

  await page.fill('#user-name', WORKER_NAME);
  await page.fill('#user-email', WORKER_EMAIL);
  await page.fill('#user-password', WORKER_PASSWORD);
  await page.fill('#user-password-confirm', 'OtraClave123');
  await page.click('.worker-form button[type="submit"]');
  await page.waitForTimeout(250);
  check('Valida confirmación de contraseña del trabajador', /no coincide/i.test(clean(await page.locator('.worker-form .form-error').innerText())));
  await page.fill('#user-password', 'corta1');
  await page.fill('#user-password-confirm', 'corta1');
  await page.click('.worker-form button[type="submit"]');
  await page.waitForTimeout(250);
  check('Valida contraseña débil del trabajador', /entre 8 y 72 caracteres|al menos 8/.test(clean(await page.locator('.worker-form .form-error').innerText())));
  await page.fill('#user-password', WORKER_PASSWORD);
  await page.fill('#user-password-confirm', WORKER_PASSWORD);
  await page.click('.worker-form button[type="submit"]');
  const workerCreatedToast = await waitToast(page, 'Cuenta de trabajador creada');
  check('Cuenta de trabajador creada por el administrador', workerCreatedToast.includes(WORKER_NAME), workerCreatedToast);
  await waitFor(async () => {
    const rows = await page.$$eval('.users-list .user-row', (els) => els.map((el) => el.innerText.replace(/\s+/g, ' ').trim()));
    return rows.some((r) => r.includes(WORKER_EMAIL) && /Trabajador/.test(r)) ? rows : false;
  }, { timeout: 10000, label: 'trabajador en la lista' });
  check('Trabajador aparece en la lista con su rol', (await page.locator('.users-list .user-row').count()) === 2);
  await page.waitForTimeout(300);
  await waitPill(page, /Sincronizado/, 'sync tras crear trabajador');
  await shot(page, '30-settings-users');
  const adminUsersRes = await fetch(`${BASE}/api/users`, { headers: { Authorization: `Bearer ${adminToken}` } });
  const adminUsers = await adminUsersRes.json().catch(() => ({}));
  check(
    'Servidor tiene la cuenta de trabajador',
    adminUsersRes.ok && (adminUsers.users || []).some((u) => u.email === WORKER_EMAIL && u.role === 'worker' && u.name === WORKER_NAME),
    JSON.stringify(adminUsers).slice(0, 240),
  );

  /* Iniciar sesión como trabajador */
  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  await page.fill('#login-email', WORKER_EMAIL);
  await page.fill('#login-password', WORKER_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'sync inicial del trabajador');
  check('El trabajador inicia sesión y sincroniza', true, await pill(page));
  const workerSidebar = clean(await page.locator('.sidebar').innerText());
  check(
    'Barra lateral identifica la cuenta de trabajador',
    /Cuenta de trabajador/.test(workerSidebar) && workerSidebar.includes(WORKER_NAME) && /Trabajador/.test(workerSidebar) && workerSidebar.includes(WORKER_EMAIL),
    workerSidebar.slice(0, 240),
  );
  const workerNav = await page.$$eval('.sidebar .nav-item', (els) => els.map((el) => el.textContent.trim()));
  check('Navegación de trabajador completa (5 secciones)', workerNav.join(',') === 'Panel,Inventario,Movimientos,Historial,Ajustes', workerNav.join(','));
  check(
    'Panel de trabajador: sin Nuevo producto, con Registrar movimiento',
    (await page.locator('.heading-actions button:has-text("Nuevo producto")').count()) === 0 &&
      (await page.locator('.heading-actions button:has-text("Registrar movimiento")').count()) === 1,
  );

  /* El trabajador no ve inicios de sesión en el historial */
  await go(page, 'Historial');
  await page.waitForTimeout(400);
  await page.fill('.history-filters .search-input', 'Inicio de sesión');
  await page.waitForTimeout(350);
  check(
    'Trabajador no ve inicios de sesión en el historial',
    (await page.locator('.empty-state h3').count()) === 1 &&
      clean(await page.locator('.empty-state h3').innerText()) === 'Sin resultados' &&
      !(await page.locator('.history-row').allInnerTexts()).some((row) => /Inicio de sesión/.test(row)),
  );
  check(
    'Trabajador no tiene filtro de inicios de sesión',
    (await page.locator('#history-action option[value="sesion_iniciada"]').count()) === 0,
  );
  await page.fill('.history-filters .search-input', '');
  await page.waitForTimeout(200);

  await go(page, 'Inventario');
  check(
    'Trabajador no puede crear productos',
    (await page.locator('.inventory-page .heading-actions button:has-text("Nuevo producto")').count()) === 0,
  );
  check(
    'Trabajador puede exportar PDF',
    (await page.locator('.inventory-page .heading-actions button:has-text("Exportar PDF")').count()) === 1,
  );
  check('Trabajador no puede editar productos', (await page.locator('.data-table button[aria-label^="Editar "]').count()) === 0);
  check(
    'Trabajador puede registrar movimientos desde inventario',
    (await page.locator('.data-table button[aria-label^="Registrar movimiento de "]').count()) >= 1,
  );
  check('Trabajador ve el filtro de estado', (await page.locator('#filter-status').count()) === 1);
  check('Trabajador no ve el filtro rápido de archivados', (await page.locator('.quick-chip:has-text("Archivados")').count()) === 0);

  /* El trabajador registra una entrada de 2 Unidad y se sincroniza */
  await searchInventory(page, CANCEL_CODE);
  await page.click(`.data-table button[aria-label="Registrar movimiento de ${CANCEL_NAME}"]`);
  await page.waitForSelector('h2:has-text("Movimientos")');
  await page.waitForTimeout(400);
  check(
    'Movimientos preselecciona el producto para el trabajador',
    clean(await page.textContent('.summary-title strong')) === CANCEL_NAME,
    clean(await page.textContent('.summary-title strong')),
  );
  await page.fill('#movement-quantity', '2');
  await page.waitForTimeout(200);
  await page.fill('#movement-note', 'Entrada registrada por trabajador E2E');
  await page.click('.btn-movement');
  flash = await waitFlash(page, 'Entrada registrada: 2 Unidad');
  check('Trabajador registra una entrada (stock 5)', /Stock actual: 5 Unidad/.test(flash), flash);
  await waitPill(page, /Sincronizado/, 'sync tras movimiento del trabajador');
  await waitServerStock(CANCEL_CODE, 5, 'stock servidor tras movimiento del trabajador');
  const workerState = await getServerState(adminToken);
  const workerMov = workerState.movements.find((m) => m.productId === cancelProduct.id && m.note === 'Entrada registrada por trabajador E2E');
  const workerStateProduct = workerState.products.find((p) => p.id === cancelProduct.id);
  check(
    'Servidor registra el movimiento con la identidad del trabajador',
    Boolean(workerMov) &&
      workerMov.createdBy === WORKER_EMAIL &&
      /Trabajador E2E/.test(workerMov.createdByName || '') &&
      Number(workerStateProduct?.stock) === 5,
    JSON.stringify({ actor: workerMov?.createdBy, name: workerMov?.createdByName, stock: workerStateProduct?.stock }).slice(0, 240),
  );

  /* El trabajador no puede cambiar contraseñas (ni la propia ni la de otros) */
  const workerLoginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: WORKER_EMAIL, password: WORKER_PASSWORD }),
  });
  const workerLoginData = await workerLoginRes.json().catch(() => ({}));
  const workerToken = workerLoginData.token;
  const workerTargetId = (adminUsers.users || []).find((u) => u.email === WORKER_EMAIL)?.id || '';
  const workerSelfPwRes = await fetch(`${BASE}/api/auth/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${workerToken}` },
    body: JSON.stringify({ currentPassword: WORKER_PASSWORD, newPassword: WORKER_NEW_PASSWORD }),
  });
  check('El servidor rechaza el cambio de contraseña propio del trabajador', workerSelfPwRes.status === 403, String(workerSelfPwRes.status));
  const workerResetPwRes = await fetch(`${BASE}/api/users/${workerTargetId}/password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${workerToken}` },
    body: JSON.stringify({ newPassword: WORKER_NEW_PASSWORD }),
  });
  check('El servidor rechaza que un trabajador restablezca contraseñas', workerResetPwRes.status === 403, String(workerResetPwRes.status));
  await page.fill('.movement-log-search input', CANCEL_CODE);
  await page.waitForTimeout(400);
  const workerLogRow = clean(await page.locator('.movement-log-table tbody tr').first().innerText());
  check(
    'Trabajador ve el botón Anular en el registro',
    /Trabajador E2E/.test(workerLogRow) &&
      (await page.locator('.movement-log-table tbody tr').first().locator('button:has-text("Anular")').count()) === 1,
    workerLogRow,
  );

  /* Ajustes del trabajador: sin gestión de usuarios, sin cambio de contraseña, con QR */
  await go(page, 'Ajustes');
  await page.waitForTimeout(600);
  check(
    'Trabajador NO ve la sección Usuarios',
    (await page
      .locator('.settings-card')
      .filter({ has: page.locator('h3', { hasText: 'Usuarios y trabajadores' }) })
      .count()) === 0,
  );
  await page.waitForSelector('.qr-box img', { timeout: 10000 });
  check('Trabajador ve la tarjeta QR de conexión', (await page.locator('.qr-box img').count()) === 1);
  check(
    'Trabajador NO ve el formulario de cambio de contraseña',
    (await page.locator('.password-form').count()) === 0 &&
      (await page.locator('.settings-card', { hasText: 'Seguridad de la cuenta' }).count()) === 0,
  );
  const workerSessionCard = clean(await page.locator('.settings-card', { hasText: 'Sesión activa' }).innerText());
  check(
    'Trabajador ve su sesión de trabajador',
    /Cuenta de trabajador/.test(workerSessionCard) &&
      workerSessionCard.includes(WORKER_EMAIL) &&
      workerSessionCard.includes(WORKER_NAME),
    workerSessionCard.slice(0, 240),
  );
  await shot(page, '31-settings-worker', { fullPage: true });

  /* El administrador elimina la cuenta del trabajador */
  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  await page.fill('#login-email', EMAIL);
  await page.fill('#login-password', DEFAULT_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'login admin para eliminar trabajador');

  /* El administrador ve los inicios de sesión en el historial */
  await go(page, 'Historial');
  await page.waitForTimeout(400);
  check(
    'Administrador tiene filtro de inicios de sesión',
    (await page.locator('#history-action option[value="sesion_iniciada"]').count()) === 1,
  );
  await page.selectOption('#history-action', 'sesion_iniciada');
  await page.waitForTimeout(300);
  const adminLoginRows = await page.$$eval('.history-row', (rows) =>
    rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()),
  );
  check(
    'Administrador ve los inicios de sesión del trabajador',
    adminLoginRows.some(
      (row) => row.includes('Inicio de sesión') && row.includes(WORKER_EMAIL) && row.includes(WORKER_NAME),
    ),
    adminLoginRows.slice(0, 2).join(' | ').slice(0, 260),
  );
  await page.selectOption('#history-action', 'all');

  /* El administrador restablece la contraseña del trabajador */
  await go(page, 'Ajustes');
  await page.waitForTimeout(600);
  await waitFor(async () => (await page.locator('.users-list .user-row').count()) === 2, { timeout: 10000, label: 'lista con dos usuarios' });
  const workerRow = page.locator('.users-list .user-row', { hasText: WORKER_EMAIL });
  await workerRow.locator('button:has-text("Contraseña")').click();
  const passwordDialog = page.locator('.modal-card');
  await passwordDialog.waitFor({ timeout: 5000 });
  const dialogText = clean(await passwordDialog.innerText());
  check(
    'Administrador abre el cambio de contraseña del trabajador',
    /Cambiar contraseña del trabajador/.test(dialogText) && dialogText.includes(WORKER_EMAIL),
    dialogText.slice(0, 220),
  );
  await page.fill('#reset-password-new', WORKER_NEW_PASSWORD);
  await page.fill('#reset-password-confirm', 'OtraClave456');
  await passwordDialog.locator('button[type="submit"]').click();
  await page.waitForTimeout(250);
  check(
    'Valida confirmación al restablecer la contraseña del trabajador',
    /no coincide/.test(clean(await passwordDialog.locator('.form-error').innerText())),
  );
  await page.fill('#reset-password-new', WORKER_NEW_PASSWORD);
  await page.fill('#reset-password-confirm', WORKER_NEW_PASSWORD);
  await passwordDialog.locator('button[type="submit"]').click();
  const resetToast = await waitToast(page, 'Contraseña actualizada para');
  check('Administrador restablece la contraseña del trabajador', resetToast.includes(WORKER_NAME), resetToast);
  await waitFor(async () => (await page.locator('.modal-card').count()) === 0, { timeout: 5000, label: 'modal de contraseña cerrado' });
  await shot(page, '30b-settings-reset-worker-password');

  const oldWorkerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: WORKER_EMAIL, password: WORKER_PASSWORD }),
  });
  check('La contraseña anterior del trabajador ya no permite iniciar sesión', oldWorkerLogin.status === 401, String(oldWorkerLogin.status));
  const newWorkerLogin = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: WORKER_EMAIL, password: WORKER_NEW_PASSWORD }),
  });
  check('El trabajador puede iniciar sesión con la nueva contraseña', newWorkerLogin.ok, String(newWorkerLogin.status));
  const revokedWorkerRes = await fetch(`${BASE}/api/auth/me`, {
    headers: { Authorization: `Bearer ${workerToken}` },
  });
  check('Restablecer la contraseña invalida la sesión anterior del trabajador', revokedWorkerRes.status === 401, String(revokedWorkerRes.status));

  await workerRow.locator('button:has-text("Eliminar")').click();
  await workerRow.locator('button:has-text("Sí, eliminar")').click();
  const workerDeletedToast = await waitToast(page, 'Cuenta de trabajador eliminada');
  check('Administrador elimina la cuenta del trabajador', workerDeletedToast.includes(WORKER_NAME), workerDeletedToast);
  await waitFor(async () => (await page.locator('.users-list .user-row').count()) === 1, { timeout: 10000, label: 'lista sin el trabajador' });
  check('Lista de usuarios queda solo con el administrador', (await page.locator('.users-list .user-row').count()) === 1);
  await page.waitForTimeout(300);
  await waitPill(page, /Sincronizado/, 'sync tras eliminar trabajador');
  const usersAfterDeleteRes = await fetch(`${BASE}/api/users`, { headers: { Authorization: `Bearer ${adminToken}` } });
  const usersAfterDelete = await usersAfterDeleteRes.json().catch(() => ({}));
  check(
    'Servidor eliminó la cuenta del trabajador',
    usersAfterDeleteRes.ok && !(usersAfterDelete.users || []).some((u) => u.email === WORKER_EMAIL),
    JSON.stringify(usersAfterDelete).slice(0, 200),
  );

  /* El trabajador eliminado ya no puede iniciar sesión */
  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  await page.fill('#login-email', WORKER_EMAIL);
  await page.fill('#login-password', WORKER_NEW_PASSWORD);
  await page.click('button[type="submit"]');
  const deletedLoginError = await waitFor(async () => {
    const el = page.locator('.login-form .form-error');
    return (await el.count()) > 0 ? clean(await el.first().innerText()) : false;
  }, { timeout: 10000, label: 'error de acceso de trabajador eliminado' });
  check('Trabajador eliminado no puede iniciar sesión', /Correo o contraseña incorrectos/.test(deletedLoginError), deletedLoginError);
  const deletedApi = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: WORKER_EMAIL, password: WORKER_NEW_PASSWORD }),
  });
  check('El servidor rechaza el acceso del trabajador eliminado', deletedApi.status === 401, String(deletedApi.status));

  /* ====================================================================== */
  section('14. Modo consulta (no administradores)');
  await page.click('.guest-button');
  await page.waitForSelector('.app-shell', { timeout: 10000 });
  await page.waitForTimeout(500);
  check('Panel de consulta', clean(await page.textContent('.page-heading h2')) === 'Información del inventario', clean(await page.textContent('.page-heading h2')));
  check('Sin botones de administración en panel', (await page.locator('.heading-actions').count()) === 0);
  const guestNav = await page.$$eval('.sidebar .nav-item', (els) => els.map((el) => el.textContent.trim()));
  check('Navegación de consulta limitada', guestNav.join(',') === 'Panel,Inventario,Conexión', guestNav.join(','));
  await waitFor(async () => /Catálogo actualizado/.test(await pill(page)), { timeout: 25000, interval: 300, label: 'catálogo de consulta actualizado' });
  check('Catálogo de consulta sincronizado', true, await pill(page));
  const guestKpis = await page.$$eval('.kpi-card', (cards) => cards.map((c) => c.innerText.replace(/\n+/g, ' | ')));
  check('KPIs de consulta con 18 disponibles para venta', guestKpis.some((k) => /Disponibles para la venta \| 18/.test(k)), guestKpis.join(' || '));
  check('Producto con mayor movimiento en consulta', /Caja de cartón corrugado/.test(await page.textContent('.top-card-info h3')), clean(await page.textContent('.top-card-info h3')));
  check('Consultas muestran productos disponibles para venta', (await page.locator('.sale-row').count()) === 5);
  await shot(page, '19-guest-dashboard', { fullPage: true });

  await go(page, 'Inventario');
  check('Consulta lista 28 productos activos', (await resultsCount(page)) === 28, `resultados=${await resultsCount(page)}`);
  check(
    'Consulta sin botón Nuevo producto pero con exportación a PDF',
    (await page.locator('.inventory-page .heading-actions button:has-text("Nuevo producto")').count()) === 0 &&
      (await page.locator('.inventory-page .heading-actions button:has-text("Exportar PDF")').count()) === 1,
  );
  check('Consulta sin selector de estado', (await page.locator('#filter-status').count()) === 0 && /Solo productos activos/.test(clean(await page.locator('.guest-filter-note').innerText())));
  check('Consulta sin acciones de fila', (await page.locator('.row-actions').count()) === 0);
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Consulta ve el producto con precio y stock', text.includes(NAME) && /\$15,75/.test(text) && /3 Unidad/.test(text), text);
  await shot(page, '20-guest-inventory');

  /* Actualización externa visible para consulta */
  const entrada = {
    id: `mov-e2e-otro-entrada-${Date.now()}`,
    productId: sp.id,
    type: 'entrada',
    quantity: 2,
    reason: 'Compra a proveedor',
    note: 'Reposición E2E para consulta',
    createdAt: new Date().toISOString(),
    createdBy: EMAIL,
    createdByName: 'Administrador',
    deviceId: 'otro-dispositivo-e2e',
  };
  const token2 = (await apiLogin()).token;
  const entradaResult = await apiSync(token2, { since: 0, products: [], movements: [entrada], activities: [] });
  check('Reposición externa aceptada en servidor', entradaResult.acceptedMovementIds.includes(entrada.id));
  await waitServerStock(CODE, 5, 'stock servidor 5 tras reposición');
  await page.click('.sync-pill');
  await waitToast(page, 'Catálogo actualizado');
  await waitFor(async () => /5 Unidad/.test(await rowText(page)), { timeout: 8000, interval: 250, label: 'stock 5 visible en consulta' });
  check('Consulta recibe la actualización al sincronizar', /5 Unidad/.test(await rowText(page)), await rowText(page));
  await page.fill('.filter-card .search-input', '');
  await page.waitForTimeout(300);

  /* Consulta sin conexión */
  await context.setOffline(true);
  await waitPill(page, /Sin conexión/, 'pill sin conexión en consulta');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await page.waitForTimeout(600);
  check('Consulta sigue disponible sin conexión tras recargar', /Sin conexión/.test(await pill(page)) && clean(await page.textContent('.page-heading h2')) === 'Información del inventario', `${await pill(page)} · ${clean(await page.textContent('.page-heading h2'))}`);
  await go(page, 'Inventario');
  check('Catálogo local completo sin conexión', (await resultsCount(page)) === 28, `resultados=${await resultsCount(page)}`);
  await context.setOffline(false);
  await waitFor(async () => /Catálogo actualizado/.test(await pill(page)), { timeout: 25000, interval: 300, label: 'actualización tras reconectar en consulta' });
  check('Consulta se actualiza al volver la conexión', true, await pill(page));

  await go(page, 'Conexión');
  check('Pantalla Conexión de consulta', clean(await page.textContent('.page-heading h2')) === 'Conexión y catálogo');
  const tiles = await page.$$eval('.stat-tile', (els) => els.map((el) => el.innerText.replace(/\n+/g, ' | ')));
  check('Tile de productos disponibles = 28', tiles.some((t) => /Productos disponibles \| 28/i.test(t)), tiles.join(' || '));
  check('Acción Actualizar catálogo ahora disponible', (await page.locator('button:has-text("Actualizar catálogo ahora")').count()) === 1);
  await page.waitForSelector('.qr-box img', { timeout: 10000 });
  check('Consulta también muestra el QR de conexión', (await page.locator('.qr-box img').count()) === 1 && (await page.locator('button:has-text("Escanear QR")').count()) === 1);
  await page.click('button:has-text("Actualizar catálogo ahora")');
  await waitToast(page, 'Catálogo actualizado');
  await shot(page, '21-guest-settings', { fullPage: true });

  /* Vista móvil del modo consulta */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('.bottom-nav-item:has-text("Inventario")');
  await page.waitForTimeout(450);
  check('Móvil: navegación inferior de consulta con 3 elementos', (await page.locator('.bottom-nav-item').count()) === 3 && (await page.locator('.bottom-nav').isVisible()));
  check('Móvil: tarjetas de producto visibles y sin acciones', (await page.locator('.product-card').count()) === 12 && (await page.locator('.product-card-actions').count()) === 0);
  await shot(page, '22-guest-inventory-mobile');
  await page.click('.bottom-nav-item:has-text("Panel")');
  await page.waitForTimeout(500);
  await shot(page, '23-guest-dashboard-mobile', { fullPage: true });
  await page.click('.bottom-nav-item:has-text("Conexión")');
  await page.waitForTimeout(400);
  await shot(page, '24-guest-settings-mobile');

  /* Volver a login desde consulta */
  await page.click('.bottom-nav .bottom-nav-item:has-text("Panel")');
  await page.waitForTimeout(300);
  await page.click('.topbar .icon-btn.only-mobile[aria-label="Iniciar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  check('Desde consulta se puede volver al inicio de sesión', true);
  await shot(page, '25-welcome-mobile');

  /* ====================================================================== */
  section('15. Consola y errores');
  /* El intento de acceso del trabajador eliminado (sección 13) produce un 401 esperado en la consola. */
  const unexpectedProblems = problems.filter(
    (p) => !/Failed to load resource: the server responded with a status of 401/.test(p),
  );
  check(
    'Sin errores de consola ni excepciones no controladas',
    unexpectedProblems.length === 0,
    `esperados=${problems.length - unexpectedProblems.length}${unexpectedProblems.length ? ` | ${unexpectedProblems.join(' | ')}` : ''}`,
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.fill('#login-password', DEFAULT_PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  await waitPill(page, /Sincronizado/, 'login final');
  await page.waitForTimeout(500);
  await shot(page, '26-dashboard-final', { fullPage: true });
  await go(page, 'Ajustes');
  await page.waitForTimeout(500);
  await shot(page, '27-settings-final', { fullPage: true });
} catch (error) {
  failures += 1;
  console.error('\nFALLO INESPERADO:', error);
  try { await shot(page, '99-failure'); } catch {}
  try { console.error('Pill:', await pill(page)); } catch {}
  try { console.error('Toast:', (await toastTexts(page)).join(' | ')); } catch {}
  console.error('Problems:', problems);
} finally {
  console.log(`\nRESUMEN: ${results.filter((r) => r.ok).length} OK, ${results.filter((r) => !r.ok).length} fallidos, ${failures ? 'CON ERRORES' : 'TODO BIEN'}`);
  await browser.close();
  process.exitCode = failures ? 1 : 0;
}
