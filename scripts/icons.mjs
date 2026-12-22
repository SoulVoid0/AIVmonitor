// Draws every icon from one SVG: a house at night with some windows lit.
import fs from 'node:fs';
import sharp from 'sharp';
const house = `<path d="M176 196 256 128 336 196Z" fill="#ffc65c"/><rect x="164" y="196" width="184" height="196" rx="8" fill="#e7ecf3"/>` +
  [[188, 222, 1], [266, 222, 0], [188, 304, 0], [266, 304, 1]].map(([x, y, on]) => `<rect x="${x}" y="${y}" width="58" height="62" rx="7" fill="${on ? '#f0a81c' : '#2f3d50'}"/>`).join('');
const svg = (inner, bg = '') => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${bg}${inner}</svg>`);
const grow = (k, s) => `<g transform="translate(256 260) scale(${k}) translate(-256 -260)">${s}</g>`;
const full = svg(grow(1.18, house), '<rect width="512" height="512" rx="112" fill="#1b2a40"/>');
const out = (src, size, file) => sharp(src, { density: 300 }).resize(size, size).png().toFile(file);
fs.mkdirSync('build', { recursive: true });
await out(full, 512, 'build/icon.png');
await out(svg(grow(1.75, house)), 64, 'build/tray.png');
const res = 'android/app/src/main/res';
if (fs.existsSync(res)) {
  for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const dir = `${res}/mipmap-${d}`;
    fs.mkdirSync(dir, { recursive: true });
    await out(full, 48 * k, `${dir}/ic_launcher.png`);
    await out(svg(grow(1.18, house), '<circle cx="256" cy="256" r="256" fill="#1b2a40"/>'), 48 * k, `${dir}/ic_launcher_round.png`);
    await out(svg(grow(0.95, house)), 108 * k, `${dir}/ic_launcher_foreground.png`);
  }
}
