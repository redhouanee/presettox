// Renders Presettox branding (app icon + Inno Setup wizard images) with Chromium's canvas.
// Run: npx electron build/make-assets.js
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const OUT = path.join(__dirname);
const INST = path.join(__dirname, '..', 'installer');

const DRAW = `
function logo(ctx, x, y, s) {
  // Presettox "slider P" mark (build/icon-src/presettox-icon.svg), drawn at any size
  const k = s / 256;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, s, s, 56 * k); ctx.fillStyle = '#0A1A2F'; ctx.fill();
  ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 24 * k; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x + 92 * k, y + 84 * k); ctx.lineTo(x + 92 * k, y + 192 * k); ctx.stroke();
  const g = ctx.createLinearGradient(x + 92 * k, y + 66 * k, x + 164 * k, y + 138 * k);
  g.addColorStop(0, '#6CC4FF'); g.addColorStop(1, '#1E8BFF');
  ctx.strokeStyle = g;
  ctx.beginPath(); ctx.arc(x + 128 * k, y + 102 * k, 36 * k, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}
function icon(s) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d');
  const p = s >= 48 ? s * 0.04 : 0;
  logo(ctx, p, p, s - 2 * p);
  return c.toDataURL('image/png');
}
function wizard(w, h) {
  const k = w / 164;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#202326'); bg.addColorStop(1, '#121314');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  // stylised photo: sunset, split before / after
  const px = 18 * k, py = 158 * k, pw = w - 36 * k, ph = 86 * k;
  ctx.save(); ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 5 * k); ctx.clip();
  const before = ctx.createLinearGradient(0, py, 0, py + ph);
  before.addColorStop(0, '#8d99a6'); before.addColorStop(0.55, '#c9b9a4'); before.addColorStop(0.56, '#59636b'); before.addColorStop(1, '#3c4348');
  ctx.fillStyle = before; ctx.fillRect(px, py, pw, ph);
  const after = ctx.createLinearGradient(0, py, 0, py + ph);
  after.addColorStop(0, '#1d4f73'); after.addColorStop(0.35, '#e0805a'); after.addColorStop(0.55, '#ffcf8a'); after.addColorStop(0.56, '#17384f'); after.addColorStop(1, '#0c1e2b');
  ctx.fillStyle = after; ctx.fillRect(px + pw / 2, py, pw / 2, ph);
  ctx.fillStyle = 'rgba(255,240,210,.9)';
  ctx.beginPath(); ctx.arc(px + pw * 0.5, py + ph * 0.53, 9 * k, Math.PI, 0); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.fillRect(px + pw / 2 - 0.75 * k, py, 1.5 * k, ph);
  ctx.beginPath(); ctx.arc(px + pw / 2, py + ph / 2, 7 * k, 0, 7); ctx.fillStyle = '#1e1e1e'; ctx.fill();
  ctx.lineWidth = 1.5 * k; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.font = '600 ' + 7 * k + 'px "Segoe UI"'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath(); ctx.roundRect(px + 5 * k, py + 5 * k, 30 * k, 11 * k, 5 * k); ctx.fill();
  ctx.beginPath(); ctx.roundRect(px + pw - 30 * k, py + 5 * k, 25 * k, 11 * k, 5 * k); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText('Before', px + 20 * k, py + 13 * k); ctx.fillText('After', px + pw - 17.5 * k, py + 13 * k);
  // brand
  logo(ctx, 18 * k, 34 * k, 40 * k);
  ctx.textAlign = 'left'; ctx.fillStyle = '#f2f2f2';
  ctx.font = '600 ' + 22 * k + 'px "Segoe UI"';
  ctx.fillText('Presettox', 18 * k, 104 * k);
  ctx.fillStyle = '#31a8ff'; ctx.fillRect(18 * k, 113 * k, 26 * k, 2 * k);
  ctx.fillStyle = '#a8a8a8'; ctx.font = 10 * k + 'px "Segoe UI"';
  ctx.fillText('Lightroom presets', 18 * k, 131 * k);
  ctx.fillText('for your photos', 18 * k, 143 * k);
  // preset swatches
  const sw = ['#e0805a', '#3c8fb5', '#c9c9c9', '#7a5cc0', '#5fae6b'];
  sw.forEach((col, i) => { ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(18 * k + i * 26 * k, 258 * k, 20 * k, 20 * k, 4 * k); ctx.fill(); });
  ctx.fillStyle = '#6f6f6f'; ctx.font = 8 * k + 'px "Segoe UI"';
  ctx.fillText('DNG · XMP · LRTEMPLATE', 18 * k, 298 * k);
  return c.toDataURL('image/png');
}
function small(s) {
  const c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, s, s);
  logo(ctx, s * 0.06, s * 0.06, s * 0.88);
  return c.toDataURL('image/png');
}
`;

function bmp24(img) {
  const { width: w, height: h } = img.getSize();
  const src = img.toBitmap(); // BGRA, top-down
  const row = Math.ceil((w * 3) / 4) * 4;
  const buf = Buffer.alloc(54 + row * h);
  buf.write('BM', 0); buf.writeUInt32LE(buf.length, 2); buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14); buf.writeInt32LE(w, 18); buf.writeInt32LE(h, 22);
  buf.writeUInt16LE(1, 26); buf.writeUInt16LE(24, 28); buf.writeUInt32LE(row * h, 34);
  buf.writeInt32LE(2835, 38); buf.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) {
    const o = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      buf[o + x * 3] = src[s]; buf[o + x * 3 + 1] = src[s + 1]; buf[o + x * 3 + 2] = src[s + 2];
    }
  }
  return buf;
}

function ico(pngs) { // [{size, png}]
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, png }, i) => {
    const o = 6 + i * 16;
    head[o] = size >= 256 ? 0 : size; head[o + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += png.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.png)]);
}

process.on('unhandledRejection', (e) => { console.error('FAILED', e); app.exit(1); });
app.whenReady().then(async () => {
  console.log('ready');
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  console.log('loaded');
  await win.webContents.executeJavaScript(DRAW + ';0');
  const fromJs = async (expr) => nativeImage.createFromDataURL(await win.webContents.executeJavaScript(expr));

  // build/icon.ico and build/icon.png come from the Presettox icon pack (build/icon-src) — not regenerated here.

  // Inno Setup: one image per DPI scale (100 %, 125 %, 150 %, 175 %, 200 %)
  const scales = [1, 1.25, 1.5, 1.75, 2];
  for (const k of scales) {
    const tag = Math.round(k * 100);
    const big = await fromJs(`wizard(${Math.round(164 * k)}, ${Math.round(314 * k)})`);
    fs.writeFileSync(path.join(INST, `wizard-${tag}.bmp`), bmp24(big));
    const sm = await fromJs(`small(${Math.round(55 * k)})`);
    fs.writeFileSync(path.join(INST, `wizard-small-${tag}.bmp`), bmp24(sm));
    if (k === 2) fs.writeFileSync(path.join(INST, 'wizard-preview.png'), big.toPNG());
  }
  console.log('assets written');
  app.quit();
});
