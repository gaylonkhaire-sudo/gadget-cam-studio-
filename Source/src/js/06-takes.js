// Takes: the list of what you recorded, in the order you recorded it, plus the review card after every take.
const takes = (() => {
  // browser-only blob URLs don't survive a reload, so only saved files are remembered
  let list = store.get('takes', []).filter(t => t.files.some(f => f.path));
  const save = () => store.set('takes', list.map(t => ({ ...t, files: t.files.map(f => ({ ...f, url: '' })) })));
  return {
    get all() { return list; },
    forProject: name => list.filter(t => t.project === name && t.status !== 'deleted').sort((a, b) => (a.order ?? a.n) - (b.order ?? b.n)),
    add(t) { list.push(t); save(); bus.emit('takes'); },
    set(t, patch) { Object.assign(t, patch); save(); bus.emit('takes'); },
    async remove(t) {
      const paths = t.files.map(f => f.path).filter(Boolean);
      if (NATIVE && paths.length) { const r = await NATIVE.trash(paths); if (r && r.failed && r.failed.length) toast(`${r.failed.length} file(s) could not go to the Recycle Bin`, 'err'); }
      t.files.forEach(f => f.url && URL.revokeObjectURL(f.url));
      list = list.filter(x => x !== t); save(); bus.emit('takes');
    },
    move(t, dir) {
      const arr = this.forProject(t.project); const i = arr.indexOf(t), j = i + dir;
      if (j < 0 || j >= arr.length) return;
      arr.forEach((x, k) => x.order = k); [arr[i].order, arr[j].order] = [arr[j].order, arr[i].order];
      save(); bus.emit('takes');
    },
  };
})();
const srcOf = f => f.url || (f.path ? fileUrl(f.path) : '');
const videoFiles = t => t.files.filter(f => f.kind === 'video');

// ---------- review card: pops up after every take ----------
let reviewing = null;
function openReview(take) {
  closeReview(true);
  reviewing = take;
  const vids = videoFiles(take);
  const dlg = h(`<div class="review" role="dialog" aria-modal="true" aria-label="Review take ${take.n}">
    <div class="rv-card">
      <div class="rv-head"><b>Take ${take.n}</b><span>${fmtTime(take.dur * 1000)} · ${vids.length} camera${vids.length === 1 ? '' : 's'}</span></div>
      <div class="rv-player"><video playsinline controls autoplay></video></div>
      ${vids.length > 1 ? `<div class="rv-angles">${vids.map((f, i) => `<button data-i="${i}" class="${i ? '' : 'on'}">${esc(f.name)}</button>`).join('')}</div>` : ''}
      <div class="rv-actions">
        <button class="btn big ghost" data-act="again">${icon('reset')}Record again <kbd>R</kbd></button>
        <button class="btn big primary" data-act="keep">${icon('check')}Keep <kbd>Enter</kbd></button>
      </div>
    </div></div>`);
  document.body.appendChild(dlg);
  const v = $('video', dlg);
  const show = i => { const t = v.currentTime || 0; v.src = srcOf(vids[i]); v.currentTime = t; v.play().catch(() => {}); $$('.rv-angles button', dlg).forEach((b, k) => b.classList.toggle('on', k === i)); };
  if (vids[0]) show(0); else $('.rv-player', dlg).innerHTML = '<p class="muted">No video files in this take.</p>';
  v.onerror = () => { if (v.src) $('.rv-player', dlg).insertAdjacentHTML('beforeend', '<p class="muted">Playback isn’t available for this file, but it was saved.</p>'); };
  $$('.rv-angles button', dlg).forEach(b => b.onclick = () => show(+b.dataset.i));
  $('[data-act=keep]', dlg).onclick = keepTake;
  $('[data-act=again]', dlg).onclick = recordAgain;
  requestAnimationFrame(() => dlg.classList.add('in'));
  $('[data-act=keep]', dlg).focus();
}
function closeReview(instant) {
  const d = $('.review'); if (!d) return;
  const v = $('video', d); if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  reviewing = null;
  if (instant) return d.remove();
  d.classList.remove('in'); setTimeout(() => d.remove(), 200);
}
function keepTake() {
  if (!reviewing) return;
  takes.set(reviewing, { status: 'kept' });
  toast(`Take ${reviewing.n} kept`);
  closeReview();
}
async function recordAgain() {
  if (!reviewing) return;
  const t = reviewing; closeReview(true);
  await takes.remove(t);
  toast(`Take ${t.n} sent to the Recycle Bin. Recording again…`);
  requestRecord();
}
bus.on('takeDone', take => openReview(take));
document.addEventListener('keydown', e => {
  if (!reviewing || e.target.closest('input,select,textarea')) return;
  if (e.key === 'Enter') { e.preventDefault(); keepTake(); }
  else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); recordAgain(); }
  else if (e.key === 'Escape') { e.preventDefault(); keepTake(); }
}, true);
