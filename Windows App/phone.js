// Phone link: makes the small preview file for the phone, then renders the phone's edit in 4K from the original recordings.
const path = require('path'), fs = require('fs'), fsp = fs.promises, os = require('os'), zlib = require('zlib');
const { spawn } = require('child_process');
const Core = require('./edit-core.js');

module.exports = function phone({ ffmpeg, dataDir, encoders }) {
  let job = null;                                                   // running ffmpeg, so Cancel can stop it
  function run(args, onTime, binary) {
    return new Promise(res => {
      const p = job = spawn(ffmpeg(), ['-hide_banner', '-nostdin', '-y', ...args], { windowsHide: true });
      let err = ''; const chunks = [];
      p.stdout.on('data', d => { if (binary) chunks.push(d); });
      p.stderr.on('data', d => { const t = String(d); err = (err + t).slice(-12000); const m = onTime && [...t.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop(); if (m) onTime(+m[1] * 3600 + +m[2] * 60 + +m[3]); });
      p.on('close', code => res({ code, err, out: binary ? Buffer.concat(chunks) : null }));
      p.on('error', e => res({ code: -1, err: e.message }));
    });
  }
  const why = r => r.err.split('\n').map(s => s.trim()).filter(Boolean).slice(-2).join(' ');
  const safe = s => String(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '').trim().slice(0, 80) || 'Video';
  let good = null;                                                  // the encoder that works on this PC
  async function encode(before, after, rate, extra = [], onTime) {
    const list = encoders(String(rate)); let last;
    for (const i of good == null ? list.map((_, k) => k) : [good, ...list.map((_, k) => k).filter(k => k !== good)]) {
      last = await run([...before, ...list[i], ...extra, ...after], onTime);
      if (last.code === 0) { good = i; return; }
      if (cancelled) throw new Error('Cancelled');
    }
    throw new Error(why(last));
  }
  let cancelled = false;

  // ---------- listen: where he starts and stops talking, how loud, and where the pauses are ----------
  const LEAD = 2, TAIL = 3;                                         // seconds of quiet that are fine to leave alone
  // is something being shown on camera while he is quiet? Then it is not dead space.
  async function busy(file, from, to) {
    if (to - from < .8) return false;
    const r = await run(['-ss', from.toFixed(2), '-t', (to - from).toFixed(2), '-i', file, '-an', '-vf', 'fps=5,scale=64:36,format=gray', '-f', 'rawvideo', 'pipe:1'], null, true);
    if (r.code !== 0) return false;
    const n = Math.floor(r.out.length / 2304); let hot = 0;
    for (let f = 1; f < n; f++) { let moved = 0; for (let i = 0; i < 2304; i++) if (Math.abs(r.out[f * 2304 + i] - r.out[(f - 1) * 2304 + i]) > 18) moved++; if (moved > 2304 * .015) hot++; }
    return n > 1 && hot / (n - 1) > .4;
  }
  function analyze(pcm, rate, dur) {
    const win = Math.round(rate * .05), n = Math.floor(pcm.length / win), db = new Float32Array(n), peaks = [];
    let mx = 0;
    for (let i = 0; i < n; i++) {
      let s = 0; for (let j = i * win; j < (i + 1) * win; j++) { const v = pcm[j] / 32768; s += v * v; const a = v < 0 ? -v : v; if (a > mx) mx = a; }
      db[i] = 10 * Math.log10(s / win + 1e-10);
      if (i % 2 === 1) { peaks.push(Math.min(99, Math.round(mx * 99))); mx = 0; }
    }
    const res = { in: 0, out: dur, gain: 0, pauses: [], peaks, quiet: true };
    if (!n) return res;
    const sorted = Float32Array.from(db).sort(), floor = sorted[Math.floor(n * .1)], loud = sorted[Math.floor(n * .95)];
    if (loud < -55) return res;                                     // no speech found: keep the whole take
    const th = Math.min(loud - 8, Math.max(floor + 9, loud - 26)), talk = i => db[i] > th;
    // a sound counts as talking when at least 4 of 6 windows in a row are over the line, so a click or a bump does not
    const hit = i => { let c = 0; for (let k = i; k < Math.min(n, i + 6); k++) if (talk(k)) c++; return c >= 4; };
    let a = 0; while (a < n && !hit(a)) a++;
    let b = n - 1; while (b > a && !(talk(b) && hit(Math.max(0, b - 5)))) b--;
    if (a >= n) return res;
    res.quiet = false;
    // where he talks, with room to breathe. The cut itself only happens when the quiet part is long enough to be a problem.
    res.talk = [+Math.max(0, a * .05 - .5).toFixed(3), +Math.min(dur, (b + 1) * .05 + 1).toFixed(3)];
    if (a * .05 > LEAD) res.in = res.talk[0];
    if (dur - (b + 1) * .05 > TAIL) res.out = res.talk[1];
    let e = 0, c = 0; for (let i = a; i <= b; i++) if (talk(i)) { e += Math.pow(10, db[i] / 10); c++; }
    if (c) res.gain = +Core.num(-20 - 10 * Math.log10(e / c), 0, -12, 18).toFixed(1);
    for (let i = a, q = 0; i <= b; i++) { if (talk(i)) { if (q >= 6) res.pauses.push(+((i - q / 2) * .05).toFixed(2)); q = 0; } else q++; }
    return res;
  }

  // ---------- one uncompressed .zip, so the phone picks a single file ----------
  async function zip(dst, files) {
    const out = fs.createWriteStream(dst), put = b => new Promise((r, j) => out.write(b, e => e ? j(e) : r()));
    const dir = []; let pos = 0;
    for (const f of files) {
      let crc = 0, size = 0;
      if (f.data) { crc = zlib.crc32(f.data); size = f.data.length; } else for await (const c of fs.createReadStream(f.path)) { crc = zlib.crc32(c, crc); size += c.length; }
      const name = Buffer.from(f.name), h = Buffer.alloc(30);
      h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc >>> 0, 14); h.writeUInt32LE(size, 18); h.writeUInt32LE(size, 22); h.writeUInt16LE(name.length, 26);
      if (pos + size > 0xFFFFFFF0) throw new Error('This project is over 4 GB. Split it into two projects.');
      dir.push({ name, crc, size, pos }); await put(h); await put(name); pos += 30 + name.length;
      if (f.data) await put(f.data); else for await (const c of fs.createReadStream(f.path)) await put(c);
      pos += size;
    }
    const start = pos;
    for (const d of dir) {
      const h = Buffer.alloc(46); h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x800, 8); h.writeUInt16LE(0x21, 14);
      h.writeUInt32LE(d.crc >>> 0, 16); h.writeUInt32LE(d.size, 20); h.writeUInt32LE(d.size, 24); h.writeUInt16LE(d.name.length, 28); h.writeUInt32LE(d.pos, 42);
      await put(h); await put(d.name); pos += 46 + d.name.length;
    }
    const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length, 8); e.writeUInt16LE(dir.length, 10); e.writeUInt32LE(pos - start, 12); e.writeUInt32LE(start, 16);
    await put(e); await new Promise((r, j) => out.end(x => x ? j(x) : r()));
  }

  // ---------- send to phone ----------
  const book = id => path.join(dataDir(), 'phone-projects', String(id).replace(/[^\w-]/g, '') + '.json');
  async function send(src, cloud, progress = () => {}) {
    cancelled = false;
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'gcs-phone-'));
    try {
      const id = src.id, takes = [], keep = [], files = [];
      const total = src.takes.reduce((a, t) => a + t.duration * t.cameras.length, 0) || 1; let done = 0;
      for (const [i, t] of src.takes.entries()) {
        progress({ stage: `Listening to take ${i + 1} of ${src.takes.length}`, pct: Math.round(done / total * 96) });
        const a = await run(['-i', t.cameras[0].path, '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], null, true);
        if (cancelled) throw new Error('Cancelled');
        const pcm = a.code === 0 ? new Int16Array(a.out.buffer.slice(a.out.byteOffset, a.out.byteOffset + (a.out.length & ~1))) : new Int16Array(0);
        const an = analyze(pcm, 16000, t.duration), cams = [];
        for (const [k, c] of t.cameras.entries()) {
          const f = `t${i + 1}_c${k}.mp4`, wide = c.width >= c.height, sync = (c.syncMs || 0) / 1000;
          progress({ stage: `Making previews: take ${i + 1} of ${src.takes.length}, ${c.name}`, pct: Math.round(done / total * 96) });
          const fps = Math.min(60, Math.round(c.fps || src.fps || 30));
          await encode([...(sync > 0 ? ['-ss', sync.toFixed(3)] : []), '-i', c.path, ...(k === 0 && a.code === 0 ? ['-i', c.path] : []), '-map', '0:v:0', ...(k === 0 && a.code === 0 ? ['-map', '1:a:0'] : ['-an']), '-vf', wide ? 'scale=-2:540' : 'scale=540:-2', '-r', String(fps)],
            ['-pix_fmt', 'yuv420p', ...(k === 0 && a.code === 0 ? ['-c:a', 'aac', '-b:a', '128k', '-ac', '2'] : []), '-movflags', '+faststart', path.join(tmp, f)],
            2200000, ['-maxrate', '2800000', '-bufsize', '4000000', '-g', String(Math.round(fps / 2)), '-bf', '0'], s => progress({ stage: `Making previews: take ${i + 1} of ${src.takes.length}, ${c.name}`, pct: Math.round((done + Math.min(s, t.duration)) / total * 96) }));
          const step = Math.max(2, Math.ceil(t.duration / 90)), count = Math.max(1, Math.ceil(t.duration / step)), strip = `t${i + 1}_c${k}.jpg`;
          const s = await run(['-i', path.join(tmp, f), '-vf', `fps=1/${step}:start_time=0:round=up,scale=128:72:force_original_aspect_ratio=increase,crop=128:72,tile=10x${Math.ceil(count / 10)}`, '-frames:v', '1', '-q:v', '5', path.join(tmp, strip)]);
          files.push({ name: f, path: path.join(tmp, f) }); if (s.code === 0) files.push({ name: strip, path: path.join(tmp, strip) });
          cams.push({ name: c.name, file: f, w: c.width, h: c.height, strip: s.code === 0 ? strip : '', step, count });
          done += t.duration;
          if (cancelled) throw new Error('Cancelled');
        }
        // hands or a product moving on the desk cameras during the quiet part: keep it
        for (const k of cams.keys()) {
          if (k === 0) continue; const f = path.join(tmp, `t${i + 1}_c${k}.mp4`);
          if (an.in > 0 && await busy(f, 0, an.in)) an.in = 0;
          if (an.out < t.duration && await busy(f, an.out, t.duration)) an.out = t.duration;
        }
        const names = t.cameras.map(c => c.name);
        takes.push({ id: 't' + (i + 1), n: t.take, when: t.recorded, dur: t.duration, in: an.in, out: an.out, talk: an.talk || null, gain: an.gain, pauses: an.pauses, peaks: an.peaks, cams, cuts: (t.cuts || []).map(c => ({ t: c.at, cam: Math.max(0, names.indexOf(c.camera)) })) });
        keep.push({ id: 't' + (i + 1), dur: t.duration, cams: t.cameras.map(c => ({ name: c.name, path: c.path, syncMs: c.syncMs || 0, w: c.width, h: c.height, fps: c.fps })) });
      }
      const f0 = src.takes[0].cameras[0], tall = f0.height > f0.width, sq = f0.height === f0.width;
      const size = tall ? [2160, 3840] : sq ? [2160, 2160] : [3840, 2160], fps = Math.max(24, Math.min(60, Math.round(src.fps || 30)));
      const pj = { kind: 'gadget-project', v: 1, id, name: src.name, sentAt: new Date().toISOString(), fps, w: size[0], h: size[1], takes };
      progress({ stage: 'Saving to your cloud folder', pct: 97 });
      await fsp.mkdir(path.dirname(book(id)), { recursive: true });
      await fsp.writeFile(book(id), JSON.stringify({ id, name: src.name, fps, w: size[0], h: size[1], takes: keep }));
      const zipTmp = path.join(tmp, 'out.zip'); await zip(zipTmp, [{ name: 'project.json', data: Buffer.from(JSON.stringify(pj)) }, ...files]);
      await fsp.mkdir(cloud, { recursive: true });
      const dst = path.join(cloud, `${safe(src.name)}.studio.zip`);
      await fsp.copyFile(zipTmp, dst + '.part'); await fsp.rm(dst, { force: true }); await fsp.rename(dst + '.part', dst);
      progress({ stage: 'Done', pct: 100 });
      return { path: dst, size: (await fsp.stat(dst)).size, takes: takes.map(t => ({ in: t.in, out: t.out, gain: t.gain, dur: t.dur })) };
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }

  // ---------- final render, from the originals ----------
  function voiceChain(v) {
    const base = ['highpass=f=75'];
    if (!v.on) return base.join(',');
    const a = v.amt;
    return [...base, `afftdn=nr=${(4 + 16 * a).toFixed(1)}:nf=-45:tn=1`, `deesser=i=${(.1 + .3 * a).toFixed(2)}`, `equalizer=f=3500:t=q:w=1:g=${(3 * a).toFixed(1)}`,
      `acompressor=threshold=-22dB:ratio=${(1.5 + 2 * a).toFixed(2)}:attack=12:release=180:makeup=${(1 + a).toFixed(2)}`].join(',');
  }
  async function render(edit, outDir, progress = () => {}, opts = {}) {
    cancelled = false;
    const pj = JSON.parse(await fsp.readFile(book(edit.projectId), 'utf8').catch(() => { throw new Error('This edit is for a video that was not sent from this PC'); }));
    const ed = Core.clean(edit, pj), byId = new Map(pj.takes.map(t => [t.id, t]));
    for (const c of new Set(ed.clips.map(c => c.take))) for (const k of byId.get(c).cams) await fsp.access(k.path).catch(() => { throw new Error('Original recording not found: ' + k.path); });
    const [W, H] = opts.size || [pj.w, pj.h], fps = pj.fps, shots = Core.shots(ed.clips), F = t => Math.round(t * fps);
    const total = F(Core.length(ed.clips)), tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'gcs-render-'));
    try {
      // sound: one exact-length piece per clip, joined, cleaned, then set to YouTube loudness
      progress({ stage: 'Cleaning the audio', pct: 1 });
      const wavs = []; let at = 0;
      for (const [i, c] of ed.clips.entries()) {
        const n = Math.round(F(at + c.out - c.in) * 48000 / fps) - Math.round(F(at) * 48000 / fps), d = n / 48000, w = path.join(tmp, `a${i}.wav`);
        const r = await run(['-ss', c.in.toFixed(4), '-i', byId.get(c.take).cams[0].path, '-map', '0:a:0', '-af', `aresample=48000,volume=${c.gain}dB,apad,atrim=end_sample=${n},afade=t=in:d=0.008,afade=t=out:st=${Math.max(0, d - .008).toFixed(4)}:d=0.008`, '-ac', '2', '-c:a', 'pcm_s24le', w]);
        if (r.code !== 0) { const q = await run(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-af', `atrim=end_sample=${n}`, '-c:a', 'pcm_s24le', w]); if (q.code !== 0) throw new Error(why(r)); }
        wavs.push(`file 'a${i}.wav'`); at += c.out - c.in;
        if (cancelled) throw new Error('Cancelled');
      }
      await fsp.writeFile(path.join(tmp, 'a.txt'), wavs.join('\n'));
      const chain = voiceChain(ed.voice), aIn = ['-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'a.txt')], LN = 'loudnorm=I=-14:TP=-1:LRA=11';
      const m = await run([...aIn, '-af', `${chain},${LN}:print_format=json`, '-f', 'null', '-']); if (m.code !== 0) throw new Error(why(m));
      const j = JSON.parse(m.err.slice(m.err.lastIndexOf('{'), m.err.lastIndexOf('}') + 1)), silent = !Number.isFinite(+j.input_i) || +j.input_i < -69;
      const a2 = await run([...aIn, '-af', silent ? 'anull' : `${chain},${LN}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,aresample=48000`, '-c:a', 'pcm_s24le', path.join(tmp, 'mix.wav')]);
      if (a2.code !== 0) throw new Error(why(a2));
      // picture: one piece per shot, each an exact number of frames so sound and picture cannot drift
      const list = []; let done = 0;
      for (const [i, s] of shots.entries()) {
        const n = F(s.start + s.out - s.in) - F(s.start); if (n < 1) continue;
        const cam = byId.get(s.take).cams[s.cam] || byId.get(s.take).cams[0], clip = ed.clips[s.clip];
        const z = s.first ? Core.zoomFilter(clip.zoom, s.out - s.in, fps) : '', AR = (W / H).toFixed(6);
        const vf = [`fps=${fps}`, 'tpad=stop_mode=clone:stop_duration=2', `crop='min(iw,ih*${AR})':'min(ih,iw/${AR})'`, ...(z ? [z] : []), `scale=${W}:${H}:flags=lanczos`, 'setsar=1'].join(',');
        await encode(['-ss', Math.max(0, s.in + (cam.syncMs || 0) / 1000).toFixed(4), '-i', cam.path, '-an', '-map', '0:v:0', '-vf', vf, '-frames:v', String(n)],
          ['-pix_fmt', 'yuv420p', '-video_track_timescale', '90000', path.join(tmp, `v${i}.mp4`)], opts.rate || 50000000, ['-g', String(fps)], t => progress({ stage: `Rendering shot ${i + 1} of ${shots.length}`, pct: 4 + Math.round((done + Math.min(n, t * fps)) / total * 90) }));
        done += n; list.push(`file 'v${i}.mp4'`);
        progress({ stage: `Rendering shot ${i + 1} of ${shots.length}`, pct: 4 + Math.round(done / total * 90) });
        if (cancelled) throw new Error('Cancelled');
      }
      await fsp.writeFile(path.join(tmp, 'v.txt'), list.join('\n'));
      progress({ stage: 'Putting it together', pct: 95 });
      await fsp.mkdir(outDir, { recursive: true });
      let out = path.join(outDir, safe(edit.name || pj.name) + '.mp4'), k = 2;
      while (fs.existsSync(out)) out = path.join(outDir, `${safe(edit.name || pj.name)} ${k++}.mp4`);
      const f = await run(['-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'v.txt'), '-i', path.join(tmp, 'mix.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', out]);
      if (f.code !== 0) { await fsp.rm(out, { force: true }); throw new Error(why(f)); }
      let check = null;
      if (opts.checkDir) {
        progress({ stage: 'Making a small copy for your phone', pct: 97 });
        await fsp.mkdir(opts.checkDir, { recursive: true }); check = path.join(opts.checkDir, path.basename(out, '.mp4') + ' (phone copy).mp4');
        try { await encode(['-i', out, '-map', '0', '-vf', `scale=${W >= H ? '-2:1080' : '1080:-2'}`], ['-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', check], 8000000); } catch (e) { check = null; }
      }
      progress({ stage: 'Done', pct: 100 });
      return { path: out, check, frames: total, fps };
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }
  function cancel() { cancelled = true; if (job) try { job.kill(); } catch {} }

  // ---------- cloud folder ----------
  async function findCloud() {
    const tries = [];
    if (process.platform === 'win32') for (const l of 'GHIJKLMNOPQRSTUVWXYZDEF') tries.push(`${l}:\\My Drive`);
    tries.push(path.join(os.homedir(), 'My Drive'), path.join(os.homedir(), 'Google Drive', 'My Drive'), path.join(os.homedir(), 'Google Drive'));
    for (const t of tries) { try { if ((await fsp.stat(t)).isDirectory()) return path.join(t, 'Gadget Studio'); } catch {} }
    return null;
  }
  // edits the phone saved: in our folder, or loose at the top of the drive
  async function findEdits(cloud) {
    const out = [];
    for (const d of new Set([cloud, path.dirname(cloud)])) {
      for (const n of await fsp.readdir(d).catch(() => [])) {
        if (!/\.edit(\s*\(\d+\))?\.json$/i.test(n)) continue;
        try {
          const p = path.join(d, n), st = await fsp.stat(p); if (st.size > 20e6) continue;
          const e = JSON.parse(await fsp.readFile(p, 'utf8')); if (e.kind !== 'gadget-edit' || !fs.existsSync(book(e.projectId))) continue;
          out.push({ key: `${e.projectId}|${e.updatedAt}`, name: String(e.name || 'Video'), path: p, edit: e });
        } catch {}
      }
    }
    return out;
  }
  return { send, render, cancel, analyze, findCloud, findEdits };
};
