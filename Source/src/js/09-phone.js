// Send to phone: previews out, edits back, 4K render status.
const phoneUi = { cloud: '', task: null, items: [] };
function phoneCard() {
  const box = h('<div id="phoneCard"></div>'), { task, items } = phoneUi;
  if (task) {
    const c = h(`<div class="card" style="margin-bottom:12px"><div style="display:flex;align-items:center;gap:12px"><div style="flex:1"><b>${esc(task.kind === 'send' ? 'Sending to your phone' : 'Making your 4K video')}: ${esc(task.name)}</b><br><span class="muted">${esc(task.stage || '')} · ${Math.round(task.pct || 0)}%</span></div><button class="btn ghost">Cancel</button></div><div style="height:8px;border-radius:9px;background:var(--line);overflow:hidden;margin-top:10px"><i style="display:block;height:100%;width:${Math.max(3, task.pct || 0)}%;background:var(--indigo);transition:width .3s"></i></div></div>`);
    $('button', c).onclick = () => NATIVE.phoneCancel(); box.appendChild(c);
  }
  items.filter(i => i.state !== 'working').slice(-3).reverse().forEach(i => {
    const c = h(`<div class="card" style="margin-bottom:12px;display:flex;align-items:center;gap:12px"><div style="flex:1"><b>${i.state === 'done' ? '4K video ready' : 'The 4K video did not finish'}: ${esc(i.name)}</b>${i.error ? `<br><span class="muted">${esc(i.error)}</span>` : ''}</div>${i.out ? `<button class="btn primary">${icon('folder')}Show file</button>` : ''}</div>`);
    if (i.out) $('button', c).onclick = () => NATIVE.phoneShow(i.key); box.appendChild(c);
  });
  return box;
}
function paintPhone() { const o = $('#phoneCard'); if (o) o.replaceWith(phoneCard()); }
async function sendToPhone() {
  const list = takes.forProject(project.name).filter(t => t.status === 'kept' && videoFiles(t).length && videoFiles(t).every(f => f.path));
  if (!list.length) return toast('Keep at least one take first', 'err');
  if (recState.active) return toast('Stop recording first', 'err');
  if (!phoneUi.cloud) { toast('Choose your Google Drive folder first'); const p = await NATIVE.choosePhoneFolder(); if (!p) return; phoneUi.cloud = p; }
  const info = Object.fromEntries(cams.map(c => [c.name, c])), ids = store.get('phoneIds', {}), fps = Math.max(...list.flatMap(t => videoFiles(t).map(f => f.fps || (info[f.name] ? info[f.name].fmt.fps : 30))));
  const pid = ids[project.name] || (ids[project.name] = 'v' + Date.now().toString(36)); store.set('phoneIds', ids);
  const r = await NATIVE.phoneSend({ id: pid, name: project.name, fps, takes: list.map((t, i) => ({ order: i + 1, take: t.n, recorded: t.when, duration: +t.dur.toFixed(3), cuts: cutsOf(t).map(c => ({ at: c.t, camera: (videoFiles(t)[c.cam] || videoFiles(t)[0]).name })),
    cameras: videoFiles(t).map(f => ({ name: f.name, path: f.path, width: f.w || 1920, height: f.h || 1080, fps: f.fps || fps, syncMs: (info[f.name] && info[f.name].syncMs) || 0 })) })) });
  if (r.ok) toast(`Sent (${Math.round(r.size / 1e6)} MB). It shows up in Google Drive on your phone once it uploads.`); else toast(r.error === 'nofolder' ? 'Choose your Google Drive folder in Settings' : r.error, 'err');
}
if (NATIVE && NATIVE.phoneInfo) {
  NATIVE.phoneInfo().then(i => { Object.assign(phoneUi, i, { cloud: i.cloud || '' }); paintPhone(); });
  NATIVE.onPhone(p => { phoneUi.task = p.task; phoneUi.items = p.items; paintPhone(); });
  bus.on('rec', () => NATIVE.phoneRecording(recState.active));
}
