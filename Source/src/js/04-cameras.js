// Cameras: devices, format presets (type, shape, resolution, frame rate), render loop, hot-plug, device memory.

// ---------- format presets ----------
const SHAPES = { '16:9': { l: 'Landscape', a: 16 / 9 }, '9:16': { l: 'Vertical', a: 9 / 16 }, '1:1': { l: 'Square', a: 1 }, '4:5': { l: 'Portrait', a: 4 / 5 } };
const RESES = { '720': '720p', '1080': '1080p', '1440': '1440p', '2160': '4K' };
const FPSES = [24, 30, 60];
const TYPES = {
  webcam:  { l: 'Webcam', sub: 'USB or built-in', fmt: { res: '1080', fps: 30 } },
  phone:   { l: 'Phone', sub: 'Camo', fmt: { res: '1080', fps: 30 } },
  capture: { l: 'Camera', sub: 'Capture card', fmt: { res: '1080', fps: 30 } },
};
const FMT_DEFAULT = { type: 'webcam', shape: '16:9', res: '1080', fps: 30, cx: 0, cy: 0 };
const guessType = label => /camo/i.test(label || '') ? 'phone' : /cam link|capture|hdmi|usb video|uvc|elgato|magewell|avermedia|ugreen/i.test(label || '') ? 'capture' : 'webcam';

// output size: resolution is the short side, the shape decides the long side
function outSize(f) {
  const s = +f.res, a = SHAPES[f.shape].a, ev = n => Math.round(n / 2) * 2;
  return a >= 1 ? { w: ev(s * a), h: s } : { w: s, h: ev(s / a) };
}
// the biggest piece of a source frame with the output's shape
function cropOf(sw, sh, a) { return sw / sh > a ? { w: sh * a, h: sh } : { w: sw, h: sw / a }; }
// can this camera fill this resolution in this shape without upscaling?
function resOk(cam, res, shape = cam.fmt.shape) {
  const c = cam.caps; if (!c || !c.w) return true;
  const o = outSize({ res, shape }), k = cropOf(c.w, c.h, SHAPES[shape].a);
  return k.h >= o.h * 0.98;
}
const fpsOk = (cam, fps) => !cam.caps || !cam.caps.fps || cam.caps.fps >= fps - 0.5 || (fps === FPSES[0] && cam.caps.fps < FPSES[0]);   // a slow camera still gets its best option
// what to ask the camera for so the crop has enough pixels
function sourceWant(f) {
  const o = outSize(f), a = SHAPES[f.shape].a, src = 16 / 9;
  const h = a < src ? o.h : o.w / src;
  return { w: Math.round(Math.min(3840, h * src)), h: Math.round(Math.min(2160, h)) };
}
const fmtLabel = f => { const o = outSize(f); return `${o.w}×${o.h} · ${f.fps} fps`; };

// ---------- state ----------
let videoDevices = [], audioDevices = [];
const cams = [];
let selected = null;                         // { type: 'cam' | 'mic', obj }

async function refreshDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  videoDevices = all.filter(d => d.kind === 'videoinput');
  audioDevices = all.filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications' && d.deviceId !== 'default');
  bus.emit('devices');
  reconnectLost();
}

// device memory: a camera or mic plugged back in gets the settings it had last time
const memory = () => store.get('deviceMemory', {});
function remember(kind, label, data) { if (!label) return; const m = memory(); m[kind + ':' + label] = data; store.set('deviceMemory', m); }
const recall = (kind, label) => memory()[kind + ':' + label] || null;

function newCam(cfg = {}) {
  const cam = {
    id: uid(), name: cfg.name || `Camera ${cams.length + 1}`, deviceId: cfg.deviceId || '', label: cfg.label || '',
    fmt: { ...FMT_DEFAULT, type: guessType(cfg.label), ...(cfg.fmt || {}) },
    adj: { ...ADJ_DEFAULT, ...(cfg.adj || {}) }, lut: { name: '', amt: 1, ...(cfg.lut || {}) }, syncMs: cfg.syncMs ?? null,
    stream: null, alive: false, status: 'idle', caps: null, actual: null,
    health: { fps: 0, frames: 0, t: performance.now(), low: false },
    video: document.createElement('video'), canvas: document.createElement('canvas'), r: null, recR: null,
  };
  cam.video.muted = true; cam.video.playsInline = true; cam.video.autoplay = true;
  let pool = $('#vidpool');
  if (!pool) { pool = h('<div id="vidpool" style="position:fixed;left:0;bottom:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none"></div>'); document.body.appendChild(pool); }
  pool.appendChild(cam.video);
  cam.thumb = document.createElement('canvas'); cam.thumb.width = 160; cam.thumb.height = 90;
  try { cam.r = makeRenderer(cam.canvas); } catch (e) { log('WebGL error: ' + e.message); }
  cams.push(cam);
  syncLut(cam);
  return cam;
}
function syncLut(cam) {
  const l = cam.lut.name && luts.get(cam.lut.name) || null;
  for (const r of [cam.r, cam.recR]) if (r) r.setLut(l);
}
const saveCam = cam => remember('cam', cam.label, { name: cam.name, fmt: cam.fmt, adj: cam.adj, lut: cam.lut, syncMs: cam.syncMs });

function stopCam(cam) {
  cam.loop = null;
  if (cam.stream) cam.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
  cam.stream = null; cam.video.srcObject = null; cam.alive = false;
}

async function openCam(cam) {
  stopCam(cam);
  if (!cam.deviceId) { cam.status = 'idle'; bus.emit('cam', cam); return; }
  const want = sourceWant(cam.fmt);
  cam.status = 'opening'; bus.emit('cam', cam);
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: {
      deviceId: { exact: cam.deviceId }, width: { ideal: want.w }, height: { ideal: want.h }, frameRate: { ideal: cam.fmt.fps } } });
  } catch (e) {
    cam.status = e.name === 'NotReadableError' ? 'busy' : 'error'; cam.error = e.message;
    bus.emit('cam', cam); return;
  }
  const track = cam.stream.getVideoTracks()[0];
  cam.label = track.label || cam.label;
  track.onended = () => { cam.alive = false; cam.status = 'lost'; bus.emit('camLost', cam); bus.emit('cam', cam); toast(`${cam.name} unplugged. Waiting for it to come back…`, 'err'); };
  cam.video.srcObject = cam.stream;
  cam.video.play().catch(() => {});
  if (cam.video.readyState < 2) await Promise.race([new Promise(r => cam.video.addEventListener('loadeddata', r, { once: true })), sleep(4000)]);
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  if (caps.width && caps.height) cam.caps = { w: caps.width.max, h: caps.height.max, fps: caps.frameRate ? caps.frameRate.max : 0 };
  const s = track.getSettings();
  cam.actual = { w: s.width, h: s.height, fps: Math.round(s.frameRate || cam.fmt.fps) };
  cam.alive = true; cam.status = 'live';
  startLoop(cam);
  bus.emit('cam', cam); bus.emit('camBack', cam);
}

// change format; reopen the camera only when the camera itself has to change mode
async function setFmt(cam, patch) {
  const before = sourceWant(cam.fmt), fps0 = cam.fmt.fps;
  Object.assign(cam.fmt, patch);
  if (patch.type) Object.assign(cam.fmt, TYPES[patch.type].fmt);
  // keep the choice inside what the camera can do
  if (!resOk(cam, cam.fmt.res)) cam.fmt.res = Object.keys(RESES).filter(r => resOk(cam, r)).pop() || '720';
  if (!fpsOk(cam, cam.fmt.fps)) cam.fmt.fps = FPSES.filter(f => fpsOk(cam, f)).pop() || 30;
  const after = sourceWant(cam.fmt);
  saveCam(cam);
  if (before.h !== after.h || fps0 !== cam.fmt.fps) await openCam(cam); else bus.emit('cam', cam);
}

const renderOpts = (cam, extra) => ({ lutAmt: cam.lut.name ? cam.lut.amt : 0, aspect: SHAPES[cam.fmt.shape].a, cx: cam.fmt.cx, cy: cam.fmt.cy, ...extra });
// the raw camera feed can go straight to the file only when nothing changes it
function needsProcessing(cam) {
  const o = outSize(cam.fmt), a = cam.actual;
  return adjActive(cam.adj) || !!cam.lut.name || !a || a.w !== o.w || a.h !== o.h;
}

function startLoop(cam) {
  const token = cam.loop = {};
  let n = 0;
  const step = () => {
    if (cam.loop !== token || !cam.stream) return;
    const v = cam.video;
    if (v.readyState >= 2) {
      n++;
      const big = cam.view && cam.view.isConnected && !document.hidden;
      if (cam.r && big) cam.r.draw(v, cam.adj, renderOpts(cam, { maxW: previewMax(cam) }));
      if (cam.recR) cam.recR.draw(v, cam.adj, renderOpts(cam, { out: outSize(cam.fmt) }));
      if (n % 6 === 0 && !document.hidden) drawThumb(cam);
      cam.health.frames++;
    }
    const now = performance.now(), hl = cam.health;
    if (now - hl.t >= 1000) {
      hl.fps = Math.round(hl.frames * 1000 / (now - hl.t)); hl.frames = 0; hl.t = now;
      hl.low = !document.hidden && hl.fps < (cam.actual ? cam.actual.fps : cam.fmt.fps) * 0.85;
      bus.emit('health', cam);
    }
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(step); else requestAnimationFrame(step);
  };
  step();
}
// preview pixels: just enough to fill the stage sharply, whatever the shape
function previewMax(cam) {
  const st = cam.view.parentElement, dpr = devicePixelRatio || 1, a = SHAPES[cam.fmt.shape].a;
  const W = (st ? st.clientWidth : 960) * dpr, H = (st ? st.clientHeight : 540) * dpr;
  return Math.max(320, Math.round(Math.min(W, H * a)));
}
function drawThumb(cam) {
  const g = cam.thumb.getContext('2d', { willReadFrequently: true }), v = cam.video; if (!v.videoWidth) return;
  const a = SHAPES[cam.fmt.shape].a, k = cropOf(v.videoWidth, v.videoHeight, a);
  const sx = (v.videoWidth - k.w) / 2, sy = (v.videoHeight - k.h) / 2, tw = 160, th = 90;
  const d = cropOf(tw, th, a);
  g.fillStyle = '#000'; g.fillRect(0, 0, tw, th);
  g.drawImage(v, sx, sy, k.w, k.h, (tw - d.w) / 2, (th - d.h) / 2, d.w, d.h);
}

// hot-plug
let reconnecting = false;
async function reconnectLost() {
  if (reconnecting) return; reconnecting = true;
  try {
    for (const cam of cams.filter(c => c.status === 'lost')) {
      const dev = videoDevices.find(d => d.deviceId === cam.deviceId) || videoDevices.find(d => cam.label && d.label === cam.label);
      if (dev) { cam.deviceId = dev.deviceId; await openCam(cam); if (cam.alive) toast(`${cam.name} is back`); }
    }
  } finally { reconnecting = false; }
}
setInterval(() => { if (cams.some(c => c.status === 'lost')) refreshDevices(); }, 2000);
navigator.mediaDevices && navigator.mediaDevices.addEventListener && navigator.mediaDevices.addEventListener('devicechange', () => refreshDevices());

async function addCamDevice(d) {
  const mem = recall('cam', d.label) || {};
  const cam = newCam({ ...mem, deviceId: d.deviceId, label: d.label, name: mem.name || prettyCamName(d.label, cams.length + 1) });
  await openCam(cam);
  if (cam.alive && !mem.fmt) await setFmt(cam, {});        // first time: settle on what this camera can really do
  saveCam(cam); bus.emit('cams'); saveSession();
  return cam;
}
function removeCam(cam) {
  stopCam(cam);
  for (const r of [cam.r, cam.recR]) r && r.destroy();
  cam.video.remove();
  cams.splice(cams.indexOf(cam), 1);
  if (selected && selected.obj === cam) selected = null;
  bus.emit('cams'); saveSession();
}
async function addMicDevice(d) {
  const mem = recall('mic', d.label);
  const ch = await audio.addChannel({ kind: 'device', deviceId: d.deviceId, label: d.label, name: (mem && mem.name) || shortName(d.label) || 'Mic', s: mem ? mem.s : withPreset(guessPreset(d.label)) });
  saveSession();
  return ch;
}
const saveMic = ch => remember('mic', ch.label, { name: ch.name, s: ch.s });

function prettyCamName(label, n) {
  const l = shortName(label);
  if (/camo/i.test(l)) return 'Camo';
  if (/cam link|capture|hdmi|usb video|uvc|elgato/i.test(l)) return `Camera ${n}`;
  return l ? l.replace(/\s*(webcam|camera)\s*/i, ' ').trim().slice(0, 20) || `Camera ${n}` : `Camera ${n}`;
}

// session: which devices were in use last time
function saveSession() {
  store.set('session', { cams: cams.map(c => ({ deviceId: c.deviceId, label: c.label })), mics: audio.channels.map(c => ({ deviceId: c.deviceId, label: c.label })) });
}
async function restoreSession() {
  await refreshDevices();
  const ses = store.get('session', null);
  const find = (list, x) => list.find(d => d.deviceId === x.deviceId) || list.find(d => x.label && d.label === x.label);
  if (ses) {
    for (const c of ses.cams) { const d = find(videoDevices, c); if (d) await addCamDevice(d); }
    for (const m of ses.mics) { const d = find(audioDevices, m); if (d) await addMicDevice(d); }
    if (cams.length || audio.channels.length) return;
  }
  // first run: every real camera (up to 4) and the best mic
  const real = videoDevices.filter(d => !/virtual|obs|snap camera|xsplit/i.test(d.label));
  for (const d of real.slice(0, 4)) await addCamDevice(d);
  const pro = audioDevices.filter(d => /lark|hollyland|wireless|rode|shure|dji|scarlett|focusrite|interface/i.test(d.label));
  for (const d of (pro.length ? pro.slice(0, 2) : audioDevices.slice(0, 1))) await addMicDevice(d);
}
