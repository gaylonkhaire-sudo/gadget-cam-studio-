// Recorder: one file per camera (survives unplugging as parts), optional WAV per mic, countdown, takes.
function pickMime() {
  const list = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4',
                'video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
const MIME = pickMime();
const EXT = MIME.startsWith('video/mp4') ? 'mp4' : 'webm';

const recState = { active: false, start: 0, startDate: null, segments: [], counting: false, stopping: false };
const project = { name: 'Video', take: 1, quality: 'high', countdown: 3, micFiles: false, ...store.get('project', {}) };
const saveProject = () => store.set('project', project);
const bitrate = () => project.quality === 'high' ? 30e6 : 16e6;

// ---------- where files go ----------
let folder = { kind: 'downloads', name: 'Downloads', path: '' };
async function loadFolder() {
  if (NATIVE) { const p = await NATIVE.getFolder(); if (p) folder = { kind: 'native', name: p.split(/[\\/]/).pop() || p, path: p }; }
  bus.emit('folder');
}
async function chooseFolder() {
  if (!NATIVE) return toast('Choosing a folder needs the Windows app. Files go to Downloads here.', 'err');
  const p = await NATIVE.chooseFolder(); if (p) { folder = { kind: 'native', name: p.split(/[\\/]/).pop() || p, path: p }; bus.emit('folder'); }
}
async function openSink(fileName) {
  let head = null;
  if (folder.kind === 'native') {
    const id = await NATIVE.openFile(fileName, 'main');
    return { write: async b => NATIVE.write(id, await b.arrayBuffer()), patchStart: b => head = b,
      close: async () => { const p = await NATIVE.close(id); if (head && p) await NATIVE.patch(p, 0, await head.arrayBuffer()); return { path: p }; } };
  }
  const parts = [];
  return { write: async b => { parts.push(b); }, patchStart: b => head = b,
    close: async () => {
      if (head && parts.length) parts[0] = new Blob([head, parts[0].slice(head.size)]);
      const blob = new Blob(parts, { type: /\.wav$/i.test(fileName) ? 'audio/wav' : (MIME.split(';')[0] || 'video/webm') });
      download(blob, fileName); return { path: '', blob };
    } };
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileUrl = p => 'file:///' + encodeURI(String(p).replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
const cleanFile = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 100) || 'Recording';
function baseFor(name) {
  const d = recState.startDate || new Date(), pad = n => String(n).padStart(2, '0');
  return cleanFile(`${project.name}_${name}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_T${project.take}`);
}

// ---------- segments ----------
async function startSegment(cam) {
  const prev = recState.segments.filter(s => s.cam === cam).length;
  const file = `${baseFor(cam.name)}${prev ? '_part' + (prev + 1) : ''}.${EXT}`;
  const raw = cam.stream.getVideoTracks()[0];
  const fps = (cam.actual && cam.actual.fps) || cam.fmt.fps;
  let vTrack = raw;
  if (needsProcessing(cam)) {
    if (!cam.recR) { cam.recR = makeRenderer(document.createElement('canvas')); syncLut(cam); }
    cam.recR.draw(cam.video, cam.adj, renderOpts(cam, { out: outSize(cam.fmt) }));
    vTrack = cam.recR.canvas.captureStream(fps).getVideoTracks()[0];
  }
  const tracks = [vTrack];
  const at = audio.track(); if (at) tracks.push(at.clone());
  const stream = new MediaStream(tracks);
  const rec = new MediaRecorder(stream, { mimeType: MIME, videoBitsPerSecond: bitrate(), audioBitsPerSecond: 256000 });
  const sink = await openSink(file);
  const o = outSize(cam.fmt);
  const seg = { cam, kind: 'video', file, sink, rec, stream, bytes: 0, queue: Promise.resolve(), end: null, fps, w: o.w, h: o.h };
  rec.ondataavailable = ev => {
    if (!ev.data || !ev.data.size) return;
    seg.bytes += ev.data.size;
    seg.queue = seg.queue.then(() => seg.sink.write(ev.data)).catch(e => log(`${file}: write error ${e.message}`));
  };
  seg.done = new Promise(res => rec.onstop = res);
  recState.segments.push(seg);
  return seg;
}

// WAV per mic (24-bit, 48 kHz), only when turned on in Settings
function wavHeader(dataBytes, ch, rate) {
  const b = new ArrayBuffer(44), v = new DataView(b), w = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + dataBytes, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, ch, true); v.setUint32(24, rate, true); v.setUint32(28, rate * ch * 3, true); v.setUint16(32, ch * 3, true); v.setUint16(34, 24, true);
  w(36, 'data'); v.setUint32(40, dataBytes, true);
  return new Blob([b]);
}
function to24(f32, outCh) {
  const frames = f32.length / 2, out = new Uint8Array(frames * outCh * 3); let o = 0;
  for (let i = 0; i < frames; i++) for (let c = 0; c < outCh; c++) {
    let x = f32[i * 2 + c]; x = x > 1 ? 1 : x < -1 ? -1 : x; const n = Math.round(x * 8388607);
    out[o++] = n & 255; out[o++] = (n >> 8) & 255; out[o++] = (n >> 16) & 255;
  }
  return out;
}
async function startWavSegment(ch) {
  const tap = audio.tapOf(ch); if (!tap) return null;
  const rate = audio.sampleRate(), outCh = ch.s.mode === 'stereo' ? 2 : 1;
  const file = `${baseFor(ch.name)}.wav`;
  const sink = await openSink(file);
  await sink.write(wavHeader(0, outCh, rate));
  const seg = { ch, kind: 'wav', file, sink, bytes: 0, queue: Promise.resolve(), end: null, stream: new MediaStream() };
  let finish; seg.done = new Promise(r => finish = r);
  tap.port.onmessage = e => {
    if (e.data.done) return finish();
    if (!e.data.pcm) return;
    const bytes = to24(e.data.pcm, outCh); seg.bytes += bytes.length;
    seg.queue = seg.queue.then(() => seg.sink.write(new Blob([bytes]))).catch(err => log(`${file}: write error ${err.message}`));
  };
  seg.rec = { state: 'inactive', start() { this.state = 'recording'; tap.port.postMessage('start'); }, stop() { this.state = 'inactive'; tap.port.postMessage('stop'); } };
  seg.beforeClose = () => seg.sink.patchStart(wavHeader(seg.bytes, outCh, rate));
  recState.segments.push(seg);
  return seg;
}

async function endSegment(seg) {
  if (seg.end != null) return;
  seg.end = (performance.now() - recState.start) / 1000;
  if (seg.rec.state !== 'inactive') seg.rec.stop();
  await seg.done; await seg.queue;
  if (seg.beforeClose) seg.beforeClose();
  const r = await seg.sink.close(); seg.path = r.path; seg.blob = r.blob;
  seg.stream.getTracks().forEach(t => { if (!(seg.cam && seg.cam.stream && seg.cam.stream.getVideoTracks()[0] === t)) t.stop(); });
}

bus.on('camLost', cam => { if (recState.active) recState.segments.filter(s => s.cam === cam && s.end == null).forEach(endSegment); });
bus.on('camBack', async cam => {
  if (!recState.active || recState.stopping) return;
  const s = await startSegment(cam); s.rec.start(1000);
  log(`${cam.name}: recording resumed as a new part`);
});

// ---------- start / stop ----------
async function requestRecord() {
  if (recState.active) return stopRecording();
  if (recState.counting) { recState.counting = false; bus.emit('countdown', 0); return; }
  if (!cams.some(c => c.alive)) return toast('Add a camera first', 'err');
  const n = +project.countdown || 0;
  if (n > 0) {
    recState.counting = true;
    for (let i = n; i > 0; i--) {
      if (!recState.counting) return;
      bus.emit('countdown', i); audio.beep(i === 1 ? 1320 : 880, 0.08); await sleep(1000);
    }
    if (!recState.counting) return;
    recState.counting = false; bus.emit('countdown', 0);
  }
  await startRecording();
}

async function startRecording() {
  if (recState.active) return;
  const live = cams.filter(c => c.alive);
  if (!live.length) return;
  Object.assign(recState, { active: true, start: performance.now(), startDate: new Date(), segments: [], stopping: false });
  const segs = [];
  for (const cam of live) segs.push(await startSegment(cam));
  if (project.micFiles) for (const ch of audio.channels.filter(c => c.n)) { const w = await startWavSegment(ch); if (w) segs.push(w); }
  recState.start = performance.now();
  segs.forEach(s => s.kind === 'wav' ? s.rec.start() : s.rec.start(1000));
  bus.emit('rec');
  log(`Recording take ${project.take}: ${live.length} camera(s)`);
}

async function stopRecording() {
  if (!recState.active || recState.stopping) return;
  recState.stopping = true; bus.emit('rec');
  const dur = (performance.now() - recState.start) / 1000;
  await Promise.all(recState.segments.map(endSegment));
  for (const cam of cams) { cam.recR && cam.recR.destroy(); cam.recR = null; }
  const segs = recState.segments;
  if (NATIVE) {
    bus.emit('finishing', true);
    const vids = segs.filter(s => s.kind === 'video' && s.path);
    const res = await NATIVE.finalize(vids.map(s => ({ path: s.path, fps: s.fps, bitrate: bitrate() })), { codec: 'h264' });
    res.forEach((r, i) => { if (r.ok) vids[i].path = r.path; else log(`Could not finish ${vids[i].file}: ${r.error}`); });
    bus.emit('finishing', false);
  }
  const take = {
    id: uid(), n: project.take, project: project.name, when: recState.startDate.toISOString(), dur,
    files: segs.map(s => ({ kind: s.kind, name: s.kind === 'wav' ? s.ch.name : s.cam.name, path: s.path || '', file: s.file, w: s.w, h: s.h, fps: s.fps, url: s.blob ? URL.createObjectURL(s.blob) : '' })),
    status: 'new',
  };
  recState.active = false; recState.stopping = false;
  project.take++; saveProject();
  takes.add(take);
  bus.emit('rec');
  bus.emit('takeDone', take);
}
