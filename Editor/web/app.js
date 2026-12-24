// Gadget Studio phone editor: rough cut, live angle switching, one tap zooms, voice cleanup, send to the NIMO.
'use strict';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const C = EditCore, COLORS = ['#5ba8ff', '#ffc34d', '#c792ff', '#6fcf8e', '#ff8da6', '#ff9152'];
const N = window.Native || null;                                     // Android shell; the browser version uses a file picker
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = n => `<svg class="ic"><use href="#i-${n}"/></svg>`;
const fmt = s => { s = Math.max(0, s); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };
const busy = (t, p, s) => { $('#busy').hidden = !t; if (!t) return; $('#busyT').textContent = t; $('#busyB').style.width = Math.max(4, p || 0) + '%'; $('#busyS').textContent = s || ''; };
const safe = s => String(s).replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'Video';

// ---------- where projects live ----------
const mem = new Map();                                               // browser version only
const store = {
  list: () => N ? JSON.parse(N.list()) : [...mem.values()].map(m => ({ id: m.id, project: m.text.project, edit: m.text.edit || null })),
  url: (id, f) => N ? `https://appassets.androidplatform.net/p/${encodeURIComponent(id)}/${encodeURIComponent(f)}` : (mem.get(id).urls[f] || ''),
  save: (id, text) => { if (N) N.saveEdit(id, text); else { mem.get(id).text.edit = text; } },
  remove: id => N ? N.remove(id) : mem.delete(id),
};
// the browser reads the same uncompressed zip without copying it into memory
async function openZip(blob) {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer()); let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('zip');
  const n = tail.getUint16(e + 10, true), dir = new DataView(await blob.slice(tail.getUint32(e + 16, true), tail.getUint32(e + 16, true) + tail.getUint32(e + 12, true)).arrayBuffer()), dec = new TextDecoder();
  const urls = {}, m = { urls, text: {} }; let p = 0;
  for (let i = 0; i < n; i++) {
    const size = dir.getUint32(p + 20, true), nl = dir.getUint16(p + 28, true), xl = dir.getUint16(p + 30, true), cl = dir.getUint16(p + 32, true), off = dir.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(dir.buffer, p + 46, nl)), lh = new DataView(await blob.slice(off, off + 30).arrayBuffer()), at = off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const part = blob.slice(at, at + size, /mp4$/.test(name) ? 'video/mp4' : /jpg$/.test(name) ? 'image/jpeg' : 'application/json');
    if (name === 'project.json') m.text.project = await part.text(); else urls[name] = URL.createObjectURL(part);
    p += 46 + nl + xl + cl;
  }
  const pj = JSON.parse(m.text.project); if (pj.kind !== 'gadget-project') throw new Error('kind'); m.id = pj.id; const old = mem.get(m.id); if (old && old.text.edit) m.text.edit = old.text.edit; mem.set(m.id, m); return m.id;
}

// ---------- home ----------
function home() {
  stop(); P = null; dropBanks(); $('#editor').hidden = true; $('#home').hidden = false; closeSheet();
  const el = $('#projects'); el.innerHTML = '';
  const list = store.list().map(x => { try { return { id: x.id, pj: JSON.parse(x.project), edit: x.edit }; } catch { return null; } }).filter(Boolean).sort((a, b) => String(b.pj.sentAt).localeCompare(String(a.pj.sentAt)));
  if (!list.length) el.innerHTML = '<div class="empty"><b>No videos here yet</b>On the NIMO, open Takes and tap Send to phone. Then tap Open a video and pick it in Google Drive.</div>';
  list.forEach(({ id, pj, edit }) => {
    const w = document.createElement('div'); w.className = 'pw'; const cam = pj.takes[0].cams[0];
    let len = 0; try { len = C.length(edit ? JSON.parse(edit).clips : C.firstEdit(pj).clips); } catch {}
    w.innerHTML = `<button class="pj"><span class="im"></span><span class="tx"><b>${esc(pj.name)}</b><small>${fmt(len)} · ${pj.takes.length} take${pj.takes.length === 1 ? '' : 's'} · ${Math.max(...pj.takes.map(t => t.cams.length))} camera${pj.takes[0].cams.length === 1 ? '' : 's'}${edit ? ' · Editing' : ''}</small></span></button><button class="del" aria-label="Remove ${esc(pj.name)} from this phone">${icon('trash-2')}</button>`;
    if (cam.strip) { const im = $('.im', w); im.style.backgroundImage = `url("${store.url(id, cam.strip)}")`; im.style.backgroundSize = '1000% auto'; im.style.backgroundPosition = '11.11% 0'; }
    $('.pj', w).onclick = () => openProject(id, pj, edit);
    $('.del', w).onclick = e => { const b = e.currentTarget; if (b.dataset.sure) { store.remove(id); home(); toast('Removed from this phone. The NIMO still has it.'); } else { b.dataset.sure = 1; b.style.color = '#ff7a66'; toast('Tap again to remove it from this phone'); setTimeout(() => { delete b.dataset.sure; b.style.color = ''; }, 3000); } };
    el.appendChild(w);
  });
}
$('#openBtn').onclick = () => N ? N.open() : $('#file').click();
$('#file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await take(f); };
async function take(blob) { busy('Opening your video', 30); try { const id = await openZip(blob), m = mem.get(id); busy(); openProject(id, JSON.parse(m.text.project), m.text.edit); } catch { busy(); toast('That file is not a video from the NIMO'); } }
$('#sampleBtn').onclick = async () => { if (N) return N.sample(); busy('Opening the sample', 30); try { await take(await (await fetch('sample.studio.zip')).blob()); } catch { busy(); toast('The sample could not open'); } };
window.onNative = m => {                                             // messages from the Android shell
  if (m.type === 'progress') busy(m.title || 'Getting your video', m.pct, m.pct >= 0 ? m.pct + '%' : 'This can take a minute');
  if (m.type === 'opened') { busy(); const x = store.list().find(x => x.id === m.id); if (x) openProject(x.id, JSON.parse(x.project), x.edit); else home(); }
  if (m.type === 'error') { busy(); toast(m.text); }
  if (m.type === 'sent') { busy(); closeSheet(); toast('Saved. The NIMO starts the 4K video when it sees it.'); }
  if (m.type === 'back') { if (!$('#sheet').hidden) closeSheet(); else if (P) home(); else N.exit(); }
  if (m.type === 'pause') stop();
};

// ---------- open a project ----------
let P = null, E = null, id = '', sel = 0, T = 0, playing = false, hist = [], fut = [], strips = {};
function openProject(pid, pj, saved) {
  id = pid; P = pj; hist = []; fut = []; T = 0; sel = 0; strips = {}; E = C.firstEdit(pj);
  if (saved) try { const s = JSON.parse(saved), c = C.clean(s, pj); E.clips = c.clips; E.voice = c.voice; } catch {}
  $('#home').hidden = true; $('#editor').hidden = false; $('#title').textContent = pj.name;
  $('#prog').className = pj.h > pj.w ? 'tall' : pj.h === pj.w ? 'sq' : '';
  pj.takes.forEach(t => t.cams.forEach(c => { if (c.strip) { const i = new Image(); i.onload = draw; i.src = store.url(id, c.strip); strips[c.strip] = i; } }));
  dock(); seek(0); draw();
}
const takeOf = c => P.takes.find(t => t.id === c.take), starts = () => { let a = 0; return E.clips.map(c => { const s = a; a += c.out - c.in; return s; }); };
const total = () => C.length(E.clips);
const at = t => { const st = starts(); let i = 0; while (i + 1 < st.length && t >= st[i + 1] - 1e-4) i++; return { i, c: E.clips[i], st: st[i], tt: E.clips[i].in + Math.min(t - st[i], E.clips[i].out - E.clips[i].in) }; };
let sv; function save() { E.updatedAt = new Date().toISOString(); clearTimeout(sv); const pid = id, text = JSON.stringify(E); sv = setTimeout(() => store.save(pid, text), 300); }
function change(fn, keep) { if (!keep) { hist.push(JSON.stringify({ c: E.clips, v: E.voice, s: sel })); if (hist.length > 100) hist.shift(); fut = []; } fn(); sel = Math.min(sel, E.clips.length - 1); T = Math.min(T, total()); save(); draw(); btns(); }
function travel(a, b) { if (!a.length) return; b.push(JSON.stringify({ c: E.clips, v: E.voice, s: sel })); const o = JSON.parse(a.pop()); E.clips = o.c; E.voice = o.v; sel = Math.min(o.s, o.c.length - 1); T = Math.min(T, total()); save(); seek(T); sound(); draw(); btns(); if (!$('#sheet').hidden) reSheet(); }
$('#undo').onclick = () => travel(hist, fut); $('#redo').onclick = () => travel(fut, hist);
const btns = () => { $('#undo').disabled = !hist.length; $('#redo').disabled = !fut.length; };

// ---------- playback: two sets of players, so the next clip is ready before this one ends ----------
let ac = null; const banks = [{ v: [] }, { v: [] }]; let cur = 0;
function player(b, k) {
  if (b.v[k]) return b.v[k];
  const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; v.muted = k > 0; v.disableRemotePlayback = true; b.v[k] = v; $('#prog').prepend(v); return v;
}
function wire(b) {                                                   // sound path of the first camera, which carries the mic
  if (b.g || !ac) return; const s = ac.createMediaElementSource(player(b, 0)); b.g = ac.createGain(); b.hp = ac.createBiquadFilter(); b.hp.type = 'highpass'; b.eq = ac.createBiquadFilter(); b.eq.type = 'peaking'; b.eq.frequency.value = 3500; b.cp = ac.createDynamicsCompressor(); b.lm = ac.createDynamicsCompressor(); b.lm.threshold.value = -3; b.lm.ratio.value = 20; b.lm.attack.value = .002; b.up = ac.createGain();
  s.connect(b.g).connect(b.hp).connect(b.eq).connect(b.cp).connect(b.up).connect(b.lm).connect(ac.destination);
}
function sound() { banks.forEach(b => { if (!b.g || b.clip == null) return; const c = E.clips.find(x => x.id === b.clip); if (!c) return; const v = E.voice; b.g.gain.value = Math.pow(10, c.gain / 20); b.hp.frequency.value = v.on ? 75 : 20; b.eq.gain.value = v.on ? 3 * v.amt : 0; b.cp.threshold.value = -22; b.cp.ratio.value = v.on ? 1.5 + 2 * v.amt : 1; b.up.gain.value = v.on ? 1.6 : 1.5; }); }
function load(b, c, tt) {
  const t = takeOf(c); b.clip = c.id;
  if (b.take !== t.id || b.pid !== id) { b.take = t.id; b.pid = id; t.cams.forEach((m, k) => { const v = player(b, k); v.src = store.url(id, m.file); v.load(); }); b.v.slice(t.cams.length).forEach(v => { v.removeAttribute('src'); v.load(); }); b.n = t.cams.length; }
  b.v.slice(0, b.n).forEach(v => { if (Math.abs(v.currentTime - tt) > .03) v.currentTime = tt; }); wire(b); sound();
}
function dropBanks() { banks.forEach(b => { b.v.forEach(v => { v.pause(); v.removeAttribute('src'); v.load(); }); b.take = b.clip = null; }); }
const live = b => b.v.slice(0, b.n || 0);
function seek(t, keep) {
  T = Math.max(0, Math.min(t, Math.max(0, total() - .01))); const a = at(T); if (!keep) sel = a.i;
  const other = banks[1 - cur]; if (banks[cur].clip !== a.c.id && other.clip === a.c.id) { live(banks[cur]).forEach(v => v.pause()); cur = 1 - cur; }
  load(banks[cur], a.c, a.tt); if (playing) live(banks[cur]).forEach(v => v.play().catch(() => {})); show(); draw();
}
async function start() {
  if (!ac) { try { ac = new AudioContext(); banks.forEach(wire); sound(); } catch {} } if (ac && ac.state === 'suspended') ac.resume();
  if (T >= total() - .06) seek(0); playing = true; const vs = live(banks[cur]);
  $('#play').innerHTML = icon('pause'); $('#play').setAttribute('aria-label', 'Pause'); if (N) N.awake(true);
  await Promise.all(vs.map(v => v.play().catch(() => {}))); requestAnimationFrame(tick);
}
function stop() { if (!playing) return; playing = false; banks.forEach(b => live(b).forEach(v => v.pause())); $('#play').innerHTML = icon('play'); $('#play').setAttribute('aria-label', 'Play'); if (N) N.awake(false); draw(); }
$('#play').onclick = () => playing ? stop() : start();
$('#prev').onclick = () => { const st = starts(), i = at(T).i; seek(T - st[i] > 1 ? st[i] : st[Math.max(0, i - 1)]); };
$('#next').onclick = () => { const st = starts(), i = at(T).i; seek(i + 1 < st.length ? st[i + 1] : total()); };
function tick() {
  if (!playing || !P) return;
  const b = banks[cur], a = at(T), m = b.v[0], c = a.c;
  if (b.clip !== c.id) { seek(T); return requestAnimationFrame(tick); }
  const tt = m.currentTime; if (m.readyState >= 2 && !m.seeking) T = a.st + Math.max(0, tt - c.in);
  live(b).slice(1).forEach(v => { if (!v.seeking && v.readyState >= 2 && Math.abs(v.currentTime - tt) > .09) v.currentTime = tt + .03; if (v.paused) v.play().catch(() => {}); });
  const nx = E.clips[a.i + 1];
  if (nx && c.out - tt < 4 && !(nx.take === c.take && Math.abs(nx.in - c.out) < .02) && banks[1 - cur].clip !== nx.id) load(banks[1 - cur], nx, nx.in);
  if (tt >= c.out - .012 || m.ended) {
    if (!nx) { T = total(); stop(); show(); draw(); return; }
    T = a.st + c.out - c.in + 1e-3; sel = a.i + 1;
    if (nx.take === c.take && Math.abs(nx.in - c.out) < .02) { b.clip = nx.id; sound(); }                  // plain split: keep rolling
    else { const o = banks[1 - cur]; if (o.clip !== nx.id) load(o, nx, nx.in); live(b).forEach(v => v.pause()); cur = 1 - cur; live(o).forEach(v => v.play().catch(() => {})); }
  } else sel = a.i;
  show(); draw(); requestAnimationFrame(tick);
}
let lastTile = 0;
function show() {                                                    // the picture: live angle plus the zoom for this moment
  if (!P) return; const a = at(T), b = banks[cur], cam = C.camAt(a.c.cuts, a.tt), vs = live(b);
  banks.forEach((x, i) => x.v.forEach((v, k) => v.classList.toggle('on', i === cur && k === cam)));
  const s = C.shots([a.c]).find(x => a.tt < x.out - 1e-4) || null, z = s && s.first ? C.zoomAt(a.c.zoom, a.tt - s.in, s.out - s.in) : { s: 1, x: .5, y: .5 };
  if (vs[cam]) { vs[cam].style.transformOrigin = `${z.x * 100}% ${z.y * 100}%`; vs[cam].style.transform = z.s === 1 ? '' : `scale(${z.s.toFixed(5)})`; }
  $('#wait').hidden = !vs[0] || vs[0].readyState >= 2; if (vs[0] && vs[0].readyState < 2) vs[0].addEventListener('loadeddata', () => { show(); draw(); }, { once: true });
  tiles(a, cam); $('#tc').textContent = `${fmt(T)} / ${fmt(total())}`; $('#clipno').textContent = `Clip ${a.i + 1} of ${E.clips.length}`;
}
function tiles(a, cam) {
  const el = $('#tiles'), t = takeOf(a.c), key = t.cams.map(c => c.name).join('|');
  if (el.dataset.k !== key) { el.dataset.k = key; el.innerHTML = ''; el.hidden = t.cams.length < 2; t.cams.forEach((c, k) => { const b = document.createElement('button'); b.className = 'tile'; b.style.setProperty('--k', COLORS[k % 6]); b.innerHTML = `<canvas width="256" height="160"></canvas><span><i></i>${esc(c.name)}</span>`; b.setAttribute('aria-label', 'Switch to ' + c.name); b.onclick = () => angle(k); el.appendChild(b); }); }
  $$('.tile', el).forEach((b, k) => b.classList.toggle('on', k === cam));
  const now = performance.now(); if (playing && now - lastTile < 90) return; lastTile = now;
  live(banks[cur]).forEach((v, k) => { const c = $$('canvas', el)[k]; if (!c || v.readyState < 2) return; const g = c.getContext('2d'), s = Math.max(256 / v.videoWidth, 160 / v.videoHeight), w = v.videoWidth * s, h = v.videoHeight * s; g.drawImage(v, (256 - w) / 2, (160 - h) / 2, w, h); });
}
document.addEventListener('seeked', e => { if (P && !playing && e.target.tagName === 'VIDEO') { show(); } }, true);

// ---------- the edits ----------
// tap an angle: from here on use it, up to the next switch you already made
function angle(k) {
  const a = at(T), t = Math.max(a.c.in, a.tt); if (C.camAt(a.c.cuts, t) === k) return;
  change(() => {
    let cs = a.c.cuts.filter(x => Math.abs(x.t - t) > .12 || x.t <= a.c.in); const head = C.camAt(cs, a.c.in); cs = cs.filter(x => x.t > a.c.in + .04);
    if (t - a.c.in < .15) cs.unshift({ t: a.c.in, cam: k }); else { cs.unshift({ t: a.c.in, cam: head }); cs.push({ t: +t.toFixed(3), cam: k }); }
    cs.sort((x, y) => x.t - y.t); a.c.cuts = cs.filter((x, i) => !i || x.cam !== cs[i - 1].cam);
  }); show();
}
function split() {
  const a = at(T); if (a.tt - a.c.in < .2 || a.c.out - a.tt < .2) return toast('Move a little further into the clip first');
  change(() => { const n = JSON.parse(JSON.stringify(a.c)); n.id = 'c' + Date.now().toString(36); n.in = +a.tt.toFixed(3); n.zoom.p = 'none'; a.c.out = n.in; E.clips.splice(a.i + 1, 0, n); sel = a.i + 1; }); T += .002; seek(T);
}
function del() { if (E.clips.length < 2) return toast('This is your only clip'); const st = starts()[sel]; change(() => E.clips.splice(sel, 1)); seek(Math.min(st, total())); toast('Clip deleted. Undo brings it back.'); }
function cutSide(side) { const a = at(T); if ((side ? a.c.out - a.tt : a.tt - a.c.in) < .05) return; if ((side ? a.tt - a.c.in : a.c.out - a.tt) < .2) return toast('That would leave almost nothing'); change(() => { if (side) a.c.out = +a.tt.toFixed(3); else a.c.in = +a.tt.toFixed(3); }); seek(side ? a.st + a.c.out - a.c.in - .03 : a.st); }
function move(d) { const j = sel + d; if (j < 0 || j >= E.clips.length) return; change(() => { const [c] = E.clips.splice(sel, 1); E.clips.splice(j, 0, c); sel = j; }); seek(starts()[sel]); }
function auto() { const multi = E.clips.filter(c => takeOf(c).cams.length > 1); if (!multi.length) return toast('Angles need two or more cameras'); const q = P.switchHold || 6; change(() => multi.forEach(c => { c.cuts = C.autoAngles(takeOf(c), c, q); })); show(); toast('Angles picked on your pauses. Tap any camera to change one.'); }

// ---------- dock and sheets ----------
function dock() {
  const d = [['scissors', 'Split', split], ['arrow-left-to-line', 'Trim start', () => cutSide(0)], ['arrow-right-to-line', 'Trim end', () => cutSide(1)], ['zoom-in', 'Zoom', () => sheet('zoom')], ['wand-sparkles', 'Angles', auto], ['audio-lines', 'Audio', () => sheet('audio')], ['trash-2', 'Delete', del]];
  $('#dock').innerHTML = ''; d.forEach(([i, l, f]) => { const b = document.createElement('button'); b.innerHTML = icon(i) + `<span>${l}</span>`; b.setAttribute('aria-label', l); b.onclick = f; $('#dock').appendChild(b); }); btns();
}
let open = '', anim = 0;
function closeSheet() { open = ''; cancelAnimationFrame(anim); $('#sheet').hidden = true; $('#aim').hidden = true; }
const reSheet = () => sheet(open);
function head(t) { return `<div class="sh"><b>${t}</b><button class="ib" data-x aria-label="Close">${icon('x')}</button></div>`; }
const range = (v, a, b, st, l) => `<input type="range" min="${a}" max="${b}" step="${st}" value="${v}" aria-label="${l}" style="--v:${(v - a) / (b - a) * 100}%">`;
function sheet(k) {
  open = k; const el = $('#sheet'); el.hidden = false; cancelAnimationFrame(anim); $('#aim').hidden = k !== 'zoom'; const c = E.clips[sel];
  if (k === 'zoom') {
    el.innerHTML = head(`Zoom on clip ${sel + 1}`) + `<div class="zs">${Object.entries(C.ZOOMS).map(([p, z]) => `<button class="z ${c.zoom.p === p ? 'on' : ''}" data-p="${p}"><span><i></i></span>${z.label}</button>`).join('')}</div><div class="row"><span>How much<small>Tap the picture to choose what it zooms on</small></span></div>${range(Math.round(c.zoom.amt * 100), 2, 25, 1, 'Zoom amount')}<div class="acts"><button class="big" data-all>Use on every clip</button><button class="big pri" data-prev>${icon('play')}Preview</button></div>`;
    const t = takeOf(c), im = strips[(t.cams[C.camAt(c.cuts, c.in)] || t.cams[0]).strip]; if (im && im.complete) $$('.z i', el).forEach(i => { const q = document.createElement('canvas'); q.width = 128; q.height = 72; q.getContext('2d').drawImage(im, 0, 0, 128, 72, 0, 0, 128, 72); i.style.backgroundImage = `url(${q.toDataURL('image/jpeg')})`; });
    aim(); const t0 = performance.now();
    const go = () => { const s = ((performance.now() - t0) / 1000) % 3; $$('.z', el).forEach(b => { const z = C.zoomAt({ ...c.zoom, p: b.dataset.p, amt: Math.max(.16, c.zoom.amt * 2) }, s, 2.6), i = $('i', b); i.style.transformOrigin = `${z.x * 100}% ${z.y * 100}%`; i.style.transform = `scale(${z.s})`; }); if (open === 'zoom') anim = requestAnimationFrame(go); }; go();
    $$('.z', el).forEach(b => b.onclick = () => { change(() => { c.zoom.p = b.dataset.p; }); playClip(); sheet('zoom'); });
    slide($('input', el), v => { c.zoom.amt = v / 100; show(); });
    $('[data-all]', el).onclick = () => { change(() => E.clips.forEach(x => { x.zoom = { ...c.zoom }; })); toast('Every clip now starts this way'); };
    $('[data-prev]', el).onclick = playClip;
  }
  if (k === 'audio') {
    const v = E.voice;
    el.innerHTML = head('Audio') + `<div class="row"><span>Fix my audio<small>Cleans noise, evens your voice, sets YouTube loudness</small></span><button class="sw" role="switch" aria-checked="${v.on}" aria-label="Fix my audio"></button></div>${range(Math.round(v.amt * 100), 0, 100, 5, 'Cleanup strength')}<div class="row"><span>Clip ${sel + 1} volume<small id="gl"></small></span></div>${range(c.gain, -20, 24, .5, 'Clip volume')}<div class="acts"><button class="big wide" data-lv>Level every clip again</button></div><p style="color:var(--mute);font-size:13.5px;margin-top:10px">Noise removal is only in the final 4K video. The rest you hear now.</p>`;
    const [a, g] = $$('input', el), auto = takeOf(c).gain || 0, lab = () => { const d = c.gain - auto; $('#gl').textContent = Math.abs(d) < .3 ? 'Set automatically' : `${d > 0 ? 'Louder' : 'Quieter'} than automatic by ${Math.abs(d).toFixed(1)} dB`; }; lab();
    $('.sw', el).onclick = () => { change(() => { v.on = !v.on; }); sound(); sheet('audio'); };
    slide(a, x => { v.amt = x / 100; sound(); }); slide(g, x => { c.gain = x; sound(); lab(); });
    $('[data-lv]', el).onclick = () => { change(() => E.clips.forEach(x => { x.gain = takeOf(x).gain || 0; })); sound(); sheet('audio'); toast('Every clip is level again'); };
  }
  if (k === 'clip') {
    const tk = takeOf(c);
    el.innerHTML = head(`Clip ${sel + 1} of ${E.clips.length}`) + `<div class="acts"><button class="big" data-m="-1" ${sel ? '' : 'disabled'}>${icon('chevrons-left')}Move earlier</button><button class="big" data-m="1" ${sel < E.clips.length - 1 ? '' : 'disabled'}>Move later${icon('chevrons-right')}</button>${tk.talk && (c.in < tk.talk[0] - .05 && tk.talk[0] > .3 || c.out > tk.talk[1] + .05) ? '<button class="big wide" data-q>Trim the quiet parts</button>' : ''}${c.in > .05 || c.out < tk.dur - .05 ? '<button class="big wide" data-w>Bring back the whole take</button>' : ''}<button class="big wide" data-d>${icon('trash-2')}Delete clip</button></div>`;
    $$('[data-m]', el).forEach(b => b.onclick = () => { move(+b.dataset.m); sheet('clip'); });
    const redo = f => () => { change(f); seek(starts()[sel]); closeSheet(); };
    if ($('[data-w]', el)) $('[data-w]', el).onclick = redo(() => { c.in = 0; c.out = tk.dur; });
    if ($('[data-q]', el)) $('[data-q]', el).onclick = redo(() => { const a = Math.max(c.in, tk.talk[0]), b = Math.min(c.out, tk.talk[1]); if (b - a > .3) { c.in = a; c.out = b; } });
    $('[data-d]', el).onclick = () => { closeSheet(); del(); };
  }
  if (k === 'send') {
    el.innerHTML = head('Send to the NIMO') + `<ol><li>Tap Save to Drive and choose the <b>Gadget Studio</b> folder.</li><li>Leave Gadget Cam Studio open on the NIMO.</li><li>It makes the ${P.w >= P.h ? '4K' : 'vertical 4K'} video from your original recordings.</li></ol><div class="acts"><button class="big wide pri" data-s>${icon('send')}Save to Drive</button><button class="big wide" data-h>${icon('share-2')}Send another way</button></div>`;
    const out = () => JSON.stringify({ ...E, updatedAt: E.updatedAt || new Date().toISOString() }), name = safe(P.name) + '.edit.json';
    const web = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([out()], { type: 'application/json' })); a.download = name; a.click(); toast('Edit file saved'); };
    $('[data-s]', el).onclick = () => N ? N.send(name, out()) : web(); $('[data-h]', el).onclick = () => N ? N.share(name, out()) : web();
  }
  $('[data-x]', el).onclick = closeSheet;
}
function slide(i, f) { let was = null; i.oninput = () => { if (!was) { was = JSON.stringify({ c: E.clips, v: E.voice, s: sel }); } i.style.setProperty('--v', (i.value - i.min) / (i.max - i.min) * 100 + '%'); f(+i.value); }; i.onchange = () => { if (was) { hist.push(was); fut = []; was = null; btns(); } save(); draw(); }; }
function playClip() { seek(starts()[sel]); if (!playing) start(); }
function aim() { const z = E.clips[sel].zoom, a = $('#aim'); a.style.left = z.x * 100 + '%'; a.style.top = z.y * 100 + '%'; }
$('#prog').onclick = e => { if (open === 'zoom') { const r = $('#prog').getBoundingClientRect(); change(() => { const z = E.clips[sel].zoom; z.x = +((e.clientX - r.left) / r.width).toFixed(3); z.y = +((e.clientY - r.top) / r.height).toFixed(3); if (z.p === 'none') z.p = 'in'; }); aim(); show(); reSheet(); } else if (open) closeSheet(); else playing ? stop() : start(); };
$('#send').onclick = () => { stop(); if (!E.updatedAt) save(); sheet('send'); };
$('#back').onclick = home;

// ---------- timeline: one canvas, playhead in the middle ----------
const tl = $('#tl'), g = tl.getContext('2d'); let pps = 14, W = 0, H = 0, dpr = 1;
new ResizeObserver(() => { dpr = devicePixelRatio || 1; W = tl.clientWidth; H = tl.clientHeight; tl.width = W * dpr; tl.height = H * dpr; draw(); }).observe(tl);
const X = t => W / 2 + (t - T) * pps, geo = () => { const ang = 12, wave = Math.min(74, H * .24), film = Math.max(26, Math.min(132, H - 24 - wave - ang - 12)), top = 24 + Math.max(0, (H - 24 - film - wave - ang - 12) / 2.6); return { top, film, ay: top + film + 4, ang, wy: top + film + ang + 8, wave }; };
const box = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
function draw() {
  if (!P || !W) return; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); const L = geo(), st = starts();
  const step = [1, 2, 5, 10, 15, 30, 60, 120].find(s => s * pps > 58) || 300; g.fillStyle = '#b8aca0'; g.font = '500 12px HG,sans-serif'; g.textAlign = 'center';
  for (let t = Math.max(0, Math.floor((T - W / 2 / pps) / step) * step); X(t) < W && t <= total() + step; t += step) if (X(t) > -30) g.fillText(fmt(t), X(t), L.top - 10);
  E.clips.map((c, i) => [c, i]).sort((a, b) => (a[1] === sel) - (b[1] === sel)).forEach(([c, i]) => {
    const x0 = X(st[i]) + 1.5, w = (c.out - c.in) * pps - 3, x1 = x0 + w; if (x1 < 0 || x0 > W || w <= 0) return;
    const t = takeOf(c), tx = s => x0 + (s - c.in) * pps;
    g.save(); box(x0, L.top, w, L.film, 10); g.clip(); g.fillStyle = '#2b2520'; g.fillRect(x0, L.top, w, L.film);
    C.shots([c]).forEach(s => {
      const m = t.cams[s.cam] || t.cams[0], im = strips[m.strip], tw = L.film * 128 / 72, a = Math.max(0, tx(s.in)), b = Math.min(W, tx(s.out)); if (b <= a) return;
      g.save(); g.beginPath(); g.rect(tx(s.in), L.top, tx(s.out) - tx(s.in), L.film); g.clip();
      if (im && im.complete && im.naturalWidth) for (let x = tx(s.in) + Math.floor((a - tx(s.in)) / tw) * tw; x < b; x += tw) { const k = Math.max(0, Math.min(m.count - 1, Math.round((s.in + (x - tx(s.in)) / pps) / m.step))); g.drawImage(im, k % 10 * 128, Math.floor(k / 10) * 72, 128, 72, x, L.top, tw, L.film); }
      g.restore();
    });
    if (c.zoom.p !== 'none' && w > 66) { g.fillStyle = '#000b'; box(x0 + 6, L.top + 6, 0, 0, 0); g.font = '650 12px HG,sans-serif'; const lb = C.ZOOMS[c.zoom.p].label, lw = g.measureText(lb).width + 16; if (lw + 12 < w) { box(x0 + 6, L.top + 6, lw, 22, 8); g.fill(); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(lb, x0 + 14, L.top + 21); } g.textAlign = 'center'; g.font = '500 12px HG,sans-serif'; }
    g.restore();
    C.shots([c]).forEach(s => { g.fillStyle = COLORS[s.cam % 6]; box(tx(s.in), L.ay, Math.max(2, tx(s.out) - tx(s.in) - 1.5), L.ang - 4, 4); g.fill(); });
    if (L.wave > 12) { g.fillStyle = '#6fcf8e'; const mid = L.wy + L.wave / 2, gain = Math.pow(10, c.gain / 20); for (let x = Math.max(0, Math.ceil(x0)); x < Math.min(W, x1); x += 3) { const s = c.in + (x - x0) / pps, a = Math.floor(s * 10), b = Math.max(a + 1, Math.floor((s + 3 / pps) * 10)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, t.peaks[k] || 0); const h = Math.max(1.5, Math.min(1, m / 99 * gain) * L.wave); g.fillRect(x, mid - h / 2, 2, h); } }
    if (i === sel) { g.strokeStyle = '#fff'; g.lineWidth = 3; box(x0, L.top, w, L.film, 10); g.stroke(); g.fillStyle = '#fff'; for (const [hx, d] of [[x0, -1], [x1, 1]]) { box(d < 0 ? hx - 14 : hx, L.top + L.film / 2 - 21, 14, 42, d < 0 ? [8, 0, 0, 8] : [0, 8, 8, 0]); g.fill(); g.fillStyle = '#110f0d'; g.fillRect(hx + d * 7 - 1, L.top + L.film / 2 - 8, 2, 16); g.fillStyle = '#fff'; } }
  });
  g.fillStyle = '#f5793b'; box(W / 2 - 1.5, L.top - 6, 3, L.wy + L.wave - L.top + 10, 2); g.fill(); g.beginPath(); g.arc(W / 2, L.top - 5, 6, 0, 7); g.fill();
}
// drag moves through the video, two fingers zoom, tap selects, the white handles trim
const pts = new Map(); let mode = '', moved = 0, x0 = 0, tStart = 0, pinch = 0, pp0 = 0, trim = null, vel = 0, lx = 0, lt = 0, fling = 0, raf = 0, held = 0;
tl.addEventListener('pointerdown', e => {
  tl.setPointerCapture(e.pointerId); cancelAnimationFrame(fling); pts.set(e.pointerId, e.clientX); const x = e.clientX - tl.getBoundingClientRect().left;
  if (pts.size === 2) { const v = [...pts.values()]; mode = 'pinch'; pinch = Math.abs(v[0] - v[1]) || 1; pp0 = pps; return; }
  moved = 0; x0 = lx = e.clientX; lt = e.timeStamp; vel = 0; tStart = T; stop();
  const st = starts(), c = E.clips[sel], a = X(st[sel]), b = X(st[sel] + c.out - c.in), y = e.clientY - tl.getBoundingClientRect().top, L = geo(), near = y > L.top - 6 && y < L.top + L.film + 10;
  const side = near && x > a - 26 && x < a + 12 ? 0 : near && x > b - 12 && x < b + 26 ? 1 : -1;
  if (side >= 0) { mode = 'trim'; trim = { side, c, v: side ? c.out : c.in, was: JSON.stringify({ c: E.clips, v: E.voice, s: sel }), st: st[sel], anchor: T }; } else mode = 'scrub';
  clearTimeout(held); const px = e.clientX, id0 = e.pointerId; held = setTimeout(() => { if (moved >= 5 || pts.size !== 1 || !pts.has(id0)) return; const t = T + (px - tl.getBoundingClientRect().left - W / 2) / pps, i = E.clips.findIndex((c, k) => t >= st[k] && t < st[k] + c.out - c.in); if (i < 0) return; mode = 'held'; sel = i; draw(); sheet('clip'); }, 450);
});
tl.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e.clientX);
  if (mode === 'pinch' && pts.size === 2) { const v = [...pts.values()]; pps = Math.max(1.5, Math.min(160, pp0 * Math.abs(v[0] - v[1]) / pinch)); return draw(); }
  const dx = e.clientX - x0; moved = Math.max(moved, Math.abs(dx)); if (moved < 5) return;
  if (mode === 'trim') {
    const t = trim, tk = takeOf(t.c), v = t.v + dx / pps;
    if (t.side) t.c.out = +Math.max(t.c.in + .2, Math.min(tk.dur, v)).toFixed(3); else t.c.in = +Math.min(t.c.out - .2, Math.max(0, v)).toFixed(3);
    T = t.side ? Math.max(t.st, Math.min(t.anchor, t.st + t.c.out - t.c.in)) : t.anchor; if (!raf) raf = requestAnimationFrame(() => { raf = 0; const b = banks[cur]; if (b.take !== tk.id) load(b, t.c, t.c.in); live(b).forEach(p => { p.currentTime = t.side ? t.c.out - .03 : t.c.in; }); }); draw(); return;
  }
  if (mode === 'scrub') { const d = e.timeStamp - lt; if (d > 0) vel = .7 * vel + .3 * (e.clientX - lx) / d; lx = e.clientX; lt = e.timeStamp; T = Math.max(0, Math.min(total(), tStart - dx / pps)); draw(); if (!raf) raf = requestAnimationFrame(() => { raf = 0; seek(T); }); }
});
const lift = e => {
  clearTimeout(held); if (!pts.delete(e.pointerId)) return; if (mode === 'held') { mode = ''; return; }
  if (mode === 'pinch') { if (!pts.size) mode = ''; return; }
  if (moved < 5) { const r = tl.getBoundingClientRect(), t = T + (e.clientX - r.left - W / 2) / pps, st = starts(), i = E.clips.findIndex((c, k) => t >= st[k] && t < st[k] + c.out - c.in); if (i >= 0) { sel = i; if (at(T).i !== i) seek(t); draw(); if (open) reSheet(); } }
  else if (mode === 'trim') { hist.push(trim.was); fut = []; save(); btns(); seek(trim.side ? trim.st + trim.c.out - trim.c.in - .03 : trim.st, true); }
  else if (Math.abs(vel) > .3) { let v = vel * 16; const go = () => { v *= .94; if (Math.abs(v) < .4 || playing || !P) return; seek(T - v / pps); fling = requestAnimationFrame(go); }; go(); }
  mode = '';
};
tl.addEventListener('pointerup', lift); tl.addEventListener('pointercancel', lift);
tl.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey) { pps = Math.max(1.5, Math.min(160, pps * Math.exp(-e.deltaY / 200))); draw(); } else seek(T + (e.deltaX || e.deltaY) / pps); }, { passive: false });
document.addEventListener('keydown', e => { if (!P || e.target.matches('input')) return; if (/^[1-9]$/.test(e.key)) { const t = takeOf(at(T).c); if (t.cams[+e.key - 1]) angle(+e.key - 1); } else if (e.code === 'Space') { e.preventDefault(); playing ? stop() : start(); } else if (e.key === 's') split(); else if (e.key === 'Delete' || e.key === 'Backspace') del(); else if ((e.ctrlKey || e.metaKey) && e.key === 'z') travel(hist, fut); else if (e.key === 'ArrowLeft') seek(T - 1); else if (e.key === 'ArrowRight') seek(T + 1); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
window.__ed = { get s() { return { E, T, sel, playing, P, banks, cur }; }, seek, angle, split, auto, sheet, change, start, stop, move };
home();
