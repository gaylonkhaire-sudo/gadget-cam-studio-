// After recording: transcription queue, clap sync check, multicam switcher, Send to edit.

// ---------- transcription (Windows app): every kept take, in the background ----------
const tq = { busy: false, queue: [], pct: {} };
function queueTranscript(t) {
  if (!NATIVE || !NATIVE.transcribe) return;
  const v = videoFiles(t)[0]; if (!v || !v.path || t.transcript || tq.queue.includes(t)) return;
  tq.queue.push(t); runTranscripts();
}
async function runTranscripts() {
  if (tq.busy) return; tq.busy = true;
  while (tq.queue.length) {
    const t = tq.queue[0];
    if (recState.active) { await sleep(3000); continue; }          // never compete with a recording
    const r = await NATIVE.transcribe(videoFiles(t)[0].path);
    tq.queue.shift(); delete tq.pct[t.id];
    if (r.ok) { takes.set(t, { transcript: r.path }); if (t.sent) sendToEdit(t.project, true); } else { takes.set(t, { transcriptError: r.error }); log('Transcript: ' + r.error); }
  }
  tq.busy = false; renderTakes();
}
if (NATIVE && NATIVE.onTranscribeProgress) NATIVE.onTranscribeProgress(p => {
  const t = takes.all.find(x => videoFiles(x)[0] && videoFiles(x)[0].path === p.video); if (!t) return;
  tq.pct[t.id] = p.stage === 'model' ? `Getting the transcription model ${p.pct}% (one time)` : `Transcribing ${p.pct}%`;
  const el = $(`[data-tr="${t.id}"]`); if (el) el.textContent = tq.pct[t.id];
});
bus.on('takes', () => takes.all.filter(t => t.status === 'kept' && !t.transcript && !t.transcriptError).forEach(queueTranscript));
const transcriptLabel = t => tq.pct[t.id] || (t.transcript ? 'Transcript ready' : t.transcriptError ? 'Transcript failed' : NATIVE ? 'Waiting to transcribe' : '');
async function loadTranscript(t) {
  if (!t.transcript || !NATIVE) return null;
  try {
    const j = JSON.parse(await NATIVE.readText(t.transcript));
    return (j.transcription || []).map(s => ({ t0: s.offsets.from / 1000, t1: s.offsets.to / 1000, text: s.text.trim(),
      words: (s.tokens || []).filter(k => !/^\[/.test(k.text) && k.text.trim()).map(k => ({ w: k.text.trim(), t0: k.offsets.from / 1000, t1: k.offsets.to / 1000 })) }));
  } catch (e) { log('Could not read transcript: ' + e.message); return null; }
}

// ---------- clap sync: how far each camera's picture trails the mic ----------
async function syncCheck() {
  const live = cams.filter(c => c.alive);
  if (!live.length || !audio.channels.some(c => c.n)) return toast('Add a camera and a mic first', 'err');
  const dlg = h(`<div class="review in"><div class="rv-card" style="width:min(520px,92vw);text-align:center"><div class="rv-head" style="justify-content:center"><b>Sync check</b></div>
    <p style="font-size:17px;margin:6px 0" id="syncMsg">Get every camera to see your hands, then clap once, loud and sharp.</p><div class="spin" style="margin:6px auto"></div></div></div>`);
  document.body.appendChild(dlg);
  const g = document.createElement('canvas'); g.width = 64; g.height = 36; const ctx = g.getContext('2d', { willReadFrequently: true });
  const prev = new Map(), motion = new Map(live.map(c => [c, []])), peaks = [];
  const t0 = performance.now();
  await new Promise(done => {
    const tick = () => {
      const now = performance.now();
      let pk = -100; for (const ch of audio.channels) if (ch.n) pk = Math.max(pk, audio.peakOf(ch.n.an));
      peaks.push([now, pk]);
      for (const c of live) {
        ctx.drawImage(c.video, 0, 0, 64, 36); const d = ctx.getImageData(0, 0, 64, 36).data, p = prev.get(c);
        if (p) { let s = 0; for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i + 1] - p[i + 1]); motion.get(c).push([now, s]); }
        prev.set(c, d);
      }
      if (now - t0 < 7000) requestAnimationFrame(tick); else done();
    };
    tick();
  });
  dlg.remove();
  const [clapAt, clapDb] = peaks.reduce((a, b) => b[1] > a[1] ? b : a, [0, -100]);
  if (clapDb < -20) return toast('Didn’t hear a clap. Try again a little louder.', 'err');
  const out = [];
  for (const c of live) {
    const m = motion.get(c).filter(([t]) => t > clapAt - 150 && t < clapAt + 600);
    if (!m.length) { out.push(`${c.name}: no motion seen`); continue; }
    const base = m.slice(0, 3).reduce((a, b) => a + b[1], 0) / Math.min(3, m.length);
    const hit = m.reduce((a, b) => b[1] > a[1] ? b : a);
    if (hit[1] < base * 1.6) { out.push(`${c.name}: couldn’t see the clap`); continue; }
    c.syncMs = Math.round(clamp(hit[0] - clapAt, 0, 500)); saveCam(c);
    out.push(`${c.name}: ${c.syncMs ? c.syncMs + ' ms behind, fixed' : 'in sync'}`);
  }
  toast(out.join(' · '));
}

// ---------- multicam switcher ----------
const CAM_COLORS = ['#F07A3A', '#E7B53C', '#8FC46A', '#FF6B57', '#D9925B', '#C9A27E'];
const sw8 = { takes: [], i: 0, playing: false, rate: 1, undo: [], els: [] };
const cutsOf = t => t.cuts || [{ t: 0, cam: 0 }];
const camAt = (t, time) => { let c = 0; for (const k of cutsOf(t)) if (k.t <= time + 1e-3) c = k.cam; return c; };
const colorFor = name => { const names = [...new Set(takes.forProject(project.name).flatMap(t => videoFiles(t).map(f => f.name)))]; return CAM_COLORS[Math.max(0, names.indexOf(name)) % CAM_COLORS.length]; };

function openSwitcher() {
  sw8.takes = takes.forProject(project.name).filter(t => t.status === 'kept');
  if (!sw8.takes.length) return toast('Keep at least one take first', 'err');
  sw8.i = 0; sw8.undo = []; showView('switch'); loadSwitchTake(0, 0);
}
function renderSwitch() {
  const el = $('#v-switch'); el.innerHTML = '';
  if (!sw8.takes.length) { el.appendChild(h(`<div class="emptyst">${icon('layers')}<b>Nothing to switch yet</b><span>Record and keep a few takes, then come here to pick your camera angles.</span></div>`)); return; }
  const t = sw8.takes[sw8.i], vids = videoFiles(t);
  el.appendChild(h(`<div class="sw-top"><div class="sw-prog"><canvas id="swProg"></canvas><span class="sw-live">LIVE ANGLE · <b id="swCamName"></b></span></div>
    <div class="sw-tiles">${vids.map((f, k) => `<button class="sw-tile" data-k="${k}" style="--c:${colorFor(f.name)}"><video muted playsinline></video><span><kbd>${k + 1}</kbd>${esc(f.name)}</span></button>`).join('')}</div></div>`));
  const ctr = h(`<div class="sw-ctrl"><button class="btn" id="swPlay">${icon('play')}<span>Play</span></button>
    <div class="seg" id="swRate">${[1, 1.5, 2].map(r => `<button data-r="${r}" class="${r === sw8.rate ? 'on' : ''}">${r}×</button>`).join('')}</div>
    <button class="btn ghost" id="swUndo">${icon('reset')}Undo</button><button class="btn ghost" id="swAuto">${icon('wand')}Auto switch</button>
    <span class="muted" id="swTime"></span><div class="spacer"></div><button class="btn primary big" id="swSend">${icon('export')}Send to edit</button></div>`);
  el.appendChild(ctr);
  const tl = h('<div class="sw-tl"></div>');
  const total = sw8.takes.reduce((a, x) => a + x.dur, 0);
  sw8.takes.forEach((x, k) => {
    const blk = h(`<div class="sw-take ${k === sw8.i ? 'on' : ''}" style="flex:${x.dur / total}" data-k="${k}"><small>Take ${x.n}</small><div class="sw-bar"></div></div>`);
    const bar = $('.sw-bar', blk), cs = cutsOf(x), vf = videoFiles(x);
    cs.forEach((c, j) => { const end = j + 1 < cs.length ? cs[j + 1].t : x.dur; const f = vf[c.cam] || vf[0]; bar.appendChild(h(`<i style="left:${c.t / x.dur * 100}%;width:${(end - c.t) / x.dur * 100}%;background:${colorFor(f.name)}"></i>`)); });
    if (k === sw8.i) bar.appendChild(h('<b class="sw-head" id="swHead"></b>'));
    bar.onclick = e => { const r = bar.getBoundingClientRect(), time = (e.clientX - r.left) / r.width * x.dur; if (k !== sw8.i) loadSwitchTake(k, time); else seekSwitch(time); };
    tl.appendChild(blk);
  });
  el.appendChild(tl);
  el.appendChild(h(`<p class="muted sw-help">Press <kbd>1</kbd>${vids.length > 1 ? `–<kbd>${vids.length}</kbd>` : ""} to switch angles as it plays · <kbd>Space</kbd> play/pause · <kbd>←</kbd><kbd>→</kbd> 5 seconds</p>`));
  $('#swPlay').onclick = togglePlay; $('#swUndo').onclick = undoSwitch; $('#swAuto').onclick = autoSwitch; $('#swSend').onclick = sendToEdit;
  $$('#swRate button').forEach(b => b.onclick = () => { sw8.rate = +b.dataset.r; sw8.els.forEach(v => v.playbackRate = sw8.rate); $$('#swRate button').forEach(x => x.classList.toggle('on', x === b)); });
  $$('.sw-tile').forEach(b => b.onclick = () => switchTo(+b.dataset.k));
}
function loadSwitchTake(i, time) {
  const wasPlaying = sw8.playing; pauseAll();
  sw8.i = i; renderSwitch();
  const t = sw8.takes[i], vids = videoFiles(t);
  sw8.els = $$('.sw-tile video');
  sw8.els.forEach((v, k) => { v.src = srcOf(vids[k]); v.playbackRate = sw8.rate; v.preload = 'auto'; });
  sw8.master = sw8.els[0]; sw8.master.muted = false; sw8.master.volume = 1;    // every camera carries the same sound; one plays it
  sw8.master.onended = () => { if (sw8.i + 1 < sw8.takes.length) loadSwitchTake(sw8.i + 1, 0); else { sw8.playing = false; updatePlayBtn(); } };
  sw8.master.addEventListener('loadedmetadata', () => { seekSwitch(time || 0); if (wasPlaying) playAll(); }, { once: true });
  switchLoop();
}
function seekSwitch(time) { sw8.els.forEach(v => { try { v.currentTime = time; } catch {} }); paintProgram(); }
function playAll() { sw8.playing = true; sw8.els.forEach(v => v.play().catch(() => {})); updatePlayBtn(); }
function pauseAll() { sw8.playing = false; sw8.els.forEach(v => v.pause()); updatePlayBtn(); }
function togglePlay() { sw8.playing ? pauseAll() : playAll(); }
function updatePlayBtn() { const b = $('#swPlay'); if (b) { b.innerHTML = (sw8.playing ? icon('pause') : icon('play')) + `<span>${sw8.playing ? 'Pause' : 'Play'}</span>`; } }
let swLoopOn = false;
function switchLoop() {
  if (swLoopOn) return; swLoopOn = true;
  const step = () => {
    if (view !== 'switch' || !sw8.master) { swLoopOn = false; return; }
    const m = sw8.master, tm = m.currentTime;
    sw8.els.forEach(v => { if (v !== m && Math.abs(v.currentTime - tm) > 0.12 && v.readyState >= 2) v.currentTime = tm; });
    paintProgram();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// the program view shows whichever camera is live at this moment
function paintProgram() {
  const t = sw8.takes[sw8.i]; if (!t || !sw8.master) return;
  const tm = sw8.master.currentTime, k = camAt(t, tm), src = sw8.els[k] || sw8.master;
  const prog = $('#swProg'); if (!prog) return;
  if (src.videoWidth) {
    const W = Math.round(prog.clientWidth * (devicePixelRatio || 1)), H = Math.round(prog.clientHeight * (devicePixelRatio || 1));
    if (prog.width !== W || prog.height !== H) { prog.width = W; prog.height = H; }
    const g = prog.getContext('2d'), s = Math.min(W / src.videoWidth, H / src.videoHeight), w = src.videoWidth * s, hh = src.videoHeight * s;
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.drawImage(src, (W - w) / 2, (H - hh) / 2, w, hh);
  }
  $$('.sw-tile').forEach((b, j) => b.classList.toggle('on', j === k));
  const name = $('#swCamName'); if (name) name.textContent = (videoFiles(t)[k] || {}).name || '';
  const head = $('#swHead'); if (head) head.style.left = (tm / t.dur * 100) + '%';
  const tt = $('#swTime'); if (tt) tt.textContent = `Take ${t.n} · ${fmtTime(tm * 1000)} / ${fmtTime(t.dur * 1000)}`;
}
function setCuts(t, cuts) { sw8.undo.push({ t, cuts: cutsOf(t).map(c => ({ ...c })) }); if (sw8.undo.length > 200) sw8.undo.shift(); takes.set(t, { cuts }); }
// live switch: from now until the next switch, use camera k
function switchTo(k) {
  const t = sw8.takes[sw8.i]; if (!t || !videoFiles(t)[k]) return;
  const tm = sw8.master ? sw8.master.currentTime : 0;
  const cs = cutsOf(t).map(c => ({ ...c }));
  const next = cs.find(c => c.t > tm + 0.05);
  let out = cs.filter(c => Math.abs(c.t - tm) > 0.05);
  out.push({ t: Math.max(0, +tm.toFixed(3)), cam: k });
  if (sw8.playing && next) out = out.filter(c => !(c.t > tm && c.t < next.t));
  out.sort((a, b) => a.t - b.t);
  out = out.filter((c, i) => i === 0 || c.cam !== out[i - 1].cam);                 // drop switches to the same camera
  if (out[0].t > 0) out.unshift({ t: 0, cam: out[0].cam });
  setCuts(t, out); renderSwitchBars();
}
function undoSwitch() { const u = sw8.undo.pop(); if (!u) return toast('Nothing to undo'); takes.set(u.t, { cuts: u.cuts }); renderSwitchBars(); }
function renderSwitchBars() {
  const tl = $('.sw-tl'); if (!tl) return;
  sw8.takes.forEach((x, k) => {
    const bar = $(`.sw-take[data-k="${k}"] .sw-bar`); if (!bar) return;
    $$('i', bar).forEach(i => i.remove());
    const cs = cutsOf(x), vf = videoFiles(x);
    cs.forEach((c, j) => { const end = j + 1 < cs.length ? cs[j + 1].t : x.dur; const f = vf[c.cam] || vf[0]; bar.prepend(h(`<i style="left:${c.t / x.dur * 100}%;width:${(end - c.t) / x.dur * 100}%;background:${colorFor(f.name)}"></i>`)); });
  });
  paintProgram();
}
document.addEventListener('keydown', e => {
  if (view !== 'switch' || reviewing || e.target.closest('input,select,textarea')) return;
  if (/^[1-9]$/.test(e.key)) { e.preventDefault(); switchTo(+e.key - 1); }
  else if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowRight' && sw8.master) { e.preventDefault(); seekSwitch(Math.min(sw8.master.duration || 1e9, sw8.master.currentTime + 5)); }
  else if (e.key === 'ArrowLeft' && sw8.master) { e.preventDefault(); seekSwitch(Math.max(0, sw8.master.currentTime - 5)); }
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undoSwitch(); }
}, true);

// ---------- learning from how you switch ----------
function learnFrom(list) {
  const hist = store.get('switchHistory', []);
  for (const t of list) {
    const vf = videoFiles(t), cs = cutsOf(t);
    hist.push({ when: t.when, shots: cs.map((c, j) => ({ cam: (vf[c.cam] || vf[0]).name, len: +((j + 1 < cs.length ? cs[j + 1].t : t.dur) - c.t).toFixed(2), first: j === 0 })) });
  }
  store.set('switchHistory', hist.slice(-200));
}
function styleFromHistory() {
  const hist = store.get('switchHistory', []), hold = {}, first = {}, next = {};
  for (const tk of hist) tk.shots.forEach((s, j) => {
    (hold[s.cam] ||= []).push(s.len);
    if (s.first) first[s.cam] = (first[s.cam] || 0) + 1;
    if (j + 1 < tk.shots.length) { const n = tk.shots[j + 1].cam; (next[s.cam] ||= {})[n] = (next[s.cam][n] || 0) + 1; }
  });
  const med = a => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  return { n: hist.length, hold: Object.fromEntries(Object.entries(hold).map(([k, v]) => [k, clamp(med(v), 2, 30)])), first, next };
}
// pre-fill angles in your style, cutting on pauses in what you say when a transcript is ready
async function autoSwitch() {
  const t = sw8.takes[sw8.i], vf = videoFiles(t);
  if (vf.length < 2) return toast('Auto switch needs at least two cameras in this take');
  const st = styleFromHistory(), names = vf.map(f => f.name);
  const segs = await loadTranscript(t);
  const pauses = segs ? segs.map(s => s.t1) : null;
  const pick = (cur) => { const opts = st.next[names[cur]] || {}; let best = -1, score = -1; names.forEach((n, k) => { if (k !== cur && (opts[n] || 0) > score) { score = opts[n] || 0; best = k; } }); return best >= 0 ? best : (cur + 1) % names.length; };
  let cam = Math.max(0, names.indexOf(Object.entries(st.first).sort((a, b) => b[1] - a[1]).map(x => x[0]).find(n => names.includes(n)) || names[0]));
  const out = [{ t: 0, cam }]; let tm = 0;
  while (tm < t.dur) {
    let want = tm + (st.hold[names[cam]] || 6);
    if (pauses) { const p = pauses.filter(x => x > tm + 2).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0]; if (p != null && Math.abs(p - want) < 4) want = p; }
    if (want >= t.dur - 1.5) break;
    cam = pick(cam); out.push({ t: +want.toFixed(3), cam }); tm = want;
  }
  setCuts(t, out); renderSwitchBars();
  toast(st.n ? `Auto switched in your style (learned from ${st.n} take${st.n === 1 ? '' : 's'}). Fix anything you don’t like.` : 'Auto switched. It learns your style as you switch more videos.');
}

// ---------- Send to edit ----------
async function sendToEdit(name, quiet) {
  const projName = typeof name === 'string' ? name : project.name;
  const list = takes.forProject(projName).filter(t => t.status === 'kept'); if (!list.length) return;
  const camInfo = Object.fromEntries(cams.map(c => [c.name, { syncMs: c.syncMs || 0, type: c.fmt.type }]));
  const pj = {
    app: 'Gadget Cam Studio', version: 2, project: projName, sentAt: new Date().toISOString(),
    takes: list.map((t, i) => ({ order: i + 1, take: t.n, recorded: t.when, duration: +t.dur.toFixed(3),
      cameras: videoFiles(t).map(f => ({ name: f.name, path: f.path, width: f.w, height: f.h, syncMs: (camInfo[f.name] || {}).syncMs || 0, type: (camInfo[f.name] || {}).type || '' })),
      mics: t.files.filter(f => f.kind === 'wav').map(f => ({ name: f.name, path: f.path })),
      cuts: cutsOf(t).map(c => ({ at: c.t, camera: (videoFiles(t)[c.cam] || videoFiles(t)[0]).name })),
      transcript: t.transcript || null })),
    switchStyle: styleFromHistory(),
  };
  if (!quiet) learnFrom(list);
  if (!NATIVE) { download(new Blob([JSON.stringify(pj, null, 2)], { type: 'application/json' }), 'project.json'); return toast('Saved project.json (the Windows app sends it to the editor folder automatically)'); }
  const missing = list.filter(t => !t.transcript).length;
  const p = await NATIVE.writeProject(projName, JSON.stringify(pj, null, 2));
  list.forEach(t => { if (!t.sent) takes.set(t, { sent: true }); });
  if (quiet) return;
  toast(`Sent “${project.name}” to edit${missing ? ` · ${missing} transcript${missing === 1 ? '' : 's'} still on the way` : ''}`);
  log('Project saved: ' + p);
}
