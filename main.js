const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');

const PRESET_EXT = ['dng', 'xmp', 'lrtemplate'];
const PHOTO_EXT = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif', 'tif', 'tiff', 'dng'];

const EXPORT_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

let win;
let rendererReady = false;

// Security: the page may only write into folders the user picked in a folder dialog,
// and may only reveal files that Presettox itself exported.
const approvedFile = () => path.join(app.getPath('userData'), 'approved-folders.json');
let approvedFolders = new Set();
const exportedFiles = new Set();
function loadApproved() {
  try { approvedFolders = new Set(JSON.parse(fsSync.readFileSync(approvedFile(), 'utf8')).map((f) => path.resolve(f))); }
  catch { approvedFolders = new Set(); }
}
function approveFolder(f) {
  approvedFolders.add(path.resolve(f));
  try { fsSync.writeFileSync(approvedFile(), JSON.stringify([...approvedFolders])); } catch { /* not fatal */ }
}
const isApproved = (f) => typeof f === 'string' && approvedFolders.has(path.resolve(f));
let pendingPaths = [];

// Files given on the command line (Explorer "Open with Presettox", drag onto the exe)
function pathsFromArgv(argv) {
  const all = PRESET_EXT.concat(PHOTO_EXT);
  return argv.slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith('-') && all.includes(path.extname(a).slice(1).toLowerCase()));
}

async function sendPaths(paths) {
  if (!paths.length) return;
  if (!rendererReady) { pendingPaths.push(...paths); return; }
  win.webContents.send('open-files', await readMany(paths));
}

// Taskbar identity: must match the AppUserModelID of the installer's shortcuts,
// so Windows groups the window under the Presettox icon (not Electron's).
if (process.platform === 'win32') app.setAppUserModelId('com.presettox.app');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', (_e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  sendPaths(pathsFromArgv(argv));
});

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1040,
    minHeight: 660,
    backgroundColor: '#1a1a1a',
    title: 'Presettox',
    // Packaged: Windows takes the icon embedded in Presettox.exe. In dev, electron.exe has Electron's icon.
    icon: app.isPackaged ? undefined : path.join(__dirname, 'build', 'icon.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#1a1a1a', symbolColor: '#b8b8b8', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.setMenuBarVisibility(false);
  // Security: never navigate away from the app or open new windows
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    const p = pendingPaths; pendingPaths = [];
    sendPaths(p);
  });
  if (process.env.PRESETTOX_DEBUG) {
    win.webContents.on('console-message', (e) => console.log('[renderer]', e.message));
    win.webContents.on('did-finish-load', async () => {
      const r = await win.webContents.executeJavaScript(
        'new Promise(r => setTimeout(() => r(JSON.stringify({electron: !!window.presettox, webgl2: !!engine, presets: state.presets.map(p => p.name), photos: state.photos.length})), 1500))');
      console.log('[check]', r);
    });
  }
}

async function readMany(paths) {
  const out = [];
  for (const p of paths) {
    try {
      const data = await fs.readFile(p);
      out.push({ name: path.basename(p), path: p, data });
    } catch (e) {
      out.push({ name: path.basename(p), path: p, error: String(e.message || e) });
    }
  }
  return out;
}

async function walk(dir, exts, acc = []) {
  let entries = [];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, exts, acc);
    else if (exts.includes(path.extname(e.name).slice(1).toLowerCase())) acc.push(full);
  }
  return acc;
}

ipcMain.handle('open-files', async (_e, kind) => {
  const isPreset = kind === 'presets';
  const res = await dialog.showOpenDialog(win, {
    title: isPreset ? 'Import Lightroom presets' : 'Import photos',
    properties: ['openFile', 'multiSelections'],
    filters: isPreset
      ? [{ name: 'Lightroom presets (DNG, XMP, lrtemplate)', extensions: PRESET_EXT }]
      : [{ name: 'Photos', extensions: PHOTO_EXT }, { name: 'All files', extensions: ['*'] }],
  });
  if (res.canceled) return [];
  return readMany(res.filePaths);
});

ipcMain.handle('open-preset-folder', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Import a folder of presets',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return [];
  const root = res.filePaths[0];
  const files = await walk(root, PRESET_EXT);
  const items = await readMany(files);
  // Use the sub-folder name as the preset group
  for (const it of items) {
    const rel = path.relative(root, path.dirname(it.path));
    it.group = rel ? rel.split(path.sep).join(' / ') : path.basename(root);
  }
  return items;
});

ipcMain.handle('choose-folder', async () => {
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose export folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  approveFolder(res.filePaths[0]);
  return res.filePaths[0];
});

ipcMain.handle('folder-allowed', (_e, folder) => isApproved(folder));

ipcMain.handle('save-file', async (_e, folder, name, data) => {
  if (!isApproved(folder)) throw new Error('Choose the export folder again');
  if (typeof name !== 'string' || !(data instanceof Uint8Array || data instanceof ArrayBuffer)) throw new Error('Invalid export');
  name = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  const ext = path.extname(name);
  if (!EXPORT_EXT.includes(ext.toLowerCase())) throw new Error('Invalid export file type');
  const base = path.basename(name, ext);
  let target = path.join(folder, name);
  for (let i = 1; ; i++) {
    try { await fs.access(target); target = path.join(folder, `${base} (${i})${ext}`); }
    catch { break; }
  }
  await fs.writeFile(target, Buffer.from(data), { flag: 'wx' });
  exportedFiles.add(target);
  return target;
});

ipcMain.handle('reveal', (_e, p) => { if (exportedFiles.has(p)) shell.showItemInFolder(p); });

if (gotLock) app.whenReady().then(() => { loadApproved(); pendingPaths = pathsFromArgv(process.argv); createWindow(); });
app.on('window-all-closed', () => app.quit());
