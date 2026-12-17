'use strict';

// ---------------------------------------------------------------- platform bridge
const $ = (id) => document.getElementById(id);
const api = window.presettox || {
  isElectron: false,
  openFiles: (kind) => new Promise((resolve) => {
    const inp = kind === 'presets' ? $('file-presets') : $('file-photos');
    inp.value = '';
    inp.onchange = async () => resolve(await Promise.all([...inp.files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    inp.click();
  }),
  openPresetFolder: null,
  chooseFolder: async () => 'Downloads',
  saveFile: async (_folder, name, data) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    return name;
  },
  reveal: async () => {},
};
if (api.isElectron) document.body.classList.add('electron');

// ---------------------------------------------------------------- state
const PRESET_EXT = ['xmp', 'lrtemplate'];
const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif', 'tif', 'tiff', 'jfif'];
const PREVIEW_MAX = 2560;
const state = {
  presets: [],
  photos: [],
  current: -1,
  mode: 'loupe',
  split: 0.5,
  showBefore: false,
  hoverPreset: undefined,
  search: '',
  closedGroups: new Set(JSON.parse(localStorage.getItem('presettox.closed') || '[]')),
  closedSecs: new Set(JSON.parse(localStorage.getItem('presettox.secs') || '["Detail"]')),
  exportFolder: localStorage.getItem('presettox.folder') || null,
  views: [],
};
let uid = Date.now();
const newId = () => (uid++).toString(36);

const canvas = $('view');
let engine;
try { engine = new Engine(canvas); } catch (e) { alert('Presettox needs WebGL2: ' + e.message); throw e; }

function loadLibrary() {
  try {
    const list = JSON.parse(localStorage.getItem('presettox.presets') || '[]');
    const d = Preset.defaults();
    state.presets = list.filter((p) => p && p.settings).map((p) => ({ ...p, settings: { ...d, ...p.settings } }));
  } catch { state.presets = []; }
}
function saveLibrary() {
  try { localStorage.setItem('presettox.presets', JSON.stringify(state.presets)); }
  catch { toast('Could not save the preset library (storage full)', true); }
}
const cur = () => state.photos[state.current] || null;
const presetById = (id) => state.presets.find((p) => p.id === id) || null;

// ---------------------------------------------------------------- toast & menus
let toastTimer;
function toast(msg, err = false) {
  const t = $('toast');
  t.textContent = msg;
  t.className = err ? 'err' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), err ? 5000 : 2600);
}
function contextMenu(x, y, items) {
  const m = $('ctx');
  m.innerHTML = '';
  for (const it of items) {
    const d = document.createElement('div');
    d.textContent = it.label;
    if (it.danger) d.className = 'danger';
    d.onclick = () => { m.hidden = true; it.run(); };
    m.appendChild(d);
  }
  m.hidden = false;
  m.style.left = Math.min(x, innerWidth - 180) + 'px';
  m.style.top = Math.min(y, innerHeight - items.length * 32 - 10) + 'px';
}
window.addEventListener('pointerdown', (e) => { if (!$('ctx').contains(e.target)) $('ctx').hidden = true; });

// ---------------------------------------------------------------- settings
const SLIDERS = {
  Light: [
    { key: 'exposure', label: 'Exposure', min: -5, max: 5, step: 0.01, dec: 2 },
    { key: 'contrast', label: 'Contrast' },
    { key: 'highlights', label: 'Highlights' },
    { key: 'shadows', label: 'Shadows' },
    { key: 'whites', label: 'Whites' },
    { key: 'blacks', label: 'Blacks' },
  ],
  Color: [
    { key: 'temp', label: 'Temp', cls: 'temp' },
    { key: 'tint', label: 'Tint', cls: 'tint' },
    { key: 'vibrance', label: 'Vibrance' },
    { key: 'saturation', label: 'Saturation' },
  ],
  Effects: [
    { key: 'texture', label: 'Texture' },
    { key: 'clarity', label: 'Clarity' },
    { key: 'dehaze', label: 'Dehaze' },
    { key: 'vignette', label: 'Vignette' },
    { key: 'grain', label: 'Grain', min: 0, max: 100 },
  ],
  Detail: [
    { key: 'sharpness', label: 'Sharpening', min: 0, max: 150 },
  ],
};
const ALL_SLIDERS = Object.values(SLIDERS).flat();

function effective(ph, presetOverride) {
  const pid = presetOverride !== undefined ? presetOverride : ph.presetId;
  const pre = presetById(pid);
  const a = ph.amount / 100;
  const base = pre ? Preset.scale(pre.settings, a) : Preset.scale(Preset.defaults(), 1);
  const s = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(ph.adj)) s[k] = (s[k] || 0) + v;
  return { s, base, curveAmount: pre ? a : 0 };
}

// ---------------------------------------------------------------- rendering
let rafPending = false;
function render() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => { rafPending = false; drawNow(); });
}

function layoutViews(ph) {
  const r = $('stage').getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  if (!ph) return [];
  const pad = 18 * dpr;
  const fit = (aw, ah) => {
    const sc = Math.min(aw / ph.w, ah / ph.h, 2 * dpr);
    return [ph.w * sc, ph.h * sc];
  };
  const before = state.showBefore;
  if (state.mode === 'side') {
    const gap = 8 * dpr, aw = (W - pad * 2 - gap) / 2, ah = H - pad * 2;
    const [w, h] = fit(aw, ah);
    const y = (H - h) / 2, cx = W / 2;
    return [
      { x: cx - gap / 2 - w, y, w, h, mode: 'before', split: null },
      { x: cx + gap / 2, y, w, h, mode: before ? 'before' : 'after', split: null },
    ];
  }
  const [w, h] = fit(W - pad * 2, H - pad * 2);
  return [{
    x: (W - w) / 2, y: (H - h) / 2, w, h,
    mode: before ? 'before' : 'after',
    split: state.mode === 'split' && !before ? state.split : null,
  }];
}

function drawNow() {
  const ph = cur();
  const views = layoutViews(ph);
  state.views = views;
  if (ph) {
    const { s, curveAmount } = effective(ph, state.hoverPreset);
    engine.setParams(s, curveAmount, ph.seed);
  }
  engine.draw(ph ? ph.preview : null, views);
  updateOverlays(views);
  scheduleHistogram();
}

function updateOverlays(views) {
  const dpr = devicePixelRatio || 1;
  const ph = cur();
  const handle = $('split-handle'), tb = $('tag-before'), ta = $('tag-after');
  handle.hidden = tb.hidden = ta.hidden = true;
  if (!ph) return;
  if (state.mode === 'split' && views[0] && views[0].split != null) {
    const v = views[0];
    handle.hidden = false;
    handle.style.left = (v.x + v.split * v.w) / dpr + 'px';
    handle.style.top = v.y / dpr + 'px';
    handle.style.height = v.h / dpr + 'px';
    tb.hidden = ta.hidden = false;
    tb.style.left = v.x / dpr + 10 + 'px';
    ta.style.left = ''; ta.style.right = (canvas.width - v.x - v.w) / dpr + 10 + 'px';
  } else if (state.mode === 'side') {
    tb.hidden = ta.hidden = false;
    tb.style.left = views[0].x / dpr + 10 + 'px';
    ta.style.right = ''; ta.style.left = views[1].x / dpr + 10 + 'px';
    tb.style.top = ta.style.top = views[0].y / dpr + 10 + 'px';
  } else if (state.showBefore) {
    tb.hidden = false;
    tb.style.left = views[0].x / dpr + 10 + 'px';
  }
  if (state.mode !== 'side') tb.style.top = ta.style.top = (views[0] ? views[0].y / dpr + 10 : 12) + 'px';
  const hp = state.hoverPreset !== undefined ? presetById(state.hoverPreset) : null;
  const ht = $('hover-tag');
  ht.hidden = !hp;
  if (hp) ht.textContent = 'Preview: ' + hp.name;
}

// histogram ---------------------------------------------------
let histoTimer;
function scheduleHistogram() {
  clearTimeout(histoTimer);
  histoTimer = setTimeout(drawHistogram, 90);
}
function drawHistogram() {
  const cv = $('histogram'), ctx = cv.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (cv.width !== W) { cv.width = W; cv.height = H; }
  ctx.clearRect(0, 0, W, H);
  const ph = cur();
  if (!ph) { $('histo-info').innerHTML = ''; return; }
  const sc = 200 / Math.max(ph.preview.w, ph.preview.h);
  const w = Math.max(1, Math.round(ph.preview.w * sc)), h = Math.max(1, Math.round(ph.preview.h * sc));
  const px = engine.renderPixels(ph.preview, w, h, state.showBefore ? 'before' : 'after');
  const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let clipLo = 0, clipHi = 0;
  for (let i = 0; i < px.length; i += 4) {
    bins[0][px[i]]++; bins[1][px[i + 1]]++; bins[2][px[i + 2]]++;
    const m = Math.max(px[i], px[i + 1], px[i + 2]), n = Math.min(px[i], px[i + 1], px[i + 2]);
    if (m >= 254) clipHi++;
    if (n <= 1) clipLo++;
  }
  let peak = 1;
  for (const b of bins) for (let i = 2; i < 254; i++) peak = Math.max(peak, b[i]);
  // grid
  ctx.strokeStyle = 'rgba(255,255,255,.06)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const x = Math.round((W * i) / 4) + 0.5; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  ctx.globalCompositeOperation = 'lighter';
  const cols = ['rgba(200,60,60,.75)', 'rgba(60,180,70,.75)', 'rgba(60,100,220,.8)'];
  bins.forEach((b, c) => {
    ctx.fillStyle = cols[c];
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let i = 0; i < 256; i++) {
      const v = Math.min(1, b[i] / (peak * 1.05));
      ctx.lineTo((i / 255) * W, H - Math.sqrt(v) * (H - 4));
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  });
  ctx.globalCompositeOperation = 'source-over';
  const total = px.length / 4;
  const pct = (n) => ((n / total) * 100).toFixed(1) + '%';
  $('histo-info').innerHTML = `<span>Shadows clip ${pct(clipLo)}</span><span>${ph.w} × ${ph.h}</span><span>Highlights clip ${pct(clipHi)}</span>`;
}

// ---------------------------------------------------------------- presets panel
function presetMatches(p) {
  const q = state.search.trim().toLowerCase();
  return !q || p.name.toLowerCase().includes(q) || (p.group || '').toLowerCase().includes(q);
}
function visiblePresets() {
  return state.presets.filter(presetMatches)
    .sort((a, b) => (a.group || '').localeCompare(b.group || '') || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

function renderPresetList() {
  const list = $('preset-list');
  list.innerHTML = '';
  if (!state.presets.length) {
    list.innerHTML = `<div class="list-empty">No presets yet.<br>Import Lightroom mobile <b>.dng</b> presets,<br><b>.xmp</b> or <b>.lrtemplate</b> files.<br><button class="btn primary" id="le-import">Import presets</button></div>`;
    $('le-import').onclick = () => importDialog('presets');
    return;
  }
  const ph = cur();
  const activeId = ph ? ph.presetId : null;
  // "None" entry
  const none = presetRow({ id: null, name: 'None (original)', group: '' }, activeId === null && !!ph);
  list.appendChild(none);
  const groups = new Map();
  for (const p of visiblePresets()) {
    const g = p.group || 'Imported';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(p);
  }
  for (const [g, items] of groups) {
    const head = document.createElement('div');
    const closed = state.closedGroups.has(g) && !state.search;
    head.className = 'group-h' + (closed ? ' closed' : '');
    head.innerHTML = `<svg class="chev" viewBox="0 0 10 10"><path d="M2 3l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg><span></span><span class="cnt">${items.length}</span>`;
    head.children[1].textContent = g;
    head.onclick = () => {
      if (state.closedGroups.has(g)) state.closedGroups.delete(g); else state.closedGroups.add(g);
      localStorage.setItem('presettox.closed', JSON.stringify([...state.closedGroups]));
      renderPresetList();
    };
    head.oncontextmenu = (e) => {
      e.preventDefault();
      contextMenu(e.clientX, e.clientY, [{ label: `Delete group "${g}"`, danger: true, run: () => deleteGroup(g) }]);
    };
    list.appendChild(head);
    if (closed) continue;
    for (const p of items) list.appendChild(presetRow(p, p.id === activeId));
  }
  const active = list.querySelector('.preset.active');
  if (active && !list.dataset.scrolled) { active.scrollIntoView({ block: 'nearest' }); }
}

function presetRow(p, active) {
  const row = document.createElement('div');
  row.className = 'preset' + (active ? ' active' : '');
  row.dataset.id = p.id == null ? '' : p.id;
  const ph = cur();
  // a DNG preset shows its own photo; other presets show the current photo with the preset applied
  const thumbUrl = p.cover || (ph ? (p.id == null ? ph.thumbUrl : ph.presetThumbs.get(p.id)) : null);
  row.innerHTML = `<div class="thumb"></div><div class="meta"><div class="pname"></div><div class="psub"></div></div>`;
  if (thumbUrl) row.querySelector('.thumb').style.backgroundImage = `url(${thumbUrl})`;
  row.querySelector('.pname').textContent = p.name;
  if (p.id != null) row.querySelector('.psub').textContent = describe(p.settings);
  row.onclick = () => applyPreset(p.id);
  row.onmouseenter = () => { if (cur()) { state.hoverPreset = p.id; render(); } };
  row.onmouseleave = () => { if (state.hoverPreset !== undefined) { state.hoverPreset = undefined; render(); } };
  if (p.id != null) {
    row.oncontextmenu = (e) => {
      e.preventDefault();
      contextMenu(e.clientX, e.clientY, [
        { label: 'Apply', run: () => applyPreset(p.id) },
        { label: 'Apply to all photos', run: () => { state.photos.forEach((x) => (x.presetId = p.id)); refreshAll(); } },
        { label: 'Rename', run: () => renamePreset(row, p) },
        { label: 'Delete preset', danger: true, run: () => deletePreset(p.id) },
      ]);
    };
  }
  return row;
}

function describe(s) {
  const tags = [];
  if (s.gray) tags.push('B&W');
  if (s.curve || s.curveR || s.curveG || s.curveB) tags.push('Curve');
  if (s.hslHue.concat(s.hslSat, s.hslLum).some((v) => v)) tags.push('HSL');
  if (s.gradeSh.s || s.gradeHi.s || s.gradeMid.s || s.gradeGlobal.s) tags.push('Grading');
  if (s.grain) tags.push('Grain');
  if (s.exposure) tags.push((s.exposure > 0 ? '+' : '') + s.exposure.toFixed(2) + ' EV');
  return tags.join(' · ') || 'Basic';
}

function renamePreset(row, p) {
  const nameEl = row.querySelector('.pname');
  const inp = document.createElement('input');
  inp.value = p.name;
  inp.style.cssText = 'width:100%;background:#1b1b1b;border:1px solid #31a8ff;border-radius:3px;padding:1px 4px;outline:none';
  nameEl.replaceWith(inp);
  inp.focus(); inp.select();
  const done = (save) => {
    if (save && inp.value.trim()) { p.name = inp.value.trim(); saveLibrary(); }
    renderPresetList(); updateApplied();
  };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); };
  inp.onblur = () => done(true);
  inp.onclick = (e) => e.stopPropagation();
}
function deletePreset(id) {
  const p = presetById(id);
  if (!p || !confirm(`Remove preset "${p.name}" from Presettox?\n(The file on disk is not touched.)`)) return;
  state.presets = state.presets.filter((x) => x.id !== id);
  state.photos.forEach((ph) => { if (ph.presetId === id) ph.presetId = null; });
  saveLibrary(); refreshAll();
}
function deleteGroup(g) {
  const n = state.presets.filter((p) => (p.group || 'Imported') === g).length;
  if (!confirm(`Remove the ${n} presets of group "${g}" from Presettox?`)) return;
  const ids = new Set(state.presets.filter((p) => (p.group || 'Imported') === g).map((p) => p.id));
  state.presets = state.presets.filter((p) => !ids.has(p.id));
  state.photos.forEach((ph) => { if (ids.has(ph.presetId)) ph.presetId = null; });
  saveLibrary(); refreshAll();
}

function applyPreset(id) {
  const ph = cur();
  if (!ph) { toast('Import a photo first'); return; }
  ph.presetId = id;
  state.hoverPreset = undefined;
  refreshAll();
}

// preset thumbnails rendered from the current photo
let thumbToken = 0;
const thumbCanvas = document.createElement('canvas');
async function generatePresetThumbs() {
  const token = ++thumbToken;
  const ph = cur();
  if (!ph) return;
  for (const p of visiblePresets()) {
    if (token !== thumbToken) return;
    if (p.cover || ph.presetThumbs.has(p.id)) continue;
    const { w, h } = ph.small;
    engine.setParams(Preset.scale(p.settings, 1), 1, ph.seed);
    const px = engine.renderPixels(ph.small, w, h);
    thumbCanvas.width = w; thumbCanvas.height = h;
    thumbCanvas.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
    const url = thumbCanvas.toDataURL('image/jpeg', 0.82);
    ph.presetThumbs.set(p.id, url);
    const el = $('preset-list').querySelector(`.preset[data-id="${p.id}"] .thumb`);
    if (el) el.style.backgroundImage = `url(${url})`;
    await new Promise((r) => setTimeout(r, 0));
  }
  render(); // restore current params
}

// ---------------------------------------------------------------- right panels
const sliderEls = {};
function buildPanels() {
  const root = $('panels');
  root.innerHTML = '';
  for (const [name, defs] of Object.entries(SLIDERS)) {
    const sec = section(name);
    for (const d of defs) {
      const min = d.min ?? -100, max = d.max ?? 100, step = d.step ?? 1;
      const row = document.createElement('div');
      row.className = 'slider-row' + (d.cls ? ' ' + d.cls : '');
      row.innerHTML = `<label>${d.label}</label><input class="val" /><input type="range" min="${min}" max="${max}" step="${step}" />`;
      const [val, range] = [row.querySelector('.val'), row.querySelector('input[type=range]')];
      const setFromValue = (v) => {
        const ph = cur();
        if (!ph) return;
        v = Math.max(min, Math.min(max, v));
        const { base } = effective(ph);
        ph.adj[d.key] = v - (base[d.key] || 0);
        if (Math.abs(ph.adj[d.key]) < 1e-6) delete ph.adj[d.key];
        syncSliders(); render(); updateFilmBadge(ph);
      };
      range.oninput = () => setFromValue(parseFloat(range.value));
      val.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { setFromValue(parseFloat(val.value) || 0); val.blur(); }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          setFromValue((parseFloat(val.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1));
        }
      };
      val.onblur = () => syncSliders();
      row.ondblclick = (e) => { if (e.target === val) return; const ph = cur(); if (!ph) return; delete ph.adj[d.key]; syncSliders(); render(); };
      row.title = 'Double-click to reset to the preset value';
      sec.body.appendChild(row);
      sliderEls[d.key] = { row, val, range, d };
    }
    root.appendChild(sec.el);
  }
  const info = section('Preset contents');
  info.body.id = 'preset-info';
  root.appendChild(info.el);
}

function section(name) {
  const el = document.createElement('div');
  el.className = 'sec' + (state.closedSecs.has(name) ? ' closed' : '');
  el.innerHTML = `<div class="sec-h"><span>${name}</span><svg class="chev" viewBox="0 0 10 10"><path d="M2 3l3 4 3-4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></div><div class="sec-b"></div>`;
  el.firstChild.onclick = () => {
    el.classList.toggle('closed');
    if (el.classList.contains('closed')) state.closedSecs.add(name); else state.closedSecs.delete(name);
    localStorage.setItem('presettox.secs', JSON.stringify([...state.closedSecs]));
  };
  return { el, body: el.lastChild };
}

function fmt(v, d) {
  const dec = d.dec ?? 0;
  const n = Number(v.toFixed(dec));
  return (n > 0 && (d.min ?? -100) < 0 ? '+' : '') + n.toFixed(dec);
}

function syncSliders() {
  const ph = cur();
  const eff = ph ? effective(ph).s : Preset.defaults();
  for (const { row, val, range, d } of Object.values(sliderEls)) {
    const v = eff[d.key] || 0;
    range.value = v;
    if (document.activeElement !== val) val.value = fmt(v, d);
    row.classList.toggle('changed', Math.abs(v) > 1e-6);
    range.disabled = val.disabled = !ph;
  }
  const a = ph ? ph.amount : 100;
  $('amount').value = a;
  if (document.activeElement !== $('amount-val')) $('amount-val').value = a;
  $('amount').disabled = $('amount-val').disabled = !ph || !ph.presetId;
  updateApplied();
}

function updateApplied() {
  const ph = cur();
  const p = ph ? presetById(ph.presetId) : null;
  const edited = ph && Object.keys(ph.adj).length;
  $('applied-name').textContent = p ? p.name + (edited ? ' (edited)' : '') : (edited ? 'Custom' : 'None');
  const box = $('preset-info');
  if (!box) return;
  if (!p) { box.innerHTML = '<span class="muted">No preset applied.</span>'; return; }
  const s = p.settings;
  const rows = [
    ['Group', p.group || 'Imported'],
    ['Treatment', s.gray ? 'Black & White' : 'Color'],
    ['Tone curve', s.curve || s.curveR || s.curveG || s.curveB ? [s.curve && 'Point', s.curveR && 'R', s.curveG && 'G', s.curveB && 'B'].filter(Boolean).join(' + ') : (Object.values(s.param).slice(0, 4).some((v) => v) ? 'Parametric' : '—')],
    ['HSL changes', String(s.hslHue.concat(s.hslSat, s.hslLum).filter((v) => v).length)],
    ['Color grading', s.gradeSh.s || s.gradeHi.s || s.gradeMid.s || s.gradeGlobal.s ? 'Yes' : '—'],
    ['Grain', s.grain ? String(Math.round(s.grain)) : '—'],
  ];
  box.innerHTML = '<div class="info-grid"></div>';
  const g = box.firstChild;
  for (const [k, v] of rows) { const a = document.createElement('span'); a.textContent = k; const b = document.createElement('span'); b.textContent = v; g.append(a, b); }
  const sw = [['Shadows', s.gradeSh], ['Midtones', s.gradeMid], ['Highlights', s.gradeHi], ['Global', s.gradeGlobal]].filter(([, x]) => x.s);
  if (sw.length) {
    const wrap = document.createElement('div');
    wrap.className = 'swatches';
    for (const [n, x] of sw) {
      const d = document.createElement('div');
      d.className = 'swatch';
      d.title = `${n}: hue ${Math.round(x.h)}°, sat ${Math.round(x.s)}`;
      d.style.background = `hsl(${x.h} ${Math.min(100, 30 + x.s)}% 50%)`;
      wrap.appendChild(d);
    }
    box.appendChild(wrap);
  }
}

// ---------------------------------------------------------------- filmstrip
function renderFilm() {
  const film = $('film');
  film.innerHTML = '';
  $('film-count').textContent = state.photos.length ? `${state.photos.length} photo${state.photos.length > 1 ? 's' : ''}${cur() ? ' · ' + cur().name : ''}` : 'No photos';
  state.photos.forEach((ph, i) => {
    const c = document.createElement('div');
    c.className = 'cell' + (i === state.current ? ' sel' : '');
    c.innerHTML = `<img alt="" /><span class="badge" hidden></span><button class="x" title="Remove from Presettox">×</button>`;
    c.querySelector('img').src = ph.thumbUrl;
    c.onclick = () => selectPhoto(i);
    c.querySelector('.x').onclick = (e) => { e.stopPropagation(); removePhoto(i); };
    ph.cellEl = c;
    film.appendChild(c);
    updateFilmBadge(ph);
  });
  $('empty').hidden = state.photos.length > 0;
}
function updateFilmBadge(ph) {
  if (!ph.cellEl) return;
  const b = ph.cellEl.querySelector('.badge');
  const p = presetById(ph.presetId);
  const edited = Object.keys(ph.adj).length > 0;
  b.hidden = !p && !edited;
  b.textContent = p ? p.name + (edited ? ' *' : '') : 'Edited';
}
function removePhoto(i) {
  const ph = state.photos[i];
  engine.deleteTexture(ph.preview);
  engine.deleteTexture(ph.small);
  state.photos.splice(i, 1);
  if (state.current >= state.photos.length) state.current = state.photos.length - 1;
  refreshAll(true);
}
function selectPhoto(i) {
  if (i < 0 || i >= state.photos.length) return;
  state.current = i;
  refreshAll(true);
  const el = state.photos[i].cellEl;
  if (el) el.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function refreshAll(photoChanged = false) {
  renderFilm();
  renderPresetList();
  syncSliders();
  const ph = cur();
  $('photo-info').textContent = ph ? `${ph.name} · ${ph.w} × ${ph.h}` : '';
  render();
  if (photoChanged || ph) generatePresetThumbs();
}

// ---------------------------------------------------------------- import
const extOf = (n) => (n.split('.').pop() || '').toLowerCase();

async function decodeImage(bytes, ext) {
  if (ext === 'dng') {
    // phone DNG raw: use the largest embedded JPEG preview
    const cands = [];
    for (let i = 0; i < bytes.length - 3 && cands.length < 40; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) cands.push(i);
    }
    let best = null;
    for (const pos of cands) {
      try {
        const bmp = await createImageBitmap(new Blob([bytes.subarray(pos)], { type: 'image/jpeg' }));
        if (!best || bmp.width * bmp.height > best.width * best.height) { if (best) best.close(); best = bmp; } else bmp.close();
      } catch { /* not decodable */ }
    }
    if (best) return best;
    throw new Error('this DNG has no viewable preview inside');
  }
  return createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
}

async function resized(bmp, maxEdge) {
  const sc = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height));
  if (sc >= 1) return bmp;
  return createImageBitmap(bmp, { resizeWidth: Math.max(1, Math.round(bmp.width * sc)), resizeHeight: Math.max(1, Math.round(bmp.height * sc)), resizeQuality: 'high' });
}

async function addPhoto(name, bytes) {
  const ext = extOf(name);
  const full = await decodeImage(bytes, ext);
  const prevBmp = await resized(full, Math.min(PREVIEW_MAX, engine.maxTex));
  const smallBmp = await resized(full, 120);
  const ph = {
    id: newId(), name, ext, bytes, w: full.width, h: full.height,
    preview: engine.createTexture(prevBmp), small: engine.createTexture(smallBmp),
    presetId: null, amount: 100, adj: {}, seed: Math.random() * 100, presetThumbs: new Map(),
  };
  const tb = await resized(full, 200);
  thumbCanvas.width = tb.width; thumbCanvas.height = tb.height;
  thumbCanvas.getContext('2d').drawImage(tb, 0, 0);
  ph.thumbUrl = thumbCanvas.toDataURL('image/jpeg', 0.8);
  for (const b of new Set([full, prevBmp, smallBmp, tb])) b.close();
  state.photos.push(ph);
  return ph;
}

// the photo embedded in a DNG preset, as a small JPEG data URL (null if it has none)
async function presetCover(bytes) {
  let full;
  try { full = await decodeImage(bytes, 'dng'); } catch { return null; }
  const tb = await resized(full, 200);
  thumbCanvas.width = tb.width; thumbCanvas.height = tb.height;
  thumbCanvas.getContext('2d').drawImage(tb, 0, 0);
  const url = thumbCanvas.toDataURL('image/jpeg', 0.8);
  for (const b of new Set([full, tb])) b.close();
  return url;
}

async function addPresetFromFile(name, bytes, group) {
  const parsed = Preset.fromFile(name, bytes, group);
  const cover = extOf(name) === 'dng' ? await presetCover(bytes) : null;
  const existing = state.presets.find((p) => p.name === parsed.name && (p.group || '') === (parsed.group || ''));
  if (existing) { existing.settings = parsed.settings; if (cover) existing.cover = cover; return existing; }
  const p = { id: newId(), ...parsed };
  if (cover) p.cover = cover;
  state.presets.push(p);
  return p;
}

// items: [{name, data, group?}], hint: 'photos' | 'presets' | null
async function importItems(items, hint) {
  let nPresets = 0, nPhotos = 0, lastPreset = null;
  const errors = [];
  const firstNewPhoto = state.photos.length;
  for (const it of items) {
    if (it.error) { errors.push(`${it.name}: ${it.error}`); continue; }
    const bytes = it.data instanceof Uint8Array ? it.data : new Uint8Array(it.data);
    const ext = extOf(it.name);
    let asPreset = PRESET_EXT.includes(ext);
    if (ext === 'dng') asPreset = hint === 'presets' ? true : hint === 'photos' ? false : Preset.hasSettings(bytes);
    try {
      if (asPreset) { lastPreset = await addPresetFromFile(it.name, bytes, it.group); nPresets++; }
      else if (PHOTO_EXT.includes(ext) || ext === 'dng' || hint === 'photos') { await addPhoto(it.name, bytes); nPhotos++; }
      else errors.push(`${it.name}: unsupported file type`);
    } catch (e) {
      errors.push(`${it.name}: ${e.message || e}`);
    }
  }
  if (nPresets) {
    saveLibrary();
    state.photos.forEach((ph) => { for (const p of state.presets) ph.presetThumbs.delete(p.id); });
    if (lastPreset && lastPreset.group) { state.closedGroups.delete(lastPreset.group); }
  }
  if (nPhotos) state.current = firstNewPhoto;
  else if (state.current < 0 && state.photos.length) state.current = 0;
  refreshAll(nPhotos > 0);
  const parts = [];
  if (nPhotos) parts.push(`${nPhotos} photo${nPhotos > 1 ? 's' : ''}`);
  if (nPresets) parts.push(`${nPresets} preset${nPresets > 1 ? 's' : ''}`);
  if (errors.length) {
    console.warn(errors);
    toast((parts.length ? `Imported ${parts.join(' and ')}. ` : '') + `${errors.length} file(s) skipped — ${errors[0]}`, true);
  } else if (parts.length) toast(`Imported ${parts.join(' and ')}`);
}

async function importDialog(kind) {
  const items = await api.openFiles(kind);
  if (items && items.length) await importItems(items, kind);
}
async function importPresetFolder() {
  if (!api.openPresetFolder) return importDialog('presets');
  const items = await api.openPresetFolder();
  if (items && items.length) await importItems(items, 'presets');
  else if (items) toast('No .dng / .xmp / .lrtemplate files in that folder');
}

// drag & drop
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('drop-overlay').hidden = false; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('drop-overlay').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('drop-overlay').hidden = true;
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.length) return;
  const hint = $('left').contains(e.target) ? 'presets' : null;
  const items = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  await importItems(items, hint);
});

// ---------------------------------------------------------------- export
function openExport() {
  if (!state.photos.length) { toast('Import a photo first'); return; }
  $('ex-scope').value = state.photos.length > 1 && state.photos.some((p) => p.presetId) && !cur()?.presetId ? 'all' : 'current';
  $('ex-folder').textContent = api.isElectron ? (state.exportFolder || 'Choose a folder…\u200E') : 'Browser downloads';
  $('ex-choose').hidden = !api.isElectron;
  $('ex-progress').hidden = true;
  $('ex-go').disabled = false;
  $('modal').hidden = false;
}
$('ex-format').onchange = () => { $('ex-quality-field').hidden = $('ex-format').value === 'image/png'; };
$('ex-quality').oninput = () => { $('ex-quality-val').textContent = $('ex-quality').value; };
$('ex-choose').onclick = async () => {
  const f = await api.chooseFolder();
  if (f) { state.exportFolder = f; localStorage.setItem('presettox.folder', f); $('ex-folder').textContent = f; }
};
// About / "not an Adobe product" notice: shown once at first launch, then from the (i) button
function openAbout() { $('about').hidden = false; $('about-ok').focus(); }
function closeAbout() { $('about').hidden = true; localStorage.setItem('presettox.aboutSeen', '1'); }
$('btn-about').onclick = openAbout;
$('about-ok').onclick = closeAbout;
$('about').onclick = (e) => { if (e.target === $('about')) closeAbout(); };
if (!localStorage.getItem('presettox.aboutSeen')) openAbout();

$('ex-cancel').onclick = () => { exportCancel = true; $('modal').hidden = true; };
let exportCancel = false;
$('ex-go').onclick = async () => {
  if (api.isElectron && (!state.exportFolder || !(await api.folderAllowed(state.exportFolder)))) {
    const f = await api.chooseFolder();
    if (!f) return;
    state.exportFolder = f; localStorage.setItem('presettox.folder', f); $('ex-folder').textContent = f;
  }
  const list = $('ex-scope').value === 'all' ? state.photos.slice() : [cur()];
  const type = $('ex-format').value;
  const quality = parseInt($('ex-quality').value, 10) / 100;
  const size = parseInt($('ex-size').value, 10);
  const suffix = $('ex-suffix').value;
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[type];
  exportCancel = false;
  $('ex-go').disabled = true;
  $('ex-progress').hidden = false;
  let last = null, done = 0;
  try {
    for (const ph of list) {
      if (exportCancel) break;
      $('ex-status').textContent = `Exporting ${done + 1} of ${list.length} — ${ph.name}`;
      $('ex-bar').style.width = (done / list.length) * 100 + '%';
      await new Promise((r) => setTimeout(r, 30));
      const bytes = await renderFull(ph, size, type, quality);
      const name = ph.name.replace(/\.[^.]+$/, '') + suffix + '.' + ext;
      last = await api.saveFile(state.exportFolder, name, bytes);
      done++;
    }
    $('ex-bar').style.width = '100%';
    $('modal').hidden = true;
    toast(`Exported ${done} photo${done > 1 ? 's' : ''}` + (api.isElectron ? ` to ${state.exportFolder}` : ''));
    if (last && api.isElectron) api.reveal(last);
  } catch (e) {
    $('ex-status').textContent = 'Export failed: ' + (e.message || e);
    $('ex-go').disabled = false;
  }
  render();
};

async function renderFull(ph, maxEdge, type, quality) {
  const full = await decodeImage(ph.bytes, ph.ext);
  const limit = Math.min(engine.maxTex, maxEdge || Infinity);
  const bmp = await resized(full, limit);
  const tex = engine.createTexture(bmp);
  const { s, curveAmount } = effective(ph);
  engine.setParams(s, curveAmount, ph.seed);
  const px = engine.renderPixels(tex, tex.w, tex.h);
  engine.deleteTexture(tex);
  const oc = new OffscreenCanvas(tex.w, tex.h);
  oc.getContext('2d').putImageData(new ImageData(px, tex.w, tex.h), 0, 0);
  full.close(); if (bmp !== full) bmp.close();
  const blob = await oc.convertToBlob({ type, quality });
  return new Uint8Array(await blob.arrayBuffer());
}

// ---------------------------------------------------------------- toolbar & split
function setMode(m) {
  state.mode = m;
  document.querySelectorAll('#view-modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  render();
}
document.querySelectorAll('#view-modes button').forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));

function setBefore(on) {
  state.showBefore = on;
  $('btn-before').classList.toggle('on', on);
  render();
}
$('btn-before').onpointerdown = () => setBefore(true);
$('btn-before').onpointerup = $('btn-before').onpointerleave = () => { if (state.showBefore) setBefore(false); };

let draggingSplit = false;
function splitFromEvent(e) {
  const v = state.views[0];
  if (!v) return;
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * (devicePixelRatio || 1);
  state.split = Math.max(0, Math.min(1, (x - v.x) / v.w));
  render();
}
$('split-handle').onpointerdown = (e) => { draggingSplit = true; e.target.setPointerCapture?.(e.pointerId); };
canvas.onpointerdown = (e) => { if (state.mode === 'split' && cur()) { draggingSplit = true; splitFromEvent(e); } };
window.addEventListener('pointermove', (e) => { if (draggingSplit) splitFromEvent(e); });
window.addEventListener('pointerup', () => { draggingSplit = false; });

$('btn-reset').onclick = () => {
  const ph = cur();
  if (!ph) return;
  ph.presetId = null; ph.adj = {}; ph.amount = 100;
  refreshAll();
};
$('btn-sync').onclick = () => {
  const ph = cur();
  if (!ph || state.photos.length < 2) { toast('Import more photos to sync'); return; }
  for (const o of state.photos) { o.presetId = ph.presetId; o.amount = ph.amount; o.adj = { ...ph.adj }; }
  refreshAll();
  toast(`Synced settings to ${state.photos.length} photos`);
};

// amount
function setAmount(v) {
  const ph = cur();
  if (!ph) return;
  ph.amount = Math.max(0, Math.min(200, Math.round(v)));
  syncSliders(); render();
}
$('amount').oninput = () => setAmount(parseFloat($('amount').value));
$('amount-val').onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { setAmount(parseFloat($('amount-val').value) || 0); $('amount-val').blur(); } };
$('amount-row').ondblclick = (e) => { if (e.target.id !== 'amount-val') setAmount(100); };

$('preset-search').oninput = (e) => { state.search = e.target.value; renderPresetList(); generatePresetThumbs(); };
$('preset-search').onkeydown = (e) => e.stopPropagation();

$('btn-import-photos').onclick = $('empty-photos').onclick = () => importDialog('photos');
$('btn-import-presets').onclick = $('empty-presets').onclick = $('btn-preset-add').onclick = () => importDialog('presets');
$('btn-preset-folder').onclick = importPresetFolder;
if (!api.openPresetFolder) $('btn-preset-folder').hidden = true;
$('btn-export').onclick = openExport;

// keyboard (Lightroom-like)
window.addEventListener('keydown', (e) => {
  if (!$('about').hidden) { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); closeAbout(); } return; }
  if (!$('modal').hidden) { if (e.key === 'Escape') $('ex-cancel').click(); return; }
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
  const k = e.key;
  if (e.ctrlKey && k.toLowerCase() === 'o') { e.preventDefault(); importDialog('photos'); }
  else if (e.ctrlKey && k.toLowerCase() === 'p') { e.preventDefault(); importDialog('presets'); }
  else if (e.ctrlKey && k.toLowerCase() === 'e') { e.preventDefault(); openExport(); }
  else if (k === '\\') { if (!e.repeat) setBefore(!state.showBefore); }
  else if (k === 'y' || k === 'Y') setMode(e.shiftKey ? (state.mode === 'side' ? 'loupe' : 'side') : (state.mode === 'split' ? 'loupe' : 'split'));
  else if (k === 'ArrowRight' && e.target.type !== 'range') selectPhoto(state.current + 1);
  else if (k === 'ArrowLeft' && e.target.type !== 'range') selectPhoto(state.current - 1);
  else if ((k === 'ArrowDown' || k === 'ArrowUp') && e.target.type !== 'range' && cur()) {
    e.preventDefault();
    const ids = [null, ...visiblePresets().filter((p) => !state.closedGroups.has(p.group || 'Imported') || state.search).map((p) => p.id)];
    let i = ids.indexOf(cur().presetId);
    i = Math.max(0, Math.min(ids.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
    applyPreset(ids[i]);
    $('preset-list').querySelector('.preset.active')?.scrollIntoView({ block: 'nearest' });
  }
});

new ResizeObserver(() => render()).observe($('stage'));

// ---------------------------------------------------------------- boot
loadLibrary();
buildPanels();
refreshAll();
if (api.onOpenFiles) api.onOpenFiles((items) => importItems(items, null));
