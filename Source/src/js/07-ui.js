// UI: navigation, headline, stage, source tiles, shape buttons, mic cards, record button, inspector, takes, settings.
let view = 'record', inspTab = store.get('inspTab', 'format');
const selCam = () => selected && selected.type === 'cam' ? selected.obj : null;
const selMic = () => selected && selected.type === 'mic' ? selected.obj : null;
function select(type, obj) { selected = obj ? { type, obj } : null; if (type === 'mic') inspTab = 'audio'; else if (inspTab === 'audio') inspTab = 'format'; renderAll(); }

// ---------- navigation ----------
$$('.navb').forEach(b => b.onclick = () => showView(b.dataset.view));
function showView(v) {
  view = v;
  $$('.navb').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  $$('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
  if (v !== 'switch' && typeof pauseAll === 'function' && sw8.els.length) pauseAll();
  if (v === 'takes') renderTakes(); if (v === 'settings') renderSettings();
  if (v === 'switch') { if (!sw8.takes.length || sw8.project !== project.name) { sw8.project = project.name; sw8.takes = takes.forProject(project.name).filter(t => t.status === 'kept'); if (sw8.takes.length) loadSwitchTake(0, 0); else renderSwitch(); } else if (!$('#swProg')) loadSwitchTake(sw8.i, 0); }
}

// ---------- small builders ----------
function slider(label, val, min, max, step, fmt, onInput) {
  const el = h(`<div class="slider"><div class="l">${esc(label)}<span></span></div><input type="range" min="${min}" max="${max}" step="${step}" value="${val}"></div>`);
  const inp = $('input', el), out = $('span', el);
  const paint = () => { out.textContent = fmt(+inp.value); inp.style.setProperty('--p', ((inp.value - min) / (max - min) * 100) + '%'); };
  inp.oninput = () => { paint(); onInput(+inp.value); }; paint();
  return el;
}
function sw(label, on, onChange) {
  const el = h(`<label class="sw"><span>${esc(label)}</span><input type="checkbox" ${on ? 'checked' : ''}></label>`);
  $('input', el).onchange = e => onChange(e.target.checked);
  return el;
}
function chips(options, current, onPick, disabled = () => false) {
  const el = h('<div class="chips"></div>');
  options.forEach(([v, l]) => { const b = h(`<button class="chip ${String(v) === String(current) ? 'on' : ''}">${esc(l)}</button>`); b.disabled = disabled(v); b.onclick = () => onPick(v); el.appendChild(b); });
  return el;
}
function sec(title, ...kids) { const s = h(`<div class="sec">${title ? `<h4>${esc(title)}</h4>` : ''}</div>`); kids.forEach(k => k && s.appendChild(k)); return s; }
function popMenu(anchor, title, items) {
  $$('.menu').forEach(m => m.remove());
  const m = h(`<div class="menu">${title ? `<div class="mt">${esc(title)}</div>` : ''}</div>`);
  if (!items.length) m.appendChild(h('<div class="mt">Nothing new found. Plug it in and try again.</div>'));
  items.forEach(([l, fn]) => { const b = h(`<button>${esc(l)}</button>`); b.onclick = () => { m.remove(); fn(); }; m.appendChild(b); });
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 10) + 'px';
  m.style.top = (r.top - m.offsetHeight - 8 > 10 ? r.top - m.offsetHeight - 8 : r.bottom + 8) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', e => { if (!m.contains(e.target)) m.remove(); }, { once: true }), 0);
}
async function addCamMenu(anchor) {
  await refreshDevices();
  const used = new Set(cams.map(c => c.deviceId));
  popMenu(anchor, 'Add a camera', videoDevices.filter(d => !used.has(d.deviceId)).map(d => [shortName(d.label) || 'Camera', async () => { const c = await addCamDevice(d); select('cam', c); }]));
}
async function addMicMenu(anchor) {
  await refreshDevices();
  const used = new Set(audio.channels.map(c => c.deviceId));
  popMenu(anchor, 'Add a mic', audioDevices.filter(d => !used.has(d.deviceId)).map(d => [shortName(d.label) || 'Mic', async () => { const c = await addMicDevice(d); select('mic', c); }]));
}
$$('[data-act=addCam]').forEach(b => b.onclick = () => addCamMenu(b));

// ---------- picture status: too dark / good / too bright ----------
function camStatus(cam) {
  if (cam.status === 'lost') return ['Unplugged', 'warn'];
  if (cam.status === 'busy') return ['In use', 'warn'];
  if (cam.status === 'error') return ['Not working', 'warn'];
  if (cam.status === 'opening') return ['Starting…', 'off'];
  if (!cam.alive) return ['Off', 'off'];
  if (cam.health.low) return ['Choppy', 'warn'];
  const b = cam.bright; if (b != null && b < 0.16) return ['Too dark', 'warn']; if (b != null && b > 0.85) return ['Too bright', 'warn'];
  return ['Good', ''];
}
setInterval(() => {
  for (const cam of cams) {
    if (!cam.alive) continue;
    try { const d = cam.thumb.getContext('2d', { willReadFrequently: true }).getImageData(40, 22, 80, 46).data; let s = 0; for (let i = 0; i < d.length; i += 16) s += (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722); cam.bright = s / (d.length / 16) / 255; } catch {}
  }
  renderTileStatus(); renderHeadline();
}, 1000);

// ---------- headline + status card ----------
function renderHeadline() {
  const el = $('#headline');
  const issues = cams.filter(c => camStatus(c)[1] === 'warn');
  let html, rec = false;
  if (recState.active) { rec = true; html = `<span>Recording</span> · <b style="font-variant-numeric:tabular-nums">${fmtTime(performance.now() - recState.start)}</b> <small>${cams.filter(c => c.alive).length} camera${cams.filter(c => c.alive).length === 1 ? '' : 's'}</small>`; }
  else if (!cams.length) html = `<span>Add a camera</span> <small>to get started</small>`;
  else if (issues.length) { rec = true; html = `<span>Check ${esc(issues[0].name)}</span> · ${esc(camStatus(issues[0])[0])}`; }
  else html = `<span>All good</span> · Ready to record`;
  el.className = 'headline' + (rec ? ' rec' : '');
  el.innerHTML = `<div class="dot">${rec ? (recState.active ? '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>' : icon('warn')) : icon('check')}</div><div>${html}</div>`;
  const mics = audio.channels;
  $('#connLine').textContent = `${cams.filter(c => c.alive).length} camera${cams.filter(c => c.alive).length === 1 ? '' : 's'} connected`;
  $('#connSub').textContent = mics.length ? mics.map(m => m.name).join(', ') : 'No mic added';
  const lp = $('#loadPill'), pct = loadPct();
  lp.textContent = cams.length ? `Load ${pct}%` : ''; lp.className = 'good' + (pct > 100 ? ' warn' : pct > 0 ? '' : ' off');
  lp.title = pct > 100 ? 'This is a lot for this computer. Try 1080p or 30 fps on a camera.' : 'How hard this computer is working';
}
// rough load: 1 = one 1080p30 camera; the budget grows with CPU cores
function loadPct() {
  const units = cams.filter(c => c.alive).reduce((a, c) => { const o = outSize(c.fmt); return a + (o.w * o.h) / (1920 * 1080) * (c.fmt.fps / 30) * (needsProcessing(c) ? 1.3 : 1); }, 0);
  const cores = navigator.hardwareConcurrency || 8, budget = cores >= 16 ? 7 : cores >= 12 ? 5.5 : cores >= 8 ? 4 : 2.5;
  return Math.round(units / budget * 100);
}

// ---------- stage + tiles ----------
function renderStage() {
  const st = $('#stage'), cam = selCam() || cams[0];
  $$('canvas', st).forEach(c => c.remove());
  cams.forEach(c => c.view = null);
  $('#stageEmpty').style.display = cam ? 'none' : '';
  $$('.tag', st).forEach(t => t.remove());
  if (!cam) return;
  cam.view = cam.canvas; st.prepend(cam.canvas);
  st.appendChild(h(`<div class="tag"><b>${esc(cam.name)}</b><b>${esc(fmtLabel(cam.fmt))}</b></div>`));
  st.classList.toggle('recording', recState.active);
}
function renderTiles() {
  const el = $('#tiles'); el.innerHTML = '';
  const cur = selCam() || cams[0];
  cams.forEach(cam => {
    const t = h(`<button class="tile ${cam === cur ? 'on' : ''}" data-id="${cam.id}"><div class="row"><span>${esc(cam.name)}</span><em class="good"></em></div></button>`);
    t.prepend(cam.thumb);
    t.onclick = () => select('cam', cam);
    el.appendChild(t);
  });
  const add = h(`<button class="tile add">${icon('plus')}Add camera</button>`); add.onclick = () => addCamMenu(add); el.appendChild(add);
  renderTileStatus();
}
function renderTileStatus() {
  cams.forEach(cam => { const e = $(`.tile[data-id="${cam.id}"] em`); if (!e) return; const [l, k] = camStatus(cam); e.textContent = l; e.className = 'good ' + k; });
}
// one tap sets the shape for every camera
function renderShapes() {
  const el = $('#shapes'); el.innerHTML = '';
  const cur = (selCam() || cams[0] || { fmt: FMT_DEFAULT }).fmt.shape;
  Object.entries(SHAPES).forEach(([k, s]) => {
    const w = s.a >= 1 ? 20 : Math.round(20 * s.a), hh = s.a >= 1 ? Math.round(20 / s.a) : 20;
    const b = h(`<button class="shape ${k === cur ? 'on' : ''}"><i style="width:${w}px;height:${hh}px"></i>${s.l}</button>`);
    b.onclick = async () => { if (recState.active) return toast('Stop recording to change the shape', 'err'); for (const c of cams) await setFmt(c, { shape: k }); renderAll(); };
    el.appendChild(b);
  });
}

// ---------- mics ----------
function micStatus(ch) {
  if (!ch.alive) return ['Unplugged', 'warn'];
  if (ch.s.mute) return ['Muted', 'off'];
  const m = ch.meter || {}; if (m.hot) return ['Too loud', 'warn']; if (m.silent) return ['No sound', 'warn'];
  return ['Good', ''];
}
function renderMics() {
  const el = $('#mics'); el.innerHTML = '';
  audio.channels.forEach(ch => {
    const [l, k] = micStatus(ch);
    const c = h(`<div class="mic ${selMic() === ch ? 'on' : ''}" data-id="${ch.id}" tabindex="0">${icon('mic')}<b>${esc(ch.name)}</b><em class="good ${k}">${l}</em><small>${esc(ch.s.preset)}${/^SM7B Radio/.test(ch.s.preset) || ch.s.bass !== 'sm7b' ? ' · Bass ' + BASS[ch.s.bass][0] : ''}</small><div class="meter">${'<i></i>'.repeat(18)}</div></div>`);
    c.onclick = () => select('mic', ch);
    el.appendChild(c);
  });
  const add = h(`<button class="mic add">${icon('plus')}Add mic</button>`); add.onclick = () => addMicMenu(add); el.appendChild(add);
}
(function meterLoop() {
  for (const ch of audio.channels) {
    if (!ch.n) continue;
    const db = audio.peakOf(ch.n.an), m = ch.meter ||= { hist: [], hot: false, silent: false };
    m.hist.push(db); if (m.hist.length > 240) m.hist.shift();
    const now = performance.now();
    if (db > -2) m.hotAt = now;
    m.hot = m.hotAt && now - m.hotAt < 2000;
    m.silent = m.hist.length >= 240 && Math.max(...m.hist) < -60;
    const card = $(`.mic[data-id="${ch.id}"]`); if (!card) continue;
    const lit = Math.round(clamp((db + 60) / 60, 0, 1) * 18);
    $$('.meter i', card).forEach((i, k) => { i.classList.toggle('lit', k < lit); i.classList.toggle('hot', k >= 15); });
    const [l, kk] = micStatus(ch), e = $('em', card); if (e.textContent !== l) { e.textContent = l; e.className = 'good ' + kk; }
  }
  requestAnimationFrame(meterLoop);
})();

// ---------- record button ----------
const recBtn = $('#recBtn');
recBtn.onclick = () => requestRecord();
function renderRec() {
  recBtn.classList.toggle('stop', recState.active);
  $('span', recBtn).textContent = recState.active ? (recState.stopping ? 'Saving…' : 'Stop') : recState.counting ? 'Cancel' : 'Record';
  $('#recSub').textContent = recState.active ? 'Space to stop' : `Take ${project.take} · Space to start`;
  $('#stage').classList.toggle('recording', recState.active);
}
setInterval(() => { if (recState.active) renderHeadline(); }, 500);
bus.on('countdown', n => { const c = $('#countdown'); c.textContent = n || ''; c.classList.toggle('on', !!n); renderRec(); });
bus.on('finishing', on => $('#finishing').classList.toggle('on', on));
document.addEventListener('keydown', e => {
  if (e.code !== 'Space' || view !== 'record' || reviewing || e.target.closest('input,select,textarea,button')) return;
  e.preventDefault(); requestRecord();
});
if (NATIVE && NATIVE.onHotkey) NATIVE.onHotkey(k => { if (k === 'record' && !reviewing) requestRecord(); });

// ---------- inspector ----------
function renderInsp() {
  const el = $('#insp'); el.innerHTML = '';
  const cam = selCam() || (selMic() ? null : cams[0]), ch = selMic();
  const tabs = h(`<div class="seg"><button data-t="format">Format</button><button data-t="image">Image</button><button data-t="audio">Audio</button></div>`);
  let t = inspTab; if (!cam && t !== 'audio') t = 'audio';
  $$('button', tabs).forEach(b => { b.classList.toggle('on', b.dataset.t === t); b.onclick = () => { inspTab = b.dataset.t; store.set('inspTab', inspTab); if (inspTab === 'audio' && !selMic() && audio.channels[0]) selected = { type: 'mic', obj: audio.channels[0] }; else if (inspTab !== 'audio' && selMic()) selected = cams[0] ? { type: 'cam', obj: cams[0] } : null; renderAll(); }; });
  el.appendChild(tabs);
  const body = h('<div class="ibody"></div>'); el.appendChild(body);
  if (t === 'format') formatPanel(body, cam);
  else if (t === 'image') imagePanel(body, cam);
  else audioPanel(body, ch || audio.channels[0]);
}
function nameField(obj, after) {
  const box = h(`<div class="namebox"><input type="text" maxlength="24" value="${esc(obj.name)}" aria-label="Name"></div>`);
  $('input', box).onchange = e => { obj.name = e.target.value.trim() || obj.name; after(); renderAll(); };
  return box;
}
function formatPanel(b, cam) {
  if (!cam) { b.appendChild(h('<p class="note">Add a camera to set its format.</p>')); return; }
  const lock = recState.active;
  b.appendChild(sec('Name', nameField(cam, () => saveCam(cam))));
  const types = h('<div class="types"></div>');
  Object.entries(TYPES).forEach(([k, ty]) => {
    const x = h(`<button class="type ${cam.fmt.type === k ? 'on' : ''}">${icon(k === 'phone' ? 'phone' : 'camera')}<span><b>${ty.l}</b><small>${ty.sub}</small></span></button>`);
    x.onclick = () => lock ? toast('Stop recording first', 'err') : setFmt(cam, { type: k }).then(renderAll); types.appendChild(x);
  });
  b.appendChild(sec('Camera type', types));
  b.appendChild(sec('Shape', chips(Object.entries(SHAPES).map(([k, s]) => [k, `${s.l} ${k}`]), cam.fmt.shape, v => lock ? toast('Stop recording first', 'err') : setFmt(cam, { shape: v }).then(renderAll))));
  b.appendChild(sec('Resolution', chips(Object.entries(RESES), cam.fmt.res, v => lock ? toast('Stop recording first', 'err') : setFmt(cam, { res: v }).then(renderAll), v => !resOk(cam, v))));
  b.appendChild(sec('Frame rate', chips(FPSES.map(f => [f, f + ' fps']), cam.fmt.fps, v => lock ? toast('Stop recording first', 'err') : setFmt(cam, { fps: v }).then(renderAll), v => !fpsOk(cam, v))));
  const src = cam.actual, crops = src && Math.abs(src.w / src.h - SHAPES[cam.fmt.shape].a) > 0.01;
  if (crops) b.appendChild(sec('Framing', slider(src.w / src.h > SHAPES[cam.fmt.shape].a ? 'Left to right' : 'Top to bottom', src.w / src.h > SHAPES[cam.fmt.shape].a ? cam.fmt.cx : cam.fmt.cy, -100, 100, 1, v => v === 0 ? 'Center' : v > 0 ? 'Right ' + v : 'Left ' + -v, v => { if (src.w / src.h > SHAPES[cam.fmt.shape].a) cam.fmt.cx = v; else cam.fmt.cy = v; saveCam(cam); })));
  b.appendChild(h(`<div class="outline"><span>Records</span><span>${esc(fmtLabel(cam.fmt))}</span></div>`));
  if (cam.caps) b.appendChild(h(`<p class="note">This camera can do up to ${cam.caps.w}×${cam.caps.h}${cam.caps.fps ? ' at ' + Math.round(cam.caps.fps) + ' fps' : ''}. Options it can't fill are crossed out.</p>`));
  const rm = h(`<button class="btn ghost">${icon('x')}Remove camera</button>`); rm.onclick = () => lock ? toast('Stop recording first', 'err') : removeCam(cam); b.appendChild(rm);
}
function imagePanel(b, cam) {
  if (!cam) { b.appendChild(h('<p class="note">Add a camera to adjust its picture.</p>')); return; }
  const a = cam.adj, save = () => saveCam(cam);
  b.appendChild(sec('Look', chips(Object.keys(LOOKS).map(k => [k, k]), a.look, v => { Object.assign(a, LOOKS[v], { look: v }); save(); renderInsp(); })));
  const adj = (k, l, mn = -100, mx = 100) => slider(l, a[k], mn, mx, 1, v => (v > 0 ? '+' : '') + v, v => { a[k] = v; a.look = 'Custom'; save(); });
  b.appendChild(sec('Light', adj('exposure', 'Exposure'), adj('contrast', 'Contrast'), adj('highlights', 'Highlights'), adj('shadows', 'Shadows')));
  b.appendChild(sec('Color', adj('temp', 'Warmth'), adj('tint', 'Tint'), adj('saturation', 'Saturation'), adj('vibrance', 'Vibrance'), adj('sharpness', 'Sharpness', 0, 100)));
  b.appendChild(sec('Framing', slider('Zoom', a.zoom, 100, 300, 1, v => (v / 100).toFixed(2) + '×', v => { a.zoom = v; save(); }),
    sw('Mirror', a.mirror, v => { a.mirror = v; save(); }),
    chips([[0, 'No rotation'], [90, '90°'], [180, '180°'], [270, '270°']], a.rot, v => { a.rot = v; save(); renderInsp(); })));
  const sel = h(`<select aria-label="LUT"><option value="">No LUT</option>${[...luts.keys()].map(n => `<option ${n === cam.lut.name ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`);
  sel.onchange = () => { setLutAll(sel.value, cam.lut.amt); renderInsp(); };
  const imp = h(`<button class="btn">${icon('plus')}Import .cube LUT</button>`);
  imp.onclick = () => { const f = $('#fileLut'); f.onchange = async () => { const n = await importLuts([...f.files]); f.value = ''; if (n) setLutAll(n, cam.lut.amt); renderInsp(); }; f.click(); };
  b.appendChild(sec('Match cameras', h(`<p class="note">Hold white paper or a gray card in the middle of each camera's shot, then tap Match. Every camera gets the same color and brightness as ${esc((cams[0] || cam).name)}.</p>`), (() => { const m = h(`<button class="btn primary">${icon('compare')}Match colors</button>`); m.onclick = matchColors; return m; })()));
  b.appendChild(sec(cams.length > 1 ? 'LUT · applies to every camera' : 'LUT', sel, cam.lut.name ? slider('Strength', Math.round(cam.lut.amt * 100), 0, 100, 1, v => v + '%', v => setLutAll(cam.lut.name, v / 100)) : null, imp));
  const rs = h(`<button class="btn ghost">${icon('reset')}Reset picture</button>`); rs.onclick = () => { cam.adj = { ...ADJ_DEFAULT }; save(); renderInsp(); }; b.appendChild(rs);
}
function audioPanel(b, ch) {
  if (!ch) { const x = h(`<div class="sec"><p class="note">No mic added yet. Your Lark Max 2 gets the SM7B Radio sound automatically.</p></div>`); const ad = h(`<button class="btn primary">${icon('plus')}Add mic</button>`); ad.onclick = () => addMicMenu(ad); x.appendChild(ad); b.appendChild(x); return; }
  const s = ch.s, apply = () => { audio.apply(ch); saveMic(ch); renderMics(); };
  if (audio.channels.length > 1) b.appendChild(sec('Mic', chips(audio.channels.map(c => [c.id, c.name]), ch.id, id => select('mic', audio.channels.find(c => c.id === id)))));
  b.appendChild(sec('Name', nameField(ch, () => saveMic(ch))));
  const ps = h(`<select aria-label="Sound">${Object.entries(PRESETS).map(([k, p]) => `<option value="${esc(k)}" ${k === s.preset ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>`);
  ps.onchange = () => { const keep = { gain: s.gain, mode: s.mode, rec: s.rec, mute: s.mute }; Object.assign(s, withPreset(ps.value), keep); audio.build(ch); saveMic(ch); renderAll(); };
  b.appendChild(sec('Sound', ps, h(`<p class="note">${esc(PRESETS[s.preset] ? PRESETS[s.preset].desc : '')}</p>`)));
  const bass = h('<div class="seg"></div>');
  Object.entries(BASS).forEach(([k, [l]]) => { const x = h(`<button class="${s.bass === k ? 'on' : ''}">${l}</button>`); x.onclick = () => { s.bass = k; apply(); renderInsp(); }; bass.appendChild(x); });
  b.appendChild(sec('Bass', bass));
  b.appendChild(sec('Level', slider('Mic gain', s.gain, -24, 24, 0.5, v => (v > 0 ? '+' : '') + v + ' dB', v => { s.gain = v; apply(); }),
    sw('Mute', s.mute, v => { s.mute = v; apply(); }),
    sw('Hear yourself in headphones', !audio.master.monMute, v => { audio.master.monMute = !v; audio.applyMaster(); })));
  if (audio.aiState !== 'unsupported') b.appendChild(sec('Cleanup', sw('AI noise cleanup', !!s.ai, async v => { await audio.setAi(ch, v); saveMic(ch); renderInsp(); })));
  const adv = h('<details class="adv"><summary>Fine-tune</summary></details>');
  const eq = (k, l) => slider(l, s[k], -12, 12, 0.5, v => (v > 0 ? '+' : '') + v + ' dB', v => { s[k] = v; apply(); });
  [eq('lsG', 'Low'), eq('lmG', 'Low-mid'), eq('mdG', 'Mid'), eq('prG', 'Presence'), eq('hsG', 'Air'),
   slider('Low cut', s.lowcut, 0, 200, 5, v => v ? v + ' Hz' : 'Off', v => { s.lowcut = v; apply(); }),
   sw('Noise gate', s.gate, v => { s.gate = v; apply(); }),
   slider('Compression', s.compAmt, 0, 100, 1, v => s.comp ? v + '%' : 'Off', v => { s.comp = v > 0; s.compAmt = v; apply(); }),
   sw('De-esser', s.deess, v => { s.deess = v; apply(); })].forEach(x => adv.appendChild(x));
  b.appendChild(adv);
  const rm = h(`<button class="btn ghost">${icon('x')}Remove mic</button>`); rm.onclick = () => { if (recState.active) return toast('Stop recording first', 'err'); audio.remove(ch); selected = null; saveSession(); renderAll(); }; b.appendChild(rm);
}

// one LUT, same strength, on every camera
function setLutAll(name, amt) {
  for (const c of cams) { c.lut.name = name; c.lut.amt = amt; syncLut(c); saveCam(c); }
}
// Match colors: read a white/gray card in the middle of each camera, neutralize it, and match brightness to the main camera
function cardColor(cam) {
  const v = cam.video; if (!v.videoWidth) return null;
  const c = document.createElement('canvas'); c.width = 96; c.height = 54; const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(v, 0, 0, 96, 54);
  const d = g.getImageData(34, 19, 28, 16).data; let r = 0, gg = 0, b = 0, n = 0; const lum = [];
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; lum.push(d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722); }
  r /= n * 255; gg /= n * 255; b /= n * 255;
  const mean = lum.reduce((a, x) => a + x, 0) / lum.length, sd = Math.sqrt(lum.reduce((a, x) => a + (x - mean) ** 2, 0) / lum.length);
  return { r, g: gg, b, flat: sd < 18 && mean > 40 && mean < 250 };
}
function solveNeutral({ r, g, b }) {
  let best = [0, 0], err = 1e9;
  for (let T = -100; T <= 100; T += 2) for (let t = -100; t <= 100; t += 2) {
    const R = r * (1 + .22 * T / 100 + .05 * t / 100), G = g * (1 - .18 * t / 100), B = b * (1 - .22 * T / 100 + .05 * t / 100);
    const e = (R - G) ** 2 + (B - G) ** 2; if (e < err) { err = e; best = [T, t]; }
  }
  const [T, t] = best, G = g * (1 - .18 * t / 100), R = r * (1 + .22 * T / 100 + .05 * t / 100), B = b * (1 - .22 * T / 100 + .05 * t / 100);
  return { temp: T, tint: t, lum: R * .2126 + G * .7152 + B * .0722 };
}
async function matchColors() {
  const live = cams.filter(c => c.alive); if (live.length < 1) return toast('Add a camera first', 'err');
  const reads = live.map(c => ({ c, k: cardColor(c) }));
  const bad = reads.filter(x => !x.k || !x.k.flat);
  if (bad.length) return toast(`Couldn't find the card on ${bad.map(x => x.c.name).join(', ')}. Fill the middle of the shot with white paper or a gray card.`, 'err');
  const sol = reads.map(x => ({ c: x.c, s: solveNeutral(x.k) }));
  const ref = sol[0].s.lum;
  for (const { c, s } of sol) {
    const before = { temp: c.adj.temp, tint: c.adj.tint, exposure: c.adj.exposure };
    c.adj.temp = s.temp; c.adj.tint = s.tint; c.adj.exposure = Math.round(clamp(50 * Math.log2(ref / Math.max(s.lum, 0.02)), -60, 60));
    c.adj.look = 'Custom'; c.matched = before; saveCam(c);
  }
  renderInsp();
  toast(`Matched ${sol.length} camera${sol.length === 1 ? '' : 's'} to ${sol[0].c.name}. Take the card away and check the tiles.`);
}

// ---------- takes ----------
function renderTakes() {
  const el = $('#v-takes'), list = takes.forProject(project.name).filter(t => t.status === 'kept');
  $('#takeCount').textContent = list.length;
  if (view !== 'takes') return;
  el.innerHTML = '';
  const bar = h(`<div class="takebar"><b style="font-size:17px">${esc(project.name)}</b><span class="muted">${list.length} kept take${list.length === 1 ? '' : 's'} · in the order you recorded them</span><div class="spacer"></div></div>`);
  if (list.length) { const go = h(`<button class="btn primary big">${icon('layers')}Done recording · Switch angles</button>`); go.onclick = () => { sw8.takes = []; showView('switch'); }; go.classList.toggle('primary', !NATIVE); if (NATIVE) { const ph = h(`<button class="btn primary big">${icon('phone')}Send to phone</button>`); ph.onclick = sendToPhone; bar.append(ph); } bar.appendChild(go); }
  el.appendChild(bar); el.appendChild(phoneCard());
  if (!list.length) { el.appendChild(h(`<div class="emptyst">${icon('camera')}<b>No takes yet</b><span>Takes you keep show up here, in the order you record them.</span></div>`)); return; }
  list.forEach((t, i) => {
    const v = videoFiles(t)[0];
    const row = h(`<div class="take"><div class="n">${i + 1}</div><video preload="metadata" muted></video><div><b>Take ${t.n}</b><span class="muted">${fmtTime(t.dur * 1000)} · ${videoFiles(t).map(f => esc(f.name)).join(', ')}</span><br><small class="muted" data-tr="${t.id}">${esc(transcriptLabel(t))}</small></div>
      <div class="act"><button class="iconbtn" data-a="up" title="Move up">↑</button><button class="iconbtn" data-a="down" title="Move down">↓</button><button class="iconbtn" data-a="play" title="Play">${icon('play')}</button><button class="iconbtn" data-a="del" title="Send to Recycle Bin">${icon('x')}</button></div></div>`);
    const vid = $('video', row); if (v) vid.src = srcOf(v);
    $('[data-a=up]', row).onclick = () => takes.move(t, -1);
    $('[data-a=down]', row).onclick = () => takes.move(t, 1);
    $('[data-a=play]', row).onclick = () => openReview(t);
    $('[data-a=del]', row).onclick = async () => { await takes.remove(t); toast(`Take ${t.n} sent to the Recycle Bin`); };
    el.appendChild(row);
  });
}

// ---------- settings ----------
function applyTheme() {
  const pref = store.get('theme', 'dark');
  const light = pref === 'light' || (pref === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.classList.toggle('light', light);
  if (NATIVE && NATIVE.setLook) NATIVE.setLook(pref);
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
function renderSettings() {
  const el = $('#v-settings'); el.innerHTML = '';
  const g = h('<div class="set-grid"></div>'); el.appendChild(g);
  const theme = h('<div class="seg"></div>');
  [['system', 'Match Windows'], ['dark', 'Dark'], ['light', 'Light']].forEach(([k, l]) => { const x = h(`<button class="${store.get('theme', 'dark') === k ? 'on' : ''}">${l}</button>`); x.onclick = () => { store.set('theme', k); applyTheme(); renderSettings(); }; theme.appendChild(x); });
  const proj = h(`<input type="text" maxlength="60" value="${esc(project.name)}" aria-label="Project name">`);
  proj.onchange = () => { project.name = cleanFile(proj.value) || 'Video'; project.take = (Math.max(0, ...takes.all.filter(t => t.project === project.name).map(t => t.n)) || 0) + 1; saveProject(); renderAll(); };
  const fold = h(`<div class="namebox"><input type="text" readonly value="${esc(folder.path || folder.name)}" aria-label="Save folder"><button class="btn">Change</button></div>`);
  $('button', fold).onclick = async () => { await chooseFolder(); renderSettings(); };
  const c1 = h('<div class="card"><h3>Project</h3></div>');
  c1.append(h('<div class="frow"><span>Project name</span></div>'), proj, h('<div class="frow"><span>Save recordings to</span></div>'), fold);
  if (NATIVE) { const of = h(`<button class="btn ghost">${icon('folder')}Open folder</button>`); of.onclick = () => NATIVE.openFolder(); c1.appendChild(of); }
  const c2 = h('<div class="card"><h3>Recording</h3></div>');
  c2.append(h('<div class="frow"><span>Quality</span></div>'), chips([['standard', 'Standard'], ['high', 'High']], project.quality, v => { project.quality = v; saveProject(); renderSettings(); }),
    h('<div class="frow"><span>Countdown</span></div>'), chips([[0, 'Off'], [3, '3 seconds'], [5, '5 seconds']], project.countdown, v => { project.countdown = v; saveProject(); renderSettings(); }),
    sw('Also save each mic as its own WAV file', project.micFiles, v => { project.micFiles = v; saveProject(); }));
  const c3 = h('<div class="card"><h3>Look</h3></div>'); c3.appendChild(theme);
  const c5 = h(`<div class="card"><h3>Lip sync</h3><p class="muted" style="margin:0">Capture cards can make your picture trail your voice. Clap once and the app measures each camera and fixes it in your edits. Redo it only if you change gear.</p></div>`);
  const sc = h(`<button class="btn primary">${icon('wave')}Run sync check</button>`); sc.onclick = syncCheck; c5.appendChild(sc);
  const synced = cams.filter(c => c.syncMs != null); if (synced.length) c5.appendChild(h(`<p class="muted" style="margin:0">${synced.map(c => `${esc(c.name)}: ${c.syncMs ? c.syncMs + ' ms' : 'in sync'}`).join(' · ')}</p>`));
  const c4 = h(`<div class="card"><h3>About</h3><p class="muted" id="verLine">Gadget Cam Studio</p></div>`);
  if (NATIVE) NATIVE.appVersion().then(v => { const x = $('#verLine'); if (x) x.textContent = `Gadget Cam Studio ${v} · updates install on their own`; });
  if (NATIVE && NATIVE.phoneInfo) {
    const c6 = h(`<div class="card"><h3>Phone editor</h3><p class="muted" style="margin:0">Previews go here for your phone, and your phone's edits come back here. Pick your Google Drive.</p><div class="namebox"><input type="text" readonly value="${esc(phoneUi.cloud || 'Not set')}" aria-label="Cloud folder"><button class="btn">Change</button></div></div>`);
    $('button', c6).onclick = async () => { const p = await NATIVE.choosePhoneFolder(); if (p) { phoneUi.cloud = p; renderSettings(); } }; g.append(c6);
  }
  g.append(c1, c2, c5, c3, c4);
}

// ---------- render ----------
function renderAll() { renderHeadline(); renderStage(); renderTiles(); renderShapes(); renderMics(); renderRec(); renderInsp(); renderTakes(); }
['cams', 'audio', 'rec', 'takes', 'luts', 'devices'].forEach(e => bus.on(e, renderAll));
bus.on('cam', () => { renderTileStatus(); renderHeadline(); renderStage(); if (selCam() || !selected) renderInsp(); });
bus.on('health', () => {});
