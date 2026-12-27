/**
 * Genera los iconos de la PWA (y del APK Android si existe el proyecto) a partir del logo vectorial.
 * Uso: npm run icons
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, '..');
const publicDir = path.join(clientRoot, 'public');
const iconsDir = path.join(publicDir, 'icons');

const CUBE = `
  <polygon points="24,10 38,17 24,24 10,17" fill="#ffffff" />
  <polygon points="10,17 24,24 24,39 10,32" fill="#ffffff" opacity="0.78" />
  <polygon points="38,17 24,24 24,39 38,32" fill="#ffffff" opacity="0.52" />
  <circle cx="38" cy="10.5" r="4" fill="#fbbf24" />
`;

/** Icono estándar: fondo redondeado + cubo centrado (para "any" y apple-touch). */
function standardIconSvg({ rounded = true } = {}) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12786e"/>
      <stop offset="0.55" stop-color="#0b463f"/>
      <stop offset="1" stop-color="#062722"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.8" cy="0.14" r="0.65">
      <stop offset="0" stop-color="#5eead4" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" ${rounded ? 'rx="116"' : ''} fill="url(#bg)"/>
  <rect width="512" height="512" ${rounded ? 'rx="116"' : ''} fill="url(#glow)"/>
  <g transform="translate(120 116) scale(5.5)">${CUBE}</g>
</svg>`;
}

/** Icono maskable: el fondo ocupa todo el cuadrado y el cubo queda dentro de la zona segura (80 %). */
function maskableIconSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12786e"/>
      <stop offset="0.55" stop-color="#0b463f"/>
      <stop offset="1" stop-color="#062722"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.8" cy="0.14" r="0.65">
      <stop offset="0" stop-color="#5eead4" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <rect width="512" height="512" fill="url(#glow)"/>
  <g transform="translate(150 142) scale(4.45)">${CUBE}</g>
</svg>`;
}

async function renderPng(svg, size, outPath) {
  await sharp(Buffer.from(svg), { density: 384 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function generateAndroidIcons(standardSvg, maskableSvg) {
  const resDir = path.join(clientRoot, 'android', 'app', 'src', 'main', 'res');
  const densities = [
    ['mdpi', 48, 108],
    ['hdpi', 72, 162],
    ['xhdpi', 96, 216],
    ['xxhdpi', 144, 324],
    ['xxxhdpi', 192, 432],
  ];
  const fs = await import('node:fs');
  if (!fs.existsSync(resDir)) return false;
  for (const [density, legacy, foreground] of densities) {
    const dir = path.join(resDir, `mipmap-${density}`);
    if (!fs.existsSync(dir)) continue;
    // ic_launcher e ic_launcher_round: icono completo
    await renderPng(standardSvg, legacy, path.join(dir, 'ic_launcher.png'));
    await renderPng(standardSvg, legacy, path.join(dir, 'ic_launcher_round.png'));
    // ic_launcher_foreground: 108dp con el cubo centrado dentro de la zona segura
    const fgSize = foreground;
    const fgSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
      <g transform="translate(150 142) scale(4.45)">${CUBE}</g>
    </svg>`;
    await renderPng(fgSvg, fgSize, path.join(dir, 'ic_launcher_foreground.png'));
  }
  const splashDirs = fs
    .readdirSync(resDir)
    .filter((name) => name.startsWith('drawable') && fs.existsSync(path.join(resDir, name, 'splash.png')));
  for (const dirName of splashDirs) {
    const file = path.join(resDir, dirName, 'splash.png');
    const meta = await sharp(file).metadata();
    const w = meta.width || 480;
    const h = meta.height || 320;
    const s = Math.round(Math.min(w, h) * 0.34);
    const cx = w / 2;
    const cy = h / 2;
    const splashSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
      <defs>
        <linearGradient id="sb" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#0d544c"/>
          <stop offset="0.55" stop-color="#0b463f"/>
          <stop offset="1" stop-color="#05201c"/>
        </linearGradient>
        <radialGradient id="sg" cx="0.78" cy="0.18" r="0.7">
          <stop offset="0" stop-color="#5eead4" stop-opacity="0.34"/>
          <stop offset="1" stop-color="#5eead4" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#sb)"/>
      <rect width="${w}" height="${h}" fill="url(#sg)"/>
      <g transform="translate(${(cx - s / 2).toFixed(1)} ${(cy - s / 2).toFixed(1)}) scale(${(s / 512).toFixed(5)})">
        <rect x="-20" y="-20" width="552" height="552" rx="150" fill="#041a17" opacity="0.35"/>
        <rect width="512" height="512" rx="116" fill="url(#ib)"/>
        <defs>
          <linearGradient id="ib" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#18998c"/>
            <stop offset="0.55" stop-color="#0f6f65"/>
            <stop offset="1" stop-color="#0a4a43"/>
          </linearGradient>
        </defs>
        <g transform="translate(120 116) scale(5.5)">${CUBE}</g>
      </g>
    </svg>`;
    await sharp(Buffer.from(splashSvg)).resize(w, h).png({ compressionLevel: 9 }).toFile(file);
  }
  return true;
}

async function main() {
  await mkdir(iconsDir, { recursive: true });
  const standardSvg = standardIconSvg({ rounded: true });
  const squareSvg = standardIconSvg({ rounded: false });
  const maskableSvg = maskableIconSvg();

  await writeFile(path.join(publicDir, 'favicon.svg'), standardSvg, 'utf8');
  await writeFile(path.join(publicDir, 'icon.svg'), standardSvg, 'utf8');

  await renderPng(standardSvg, 192, path.join(iconsDir, 'icon-192.png'));
  await renderPng(standardSvg, 512, path.join(iconsDir, 'icon-512.png'));
  await renderPng(maskableSvg, 512, path.join(iconsDir, 'icon-maskable-512.png'));
  await renderPng(maskableSvg, 192, path.join(iconsDir, 'icon-maskable-192.png'));
  await renderPng(squareSvg, 180, path.join(iconsDir, 'apple-touch-icon.png'));
  await renderPng(standardSvg, 48, path.join(publicDir, 'favicon-48.png'));
  await renderPng(standardSvg, 32, path.join(publicDir, 'favicon-32.png'));

  const androidDone = await generateAndroidIcons(standardSvg, maskableSvg);
  console.log(`Iconos PWA generados en ${publicDir}`);
  console.log(androidDone ? 'Iconos Android actualizados en android/app/src/main/res' : 'Proyecto Android no encontrado; solo se generaron iconos PWA.');
}

main().catch((error) => {
  console.error('No se pudieron generar los iconos:', error);
  process.exit(1);
});
