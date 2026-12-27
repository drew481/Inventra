import { BASE, launch, shot, waitFor } from './helpers.mjs';

const EMAIL = 'admin@inventra.local';
const DEFAULT_PASSWORD = 'Admin123!';
const NEW_PASSWORD = 'ClaveSegura2026';
const CODE = 'E2E-001';
const BASE_NAME = 'Producto Prueba E2E';
const NAME = 'Producto Prueba E2E editado';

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

const { browser, context, page, problems } = await launch();

try {
  /* ====================================================================== */
  section('1. Inicio de sesión y panel');
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 20000 });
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
  await searchInventory(page, 'TEC-00');
  check('Buscar por código "TEC-00"', (await resultsCount(page)) === 4);
  await searchInventory(page, 'no-existe-xyz');
  check('Estado vacío de búsqueda', (await page.locator('.empty-state h3').textContent()) === 'Sin resultados');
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
  await page.click('button[form="product-form"]');
  await waitToast(page, 'Producto creado');
  await page.waitForSelector('#product-form', { state: 'detached' });
  check('Producto creado (toast)', true, clean(await toastTexts(page).then((t) => t.join(' | '))));

  await searchInventory(page, CODE);
  let text = await rowText(page);
  check('Producto aparece en inventario con stock inicial 10', /Producto Prueba E2E/.test(text) && /10 Unidad/.test(text) && /\$12,50/.test(text), text);
  await waitPill(page, /Sincronizado/, 'sync tras crear');
  let sp = await waitServerStock(CODE, 10, 'stock servidor tras crear');
  check('Servidor recibió el producto (stock 10, precio 12.5)', sp && sp.price === 12.5 && sp.category === 'Pruebas' && sp.active === true, JSON.stringify({ price: sp?.price, stock: sp?.stock, category: sp?.category }));

  /* ====================================================================== */
  section('4. Editar producto');
  await page.click(`.data-table button[aria-label="Editar ${BASE_NAME}"]`);
  await page.waitForSelector('#product-form');
  const readonlyStock = clean(await page.locator('.readonly-box').innerText());
  check('Stock actual de solo lectura en edición', /10 Unidad/.test(readonlyStock), readonlyStock);
  await page.fill('#product-price', '15.75');
  await page.fill('#product-name', NAME);
  await page.fill('#product-description', 'Descripción actualizada por la prueba E2E.');
  await page.click('button[form="product-form"]');
  await waitToast(page, 'Cambios guardados');
  await page.waitForSelector('#product-form', { state: 'detached' });
  await searchInventory(page, CODE);
  text = await rowText(page);
  check('Cambios reflejados en inventario', text.includes(NAME) && text.includes('$15,75'), text);
  await waitPill(page, /Sincronizado/, 'sync tras editar');
  sp = await waitFor(async () => {
    const p = await serverProduct(CODE);
    return p && p.name === NAME && p.price === 15.75 ? p : false;
  }, { timeout: 25000, interval: 350, label: 'nombre/precio en servidor' });
  check('Servidor recibió la edición', sp.name === NAME && sp.price === 15.75, `${sp.name} · ${sp.price}`);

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
  await page.fill('#history-from', '2026-12-24');
  await page.fill('#history-to', '2026-12-24');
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
  section('10. Cambio de contraseña');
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

  /* Cerrar sesión para probar modo consulta */
  await page.click('.sidebar .sidebar-action[aria-label="Cerrar sesión"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });

  /* ====================================================================== */
  section('11. Modo consulta (no administradores)');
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
  check('KPIs de consulta con 17 disponibles para venta', guestKpis.some((k) => /Disponibles para la venta \| 17/.test(k)), guestKpis.join(' || '));
  check('Producto con mayor movimiento en consulta', /Caja de cartón corrugado/.test(await page.textContent('.top-card-info h3')), clean(await page.textContent('.top-card-info h3')));
  check('Consultas muestran productos disponibles para venta', (await page.locator('.sale-row').count()) === 5);
  await shot(page, '19-guest-dashboard', { fullPage: true });

  await go(page, 'Inventario');
  check('Consulta lista 27 productos activos', (await resultsCount(page)) === 27, `resultados=${await resultsCount(page)}`);
  check('Consulta sin botón Nuevo producto', (await page.locator('.heading-actions').count()) === 0);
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
  check('Catálogo local completo sin conexión', (await resultsCount(page)) === 27, `resultados=${await resultsCount(page)}`);
  await context.setOffline(false);
  await waitFor(async () => /Catálogo actualizado/.test(await pill(page)), { timeout: 25000, interval: 300, label: 'actualización tras reconectar en consulta' });
  check('Consulta se actualiza al volver la conexión', true, await pill(page));

  await go(page, 'Conexión');
  check('Pantalla Conexión de consulta', clean(await page.textContent('.page-heading h2')) === 'Conexión y catálogo');
  const tiles = await page.$$eval('.stat-tile', (els) => els.map((el) => el.innerText.replace(/\n+/g, ' | ')));
  check('Tile de productos disponibles = 27', tiles.some((t) => /Productos disponibles \| 27/i.test(t)), tiles.join(' || '));
  check('Acción Actualizar catálogo ahora disponible', (await page.locator('button:has-text("Actualizar catálogo ahora")').count()) === 1);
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
  await page.click('.topbar .icon-btn.only-mobile[aria-label="Iniciar sesión como administrador"]');
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 10000 });
  check('Desde consulta se puede volver al inicio de sesión', true);
  await shot(page, '25-welcome-mobile');

  /* ====================================================================== */
  section('12. Consola y errores');
  check('Sin errores de consola ni excepciones no controladas', problems.length === 0, problems.join(' | '));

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
