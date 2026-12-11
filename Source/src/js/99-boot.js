// Startup: theme, permissions, restore last session (or first-run setup), first render, updates.
async function boot() {
  applyTheme();
  renderAll();
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('This browser can’t record. Please use the Windows app, Chrome or Edge.', 'err'); return; }
  try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); s.getTracks().forEach(t => t.stop()); }
  catch (e) { try { const s = await navigator.mediaDevices.getUserMedia({ video: true }); s.getTracks().forEach(t => t.stop()); } catch {} log('Permission: ' + e.message); }
  await audio.init();
  await loadLuts();
  await loadFolder();
  await restoreSession();
  if (!selected && cams[0]) selected = { type: 'cam', obj: cams[0] };
  renderAll();
  if (NATIVE && NATIVE.onUpdate) NATIVE.onUpdate(u => { if (u.state === 'ready') toast(`Update ${u.version} is ready. It installs when you close the app.`); });
}
window.__gcs = { project, recState, takes, cams, outSize, audio };   // for automated tests
boot();
