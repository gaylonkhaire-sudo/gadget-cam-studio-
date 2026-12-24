// Gadget Cam Studio for Windows: Electron shell with native file writing, FFmpeg finishing, a record hotkey and a tray icon.
const { app, BrowserWindow, ipcMain, dialog, session, globalShortcut, Tray, Menu, nativeImage, nativeTheme, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn } = require('child_process');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// performance: use the GPU for everything it can do, and never slow down when the window is in the background
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('enable-features', 'MediaFoundationD3D11VideoCapture,PlatformHEVCEncoderSupport');

let win = null, tray = null;
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = {};
try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch {}
const saveSettings = () => fsp.writeFile(settingsFile(), JSON.stringify(settings, null, 2)).catch(() => {});

function ffmpegPath() {
  let p = require('ffmpeg-static');
  return p ? p.replace('app.asar', 'app.asar.unpacked') : 'ffmpeg';
}

async function defaultFolder() {
  const dir = path.join(app.getPath('videos'), 'Gadget Cam Studio');
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}
async function folder() {
  if (settings.folder) { try { await fsp.access(settings.folder); return settings.folder; } catch {} }
  settings.folder = await defaultFolder(); saveSettings();
  return settings.folder;
}

function createWindow() {
  nativeTheme.themeSource = settings.look || 'dark';
  const dark = nativeTheme.shouldUseDarkColors;
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 1100, minHeight: 680,
    title: 'Gadget Cam Studio',
    backgroundColor: dark ? '#110f0d' : '#f1e9e0',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: dark ? '#f5f5f7' : '#1d1d1f', height: 52 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  nativeTheme.on('updated', () => win && win.setTitleBarOverlay({ symbolColor: nativeTheme.shouldUseDarkColors ? '#f5f5f7' : '#1d1d1f' }));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // closing while recording
  win.webContents.on('will-prevent-unload', e => {
    const choice = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Keep recording', 'Quit anyway'], defaultId: 0, cancelId: 0,
      message: 'A recording is in progress', detail: 'Quitting now may leave the current files unfinished.' });
    if (choice === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}

function setupPermissions() {
  const allowed = new Set(['media', 'fullscreen', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(allowed.has(perm)));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => allowed.has(perm));
}

function trayIcon() {
  const s = 32, buf = Buffer.alloc(s * s * 4);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const d = Math.hypot(x - s / 2 + .5, y - s / 2 + .5), a = Math.max(0, Math.min(1, s * .38 - d + .5));
    const i = (y * s + x) * 4; buf[i] = 48; buf[i + 1] = 59; buf[i + 2] = 255; buf[i + 3] = Math.round(a * 255);   // BGRA red dot
  }
  return nativeImage.createFromBitmap(buf, { width: s, height: s, scaleFactor: 2 });
}
function setupTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Gadget Cam Studio');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show Gadget Cam Studio', click: () => { if (win) { win.show(); win.focus(); } else createWindow(); } },
    { label: 'Record / Stop    Ctrl+Shift+R', click: () => win && win.webContents.send('hotkey', 'record') },
    { label: 'Open recordings folder', click: async () => shell.openPath(await folder()) },
    { type: 'separator' },
    { label: 'Quit', role: 'quit' },
  ]));
  tray.on('click', () => win && (win.isVisible() ? win.focus() : win.show()));
}

function setupHotkeys() {
  // Record from any app.
  globalShortcut.register('CommandOrControl+Shift+R', () => win && win.webContents.send('hotkey', 'record'));
}

// ---------- file IPC ----------
const streams = new Map();
let nextId = 1;
async function uniquePath(dir, name) {
  const ext = path.extname(name), base = name.slice(0, -ext.length || undefined);
  let p = path.join(dir, name), n = 2;
  while (true) { try { await fsp.access(p); p = path.join(dir, `${base} (${n++})${ext}`); } catch { return p; } }
}

ipcMain.handle('getFolder', () => folder());
ipcMain.handle('chooseFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose where recordings are saved', defaultPath: await folder(), properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  settings.folder = r.filePaths[0]; saveSettings();
  return settings.folder;
});
// backup drive: a second copy of every file, written at the same time
async function backupFolder() {
  if (!settings.backup) return null;
  try { await fsp.access(settings.backup); return settings.backup; } catch { return null; }
}
ipcMain.handle('getBackupFolder', () => settings.backup || null);
ipcMain.handle('chooseBackupFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a backup folder (ideally on another drive)', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  settings.backup = r.filePaths[0]; saveSettings();
  return settings.backup;
});
ipcMain.handle('clearBackupFolder', () => { delete settings.backup; saveSettings(); });
ipcMain.handle('backupFreeSpace', async () => { const d = await backupFolder(); if (!d) return null; const s = await fsp.statfs(d); return s.bavail * s.bsize; });
// rewrite bytes inside a finished file (WAV headers get their final sizes this way)
ipcMain.handle('patch', async (_, p, pos, ab) => { const fh = await fsp.open(p, 'r+'); try { await fh.write(Buffer.from(ab), 0, ab.byteLength, pos); } finally { await fh.close(); } });
ipcMain.handle('openFile', async (_, name, where) => {
  const dir = where === 'backup' ? await backupFolder() : await folder();
  if (!dir) throw new Error('Backup folder not available');
  const p = await uniquePath(dir, name);
  const ws = fs.createWriteStream(p);
  const id = nextId++;
  streams.set(id, { ws, path: p });
  return id;
});
ipcMain.handle('write', (_, id, ab) => new Promise((res, rej) => {
  const s = streams.get(id); if (!s) return rej(new Error('closed'));
  s.ws.write(Buffer.from(ab), err => err ? rej(err) : res());
}));
ipcMain.handle('close', (_, id) => new Promise(res => {
  const s = streams.get(id); if (!s) return res(null);
  streams.delete(id); s.ws.end(() => res(s.path));
}));
ipcMain.handle('writeText', async (_, name, text) => { const p = await uniquePath(await folder(), name); await fsp.writeFile(p, text, 'utf8'); return p; });
ipcMain.handle('freeSpace', async () => { const s = await fsp.statfs(await folder()); return s.bavail * s.bsize; });

// ---------- FFmpeg finishing: constant frame rate MP4 that DaVinci Resolve edits cleanly ----------
function run(args) {
  return new Promise(res => {
    const p = spawn(ffmpegPath(), args, { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err = (err + d).slice(-4000); });
    p.on('close', code => res({ code, err }));
    p.on('error', e => res({ code: -1, err: e.message }));
  });
}
const ENCODERS = {
  h264: b => [['-c:v', 'h264_amf', '-rc', 'cbr', '-b:v', b, '-quality', 'quality'], ['-c:v', 'h264_nvenc', '-preset', 'p5', '-b:v', b], ['-c:v', 'h264_qsv', '-b:v', b], ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17']],
  h265: b => [['-c:v', 'hevc_amf', '-rc', 'cbr', '-b:v', b, '-quality', 'quality'], ['-c:v', 'hevc_nvenc', '-preset', 'p5', '-b:v', b], ['-c:v', 'hevc_qsv', '-b:v', b], ['-c:v', 'libx265', '-preset', 'fast', '-crf', '20', '-tag:v', 'hvc1']],
};
let workingEncoder = {};
ipcMain.handle('finalize', async (_, items, opts) => {
  const out = [];
  for (const it of items) {
    try {
      const dir = path.dirname(it.path), ext = path.extname(it.path), base = path.basename(it.path, ext);
      const src = path.join(dir, base + '.recording' + ext);
      await fsp.rename(it.path, src);
      const dst = await uniquePath(dir, base + '.mp4');
      const fps = String(Math.round(it.fps || 30)), br = String(Math.round((it.bitrate || 16e6) * 1.1));
      const list = ENCODERS[opts.codec === 'h265' ? 'h265' : 'h264'](br);
      const order = workingEncoder[opts.codec] != null ? [list[workingEncoder[opts.codec]], ...list] : list;
      let ok = false, last = '';
      for (const enc of order) {
        const r = await run(['-hide_banner', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-fps_mode', 'cfr', '-r', fps,
          ...enc, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', dst]);
        if (r.code === 0) { ok = true; workingEncoder[opts.codec] = list.indexOf(enc); break; }
        last = r.err.split('\n').filter(Boolean).slice(-2).join(' ');
      }
      if (ok) { await fsp.unlink(src).catch(() => {}); out.push({ ok: true, path: dst }); }
      else { await fsp.rename(src, it.path).catch(() => {}); out.push({ ok: false, path: it.path, error: last }); }
    } catch (e) { out.push({ ok: false, path: it.path, error: e.message }); }
  }
  return out;
});
ipcMain.handle('openFolder', async () => shell.openPath(await folder()));
// "Record again" and deleted takes go to the Recycle Bin, never deleted for good
ipcMain.handle('trash', async (_, paths) => {
  const failed = [];
  for (const p of paths || []) { try { await shell.trashItem(p); } catch (e) { failed.push(p); } }
  return { failed };
});



// ---------- transcription: whisper.cpp on this PC, model downloaded once ----------
const MODEL = { name: 'ggml-large-v3-turbo-q5_0.bin', url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin', min: 400e6 };
const whisperDir = () => app.isPackaged ? path.join(process.resourcesPath, 'whisper') : path.join(__dirname, 'whisper-bin');
const modelPath = () => path.join(app.getPath('userData'), 'models', MODEL.name);
let modelDl = null;
async function ensureModel(progress) {
  try { const st = await fsp.stat(modelPath()); if (st.size > MODEL.min) return modelPath(); } catch {}
  if (modelDl) return modelDl;
  return modelDl = (async () => {
    await fsp.mkdir(path.dirname(modelPath()), { recursive: true });
    const tmp = modelPath() + '.part';
    const res = await fetch(MODEL.url);
    if (!res.ok || !res.body) throw new Error('Model download failed (' + res.status + ')');
    const total = +res.headers.get('content-length') || 0; let got = 0, last = 0;
    const out = fs.createWriteStream(tmp);
    for await (const chunk of res.body) {
      got += chunk.length;
      if (!out.write(Buffer.from(chunk))) await new Promise(r => out.once('drain', r));
      if (total && Date.now() - last > 500) { last = Date.now(); progress && progress({ stage: 'model', pct: Math.round(got / total * 100) }); }
    }
    await new Promise(r => out.end(r));
    await fsp.rename(tmp, modelPath());
    return modelPath();
  })().finally(() => { modelDl = null; });
}
// transcribe one video: 16 kHz mono WAV via FFmpeg, then whisper-cli with word timings; returns the JSON path
async function transcribe(video, progress) {
  const cli = path.join(whisperDir(), 'whisper-cli.exe');
  try { await fsp.access(cli); } catch { throw new Error('Transcription component missing from this install'); }
  const model = await ensureModel(progress);
  const dir = path.dirname(video), base = path.basename(video, path.extname(video));
  const wav = path.join(app.getPath('temp'), `gcs-${Date.now()}.wav`);
  const a = await run(['-hide_banner', '-y', '-i', video, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav]);
  if (a.code !== 0) throw new Error('Could not read the audio: ' + a.err.split('\n').slice(-2).join(' '));
  const outBase = path.join(dir, base + '.transcript');
  progress && progress({ stage: 'transcribe', pct: 0 });
  const threads = String(Math.max(4, Math.min(12, require('os').cpus().length - 2)));
  const r = await new Promise(res => {
    const p = spawn(cli, ['-m', model, '-f', wav, '-l', 'en', '-t', threads, '-ojf', '-of', outBase, '-pp'], { windowsHide: true });
    let err = '';
    const onData = d => { const t = String(d); err = (err + t).slice(-3000); const m = t.match(/progress\s*=\s*(\d+)%/); if (m) progress && progress({ stage: 'transcribe', pct: +m[1] }); };
    p.stderr.on('data', onData); p.stdout.on('data', onData);
    p.on('close', code => res({ code, err })); p.on('error', e => res({ code: -1, err: e.message }));
  });
  fsp.unlink(wav).catch(() => {});
  if (r.code !== 0) throw new Error('Transcription failed: ' + r.err.split('\n').filter(Boolean).slice(-2).join(' '));
  return outBase + '.json';
}
ipcMain.handle('transcribe', async (e, video) => {
  try { return { ok: true, path: await transcribe(video, p => e.sender.send('transcribeProgress', { video, ...p })) }; }
  catch (err) { return { ok: false, error: err.message }; }
});
ipcMain.handle('readText', async (_, p) => fsp.readFile(p, 'utf8'));
// Send to edit: one folder per project with project.json; the Edit app watches this folder
ipcMain.handle('writeProject', async (_, name, json) => {
  const safe = String(name).replace(/[\\/:*?"<>|]+/g, '').trim() || 'Project';
  const dir = path.join(await folder(), 'Ready to edit', safe);
  await fsp.mkdir(dir, { recursive: true });
  const p = path.join(dir, 'project.json');
  await fsp.writeFile(p, json, 'utf8');
  return p;
});

// ---------- phone editor: send previews, watch the cloud folder for edits, render them in 4K ----------
const phone = require('./phone.js')({ ffmpeg: ffmpegPath, dataDir: () => app.getPath('userData'), encoders: b => ENCODERS.h264(b) });
const phoneState = { task: null, recording: false, items: [] };
async function cloudDir() {
  if (settings.cloud) { try { await fsp.access(path.dirname(settings.cloud)); return settings.cloud; } catch {} }
  const found = await phone.findCloud(); if (found) { settings.cloud = found; saveSettings(); } return found;
}
const phoneSay = () => win && win.webContents.send('phone', { task: phoneState.task, items: phoneState.items.slice(-8) });
ipcMain.handle('setLook', (_, v) => { if (!['system', 'dark', 'light'].includes(v) || v === settings.look) return; settings.look = v; nativeTheme.themeSource = v; saveSettings(); });
ipcMain.handle('phoneInfo', async () => ({ cloud: await cloudDir(), task: phoneState.task, items: phoneState.items.slice(-8) }));
ipcMain.handle('phoneRecording', (_, on) => { phoneState.recording = !!on; });
ipcMain.handle('phoneCancel', () => phone.cancel());
ipcMain.handle('phoneShow', (_, i) => { const x = phoneState.items.find(q => q.key === i); if (x && x.out) shell.showItemInFolder(x.out); });
ipcMain.handle('choosePhoneFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your Google Drive folder (or any folder that syncs to your phone)', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  settings.cloud = path.basename(r.filePaths[0]) === 'Gadget Studio' ? r.filePaths[0] : path.join(r.filePaths[0], 'Gadget Studio'); saveSettings(); return settings.cloud;
});
ipcMain.handle('phoneSend', async (_, src) => {
  if (phoneState.task) return { ok: false, error: 'Something is already running. Wait for it to finish.' };
  const cloud = await cloudDir(); if (!cloud) return { ok: false, error: 'nofolder' };
  phoneState.task = { kind: 'send', name: src.name, stage: 'Starting', pct: 0 }; phoneSay();
  try { const r = await phone.send(src, cloud, p => { phoneState.task = { kind: 'send', name: src.name, ...p }; phoneSay(); }); return { ok: true, ...r }; }
  catch (e) { return { ok: false, error: e.message }; }
  finally { phoneState.task = null; phoneSay(); }
});
async function watchPhone() {
  try {
    if (!phoneState.task && !phoneState.recording) {
      const cloud = await cloudDir(), done = settings.phoneDone || (settings.phoneDone = {});
      const next = cloud && (await phone.findEdits(cloud)).filter(e => !done[e.key]).pop();
      if (next) {
        const item = { key: next.key, name: next.name, state: 'working', at: Date.now() }; phoneState.items.push(item);
        phoneState.task = { kind: 'render', name: next.name, stage: 'Starting', pct: 0 }; phoneSay();
        try { const r = await phone.render(next.edit, path.join(await folder(), 'Finished'), p => { phoneState.task = { kind: 'render', name: next.name, ...p }; phoneSay(); }, { checkDir: path.join(cloud, 'Finished') }); item.state = 'done'; item.out = r.path; }
        catch (e) { item.state = 'failed'; item.error = e.message; }
        done[next.key] = item.state; const keys = Object.keys(done); if (keys.length > 300) keys.slice(0, 100).forEach(k => delete done[k]); saveSettings();
        phoneState.task = null; phoneSay();
        try { const { Notification } = require('electron'); new Notification({ title: item.state === 'done' ? 'Your 4K video is ready' : 'The 4K video did not finish', body: next.name + (item.error ? ': ' + item.error : '') }).show(); } catch {}
      }
    }
  } catch {}
  setTimeout(watchPhone, 15000);
}

// ---------- auto-updates from GitHub Releases ----------
let updater = null;
function setupUpdates() {
  if (!app.isPackaged) return;
  try { updater = require('electron-updater').autoUpdater; } catch { updater = null; return; }
  updater.autoDownload = true; updater.autoInstallOnAppQuit = true;
  const send = (state, extra = {}) => win && win.webContents.send('update', { state, ...extra });
  updater.on('checking-for-update', () => send('checking'));
  updater.on('update-available', i => send('downloading', { version: i.version, percent: 0 }));
  updater.on('update-not-available', () => send('current'));
  updater.on('download-progress', p => send('downloading', { percent: Math.round(p.percent) }));
  updater.on('update-downloaded', i => send('ready', { version: i.version }));
  updater.on('error', e => send('error', { message: String((e && e.message) || e).split('\n')[0] }));
  setTimeout(() => updater.checkForUpdates().catch(() => {}), 8000);
  setInterval(() => updater.checkForUpdates().catch(() => {}), 6 * 3600 * 1000);
}
ipcMain.handle('appVersion', () => app.getVersion());
ipcMain.handle('checkUpdates', async () => {
  if (!updater) return { state: app.isPackaged ? 'unavailable' : 'dev' };
  try { await updater.checkForUpdates(); return { state: 'checking' }; } catch (e) { return { state: 'error', message: e.message }; }
});
ipcMain.handle('installUpdate', () => { if (updater) updater.quitAndInstall(false, true); });

app.whenReady().then(() => {
  setupPermissions();
  createWindow();
  setupTray();
  setupHotkeys();
  setupUpdates();
  setTimeout(watchPhone, 6000);
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());

// AI voice cleanup (RNNoise). The model ships inside @sapphi-red/web-noise-suppressor; we hand its worklet + wasm to the page.
let rnnCache = null;
ipcMain.handle('rnnoise', async () => {
  if (rnnCache) return rnnCache;
  try {
    const root = [path.join(__dirname, 'node_modules', '@sapphi-red', 'web-noise-suppressor'),
      path.join(process.resourcesPath || '', 'app.asar', 'node_modules', '@sapphi-red', 'web-noise-suppressor')].find(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } });
    if (!root) throw new Error('RNNoise package missing');
    const files = [];
    const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else files.push(p); } };
    walk(root);
    const low = p => p.replace(/\\/g, '/').toLowerCase();
    const js = files.filter(p => /rnnoise/.test(low(p)) && /\.m?js$/.test(low(p)));
    const worklet = js.map(p => [p, fs.readFileSync(p, 'utf8')]).find(([, t]) => /registerProcessor\s*\(/.test(t) && !/^\s*import\s/m.test(t));
    const wasm = files.find(p => /^rnnoise\.wasm$/.test(path.basename(low(p))));
    const simd = files.find(p => /^rnnoise[_-]simd\.wasm$/.test(path.basename(low(p))));
    if (!worklet || !wasm) throw new Error('RNNoise files not found');
    const ab = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    rnnCache = { worklet: worklet[1], wasm: ab(await fsp.readFile(wasm)), simd: simd ? ab(await fsp.readFile(simd)) : null };
    return rnnCache;
  } catch (e) { return { error: e.message }; }
});
