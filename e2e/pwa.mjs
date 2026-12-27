import { BASE, launch, waitFor } from './helpers.mjs';

const results = [];
let failures = 0;
function check(name, condition, extra = '') {
  const ok = Boolean(condition);
  if (!ok) failures += 1;
  results.push({ ok, name, extra });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  →  ${extra}` : ''}`);
}

const { browser, context, page, problems } = await launch();
try {
  const manifestRes = await fetch(`${BASE}/manifest.webmanifest`);
  const manifest = await manifestRes.json();
  check('Manifiesto servido con 200', manifestRes.ok);
  check('name del manifiesto', manifest.name === 'Inventra · Inventario offline-first', manifest.name);
  check('short_name', manifest.short_name === 'Inventra', manifest.short_name);
  check('display standalone', manifest.display === 'standalone', manifest.display);
  check('start_url y scope', manifest.start_url === '/' && manifest.scope === '/', `${manifest.start_url} | ${manifest.scope}`);
  check('theme_color', manifest.theme_color === '#0f766e', manifest.theme_color);
  const sizes = (manifest.icons || []).map((i) => `${i.sizes}:${i.purpose || 'any'}`);
  check('Iconos 192, 512 y maskable', sizes.some((s) => s.startsWith('192x192')) && sizes.some((s) => s.startsWith('512x512')) && sizes.some((s) => s.includes('maskable')), sizes.join(', '));
  for (const icon of manifest.icons || []) {
    const r = await fetch(`${BASE}${icon.src.startsWith('/') ? '' : '/'}${icon.src}`);
    check(`Icono ${icon.src} accesible (${r.status})`, r.ok && (r.headers.get('content-type') || '').includes('image'));
  }

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 20000 });
  const sw = await waitFor(async () => {
    const reg = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return r ? { active: Boolean(r.active), controller: Boolean(navigator.serviceWorker.controller), scope: r.scope } : null;
    });
    return reg && reg.active && reg.controller ? reg : false;
  }, { timeout: 20000, interval: 300, label: 'service worker activo y controlando' });
  check('Service worker activo y controlando la página', sw.active && sw.controller, JSON.stringify(sw));
  await page.waitForTimeout(800);
  const caches = await page.evaluate(async () => {
    const keys = await caches.keys();
    const out = {};
    for (const k of keys) out[k] = (await (await caches.open(k)).keys()).length;
    return out;
  });
  check('Caché precargada con recursos', Object.values(caches).some((n) => n >= 20), JSON.stringify(caches));

  /* Carga offline real: el service worker debe servir el shell desde la caché */
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('text=Accede a tu inventario', { timeout: 20000 });
  check('Recarga sin red servida por el service worker', true);
  await page.fill('#login-password', 'Admin123!');
  await page.click('button[type="submit"]');
  await page.waitForSelector('.sync-pill', { timeout: 20000 });
  const pill = (await page.textContent('.sync-pill')) || '';
  check('Sesión local funciona sin red', /Sin conexión/.test(pill.replace(/\s+/g, ' ')), pill.replace(/\s+/g, ' ').trim());
  await context.setOffline(false);

  check('Sin errores de consola', problems.length === 0, problems.join(' | '));
} catch (error) {
  failures += 1;
  console.error('FALLO INESPERADO:', error);
  console.error('Problems:', problems);
} finally {
  console.log(`RESUMEN PWA: ${results.filter((r) => r.ok).length} OK, ${failures} fallidos`);
  await browser.close();
  process.exitCode = failures ? 1 : 0;
}
