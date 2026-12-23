// Edit rules shared by the phone editor (preview) and the Windows renderer (final 4K), so both show the same cut.
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.EditCore = make(); })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';
  const num = (v, d, lo, hi) => { v = +v; if (!Number.isFinite(v)) v = d; return Math.min(hi, Math.max(lo, v)); };
  // One tap zooms. They play on the first shot of a clip; the next angle always starts clean.
  const ZOOMS = {
    none:  { label: 'None' },
    in:    { label: 'Smooth in',  secs: 2.5 },
    slow:  { label: 'Slow push' },
    punch: { label: 'Punch in',   secs: 0.35 },
    out:   { label: 'Pull out',   secs: 2.5 },
    pan:   { label: 'Drift' },
  };
  const smooth = p => p * p * (3 - 2 * p), snap = p => 1 - Math.pow(1 - p, 3);
  const zoomSecs = (p, dur) => p === 'slow' || p === 'pan' ? dur : Math.min(ZOOMS[p].secs, dur);
  // scale and focus point (0..1) at t seconds into the shot
  function zoomAt(z, t, dur) {
    const p = z && ZOOMS[z.p] ? z.p : 'none'; if (p === 'none' || dur <= 0) return { s: 1, x: .5, y: .5 };
    const a = num(z.amt, .08, .02, .4), x = num(z.x, .5, 0, 1), y = num(z.y, .5, 0, 1);
    const k = Math.min(1, Math.max(0, t / Math.max(.001, zoomSecs(p, dur))));
    if (p === 'pan') return { s: 1 + a, x: .2 + .6 * smooth(k), y };
    const e = p === 'punch' ? snap(k) : smooth(k);
    return { s: 1 + a * (p === 'out' ? 1 - e : e), x, y };
  }
  // the same curve as an ffmpeg perspective filter (sub-pixel, so slow zooms do not shake)
  function zoomFilter(z, dur, fps) {
    const p = z && ZOOMS[z.p] ? z.p : 'none'; if (p === 'none' || dur <= 0) return '';
    const a = num(z.amt, .08, .02, .4), y = num(z.y, .5, 0, 1).toFixed(4);
    const n = Math.max(1, zoomSecs(p, dur) * fps).toFixed(3), k = `min(1,on/${n})`;
    const e = p === 'punch' ? `(1-pow(1-${k},3))` : `(${k}*${k}*(3-2*${k}))`;
    const s = p === 'pan' ? `(1+${a.toFixed(4)})` : p === 'out' ? `(1+${a.toFixed(4)}*(1-${e}))` : `(1+${a.toFixed(4)}*${e})`;
    const x = p === 'pan' ? `(0.2+0.6*${e})` : num(z.x, .5, 0, 1).toFixed(4);
    const L = `W*(1-1/${s})*${x}`, T = `H*(1-1/${s})*${y}`, R = `(${L}+W/${s})`, B = `(${T}+H/${s})`;
    const q = v => `'${v}'`;
    return `perspective=x0=${q(L)}:y0=${q(T)}:x1=${q(R)}:y1=${q(T)}:x2=${q(L)}:y2=${q(B)}:x3=${q(R)}:y3=${q(B)}:interpolation=cubic:sense=source:eval=frame`;
  }
  const camAt = (cuts, t) => { let c = cuts && cuts[0] ? cuts[0].cam : 0; for (const k of cuts || []) if (k.t <= t + 1e-3) c = k.cam; return c; };
  // clips -> shots. Every shot is one camera, with its place on the timeline.
  function shots(clips) {
    const out = []; let at = 0;
    clips.forEach((c, i) => {
      const marks = [c.in, ...(c.cuts || []).map(k => k.t).filter(t => t > c.in + .04 && t < c.out - .04).sort((a, b) => a - b), c.out];
      let list = [];
      for (let j = 0; j + 1 < marks.length; j++) {
        const cam = camAt(c.cuts, marks[j]), prev = list[list.length - 1];
        if (prev && prev.cam === cam) prev.out = marks[j + 1]; else list.push({ clip: i, take: c.take, cam, in: marks[j], out: marks[j + 1], first: !list.length });
      }
      list.forEach(s => { s.start = at + (s.in - c.in); out.push(s); });
      at += c.out - c.in;
    });
    return out;
  }
  const length = clips => clips.reduce((a, c) => a + (c.out - c.in), 0);
  // first edit: every take, trimmed and leveled, a gentle zoom at each start (alternating in and out)
  function firstEdit(project) {
    return { kind: 'gadget-edit', v: 1, projectId: project.id, name: project.name, voice: { on: true, amt: .4 },
      clips: project.takes.map((t, i) => ({ id: 'c' + (i + 1), take: t.id, in: t.in, out: t.out, cuts: (t.cuts && t.cuts.length ? t.cuts : [{ t: 0, cam: 0 }]).map(c => ({ t: c.t, cam: c.cam })),
        gain: t.gain || 0, zoom: { p: i % 2 ? 'out' : 'in', amt: .06, x: .5, y: .45 } })) };
  }
  // pick angles on pauses, never holding under 3 seconds
  function autoAngles(take, clip, hold = 6) {
    const n = take.cams.length; if (n < 2) return [{ t: 0, cam: 0 }];
    const out = [{ t: 0, cam: 0 }]; let t = clip.in, cam = 0, turn = 0;
    while (true) {
      const base = cam === 0 ? hold * 1.2 : hold * .7, want = t + base;
      if (want > clip.out - 3) break;
      const p = (take.pauses || []).filter(x => x > t + 3 && x < clip.out - 3).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
      const at = p != null && Math.abs(p - want) < base * .7 ? p : want;
      if (cam === 0) { cam = 1 + turn % (n - 1); turn++; } else cam = 0;                    // face camera is home base
      out.push({ t: +at.toFixed(3), cam }); t = at;
    }
    return out;
  }
  // never trust a file from outside: clamp everything to what the project really has
  function clean(edit, project) {
    if (!edit || edit.kind !== 'gadget-edit' || !Array.isArray(edit.clips)) throw new Error('This is not an edit file');
    const takes = new Map(project.takes.map(t => [String(t.id), t])), clips = [];
    edit.clips.slice(0, 2000).forEach((c, i) => {
      const t = c && takes.get(String(c.take)); if (!t) return;
      const a = num(c.in, 0, 0, t.dur), b = num(c.out, t.dur, 0, t.dur); if (b - a < .05) return;
      const n = t.cams.length;
      clips.push({ id: String(c.id || 'c' + i), take: t.id, in: a, out: b, gain: num(c.gain, 0, -30, 30),
        cuts: (Array.isArray(c.cuts) ? c.cuts : []).slice(0, 5000).map(k => ({ t: num(k.t, 0, 0, t.dur), cam: Math.round(num(k.cam, 0, 0, n - 1)) })).sort((x, y) => x.t - y.t),
        zoom: { p: c.zoom && ZOOMS[c.zoom.p] ? c.zoom.p : 'none', amt: num(c.zoom && c.zoom.amt, .08, .02, .4), x: num(c.zoom && c.zoom.x, .5, 0, 1), y: num(c.zoom && c.zoom.y, .5, 0, 1) } });
    });
    if (!clips.length) throw new Error('There are no clips in this edit');
    return { clips, voice: { on: !(edit.voice && edit.voice.on === false), amt: num(edit.voice && edit.voice.amt, .4, 0, 1) } };
  }
  return { ZOOMS, zoomAt, zoomFilter, camAt, shots, length, firstEdit, autoAngles, clean, num };
});
