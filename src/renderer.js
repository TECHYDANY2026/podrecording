const $ = id => document.getElementById(id);
const T = window.__TAURI__ || {};
const invoke = (cmd, args) => (T.core ? T.core.invoke(cmd, args) : Promise.resolve());
const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
const canScreen = !isMobile && !!navigator.mediaDevices?.getDisplayMedia;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const st = { area: 'screen', mic: true, cam: false };

let camStream, micStream, screenStream, recorder, chunks = [], drawTimer, tick, startT, pausedAcc = 0, pauseT, last = null;
const status = t => $('status').textContent = t;
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const setMode = m => { if (!isMobile) invoke('set_mode', { mode: m }); };
const fail = msg => { status(msg); setMode('full'); };
const cancelled = e => e && (e.name === 'NotAllowedError' || e.name === 'AbortError');

// ---- window mode: compact bar vs full window (driven by the shortcut) ----
T.event?.listen('mode', e => document.body.classList.toggle('bar', e.payload === 'bar'));
T.event?.listen('stop-recording', () => stopRec());

// ---- UI state ----
function paint() {
  $('aScreen').classList.toggle('on', st.area === 'screen'); $('aArea').classList.toggle('on', st.area === 'area');
  $('mic').classList.toggle('on', st.mic); $('camOn').classList.toggle('on', st.cam);
}
$('aScreen').onclick = () => { st.area = 'screen'; paint(); };
$('aArea').onclick = () => { st.area = 'area'; paint(); };
$('mic').onclick = () => { st.mic = !st.mic; paint(); };
$('camOn').onclick = async () => {
  if (!st.cam) {
    try { camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
      $('cam').srcObject = camStream; $('cam').style.display = 'block'; st.cam = true; }
    catch { status('Camera unavailable / permission denied.'); }
  } else { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('cam').style.display = 'none'; st.cam = false; }
  paint();
};
paint();

if (!canScreen) {
  $('shot').disabled = true; $('areaSeg').style.display = 'none'; $('sysLbl').style.display = 'none';
  $('rec').textContent = '⏺ Record camera';
  $('empty').textContent = 'Screen capture isn\'t available on this device — camera + mic recording only.';
}
if (isMobile) { $('desk').style.display = 'none'; $('keyHint').style.display = 'none'; }
$('hide').onclick = () => invoke('hide_window');
$('bClose').onclick = () => invoke('hide_window');
$('quit').onclick = () => invoke('quit');
$('pin').onchange = e => invoke('set_pin', { v: e.target.checked });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !isMobile && !document.body.classList.contains('recording')) invoke('hide_window'); });

// ---- capture helpers ----
// Asks the user to drag a box (separate transparent window). Resolves [fx,fy,fw,fh] fractions, or null.
function pickRegion() {
  return new Promise(async resolve => {
    const un = [];
    const done = v => { un.forEach(f => f()); resolve(v); };
    un.push(await T.event.listen('region-selected', e => done(e.payload)));
    un.push(await T.event.listen('region-cancelled', () => done(null)));
    try { await invoke('open_region_selector'); } catch (e) { status('Could not open selector: ' + e); done(null); }
  });
}
// Returns { stream, crop } or null if the user cancelled.
async function acquire() {
  let crop = null;
  if (st.area === 'area') { crop = await pickRegion(); if (!crop) return null; await sleep(250); }
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: $('sys').checked });
    return { stream, crop };
  } catch (e) { if (cancelled(e)) return null; throw e; }
}
const makeVideo = async stream => {
  const v = document.createElement('video'); v.srcObject = stream; v.muted = true;
  await v.play(); if (!v.videoWidth) await new Promise(r => v.onloadedmetadata = r); return v;
};
function cropRect(v, crop) {
  const W = v.videoWidth, H = v.videoHeight;
  if (!crop) return { sx: 0, sy: 0, sw: W, sh: H };
  const [fx, fy, fw, fh] = crop;
  const sx = Math.max(0, Math.round(fx * W)), sy = Math.max(0, Math.round(fy * H));
  return { sx, sy, sw: Math.max(2, Math.min(W - sx, Math.round(fw * W))), sh: Math.max(2, Math.min(H - sy, Math.round(fh * H))) };
}

function show(blob, type, name) {
  last = { blob, name };
  const url = URL.createObjectURL(blob), stage = $('stage');
  stage.querySelectorAll('img,video.play,#empty').forEach(n => n.remove());
  const el = document.createElement(type === 'image' ? 'img' : 'video');
  if (type === 'video') { el.controls = true; el.className = 'play'; }
  el.src = url; stage.prepend(el);
  $('dl').disabled = false; $('copy').disabled = type !== 'image';
}

// ---- screenshot ----
$('shot').onclick = async () => {
  try {
    const a = await acquire(); if (!a) return;
    const v = await makeVideo(a.stream); await sleep(250);
    const r = cropRect(v, a.crop);
    const c = document.createElement('canvas'); c.width = r.sw; c.height = r.sh;
    c.getContext('2d').drawImage(v, r.sx, r.sy, r.sw, r.sh, 0, 0, r.sw, r.sh);
    a.stream.getTracks().forEach(t => t.stop());
    c.toBlob(b => { show(b, 'image', `podrec-screenshot-${stamp()}.png`); status('Screenshot captured.'); setMode('full'); }, 'image/png');
  } catch (e) { fail('Screenshot failed: ' + (e.message || e)); }
};

// ---- recording ----
const MP4 = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'];
const WEBM = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
const supported = m => MediaRecorder.isTypeSupported(m);
function pickMime() {
  if ($('fmt').value === 'mp4') {
    const m = MP4.find(supported); if (m) return m;
    status('MP4 recording isn\'t supported by this system webview — using WebM.');
  }
  return WEBM.find(supported);
}

$('rec').onclick = async () => {
  try {
    let v, crop = null;
    if (canScreen) {
      const a = await acquire(); if (!a) return;
      screenStream = a.stream; crop = a.crop; v = await makeVideo(screenStream);
    } else {
      if (!camStream) { await $('camOn').onclick(); if (!camStream) return; }
      v = $('cam'); if (!v.videoWidth) await new Promise(r => v.onloadedmetadata = r);
    }
    const r = cropRect(v, crop), cw = r.sw & ~1, ch = r.sh & ~1;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    const g = c.getContext('2d'), cv = $('cam'), d = Math.round(ch * 0.22), m = Math.round(ch * 0.03);
    drawTimer = setInterval(() => {
      g.drawImage(v, r.sx, r.sy, cw, ch, 0, 0, cw, ch);
      if (canScreen && camStream && cv.videoWidth) { // webcam bubble, bottom-left
        const s = Math.min(cv.videoWidth, cv.videoHeight), x = m, y = ch - d - m;
        g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.clip();
        g.translate(x + d, y); g.scale(-1, 1);
        g.drawImage(cv, (cv.videoWidth - s) / 2, (cv.videoHeight - s) / 2, s, s, 0, 0, d, d); g.restore();
      }
    }, 33);

    const ac = new AudioContext(), dest = ac.createMediaStreamDestination(); let hasAudio = false;
    if (st.mic) {
      try { micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        ac.createMediaStreamSource(micStream).connect(dest); hasAudio = true; } catch { status('Mic unavailable.'); }
    }
    if (screenStream?.getAudioTracks().length) { ac.createMediaStreamSource(new MediaStream(screenStream.getAudioTracks())).connect(dest); hasAudio = true; }

    const out = c.captureStream(30);
    if (hasAudio) dest.stream.getAudioTracks().forEach(t => out.addTrack(t));
    const mime = pickMime();
    recorder = new MediaRecorder(out, { mimeType: mime, videoBitsPerSecond: 8_000_000 }); chunks = [];
    recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      clearInterval(drawTimer); clearInterval(tick); ac.close();
      screenStream?.getTracks().forEach(t => t.stop()); micStream?.getTracks().forEach(t => t.stop());
      const ext = mime.includes('mp4') ? 'mp4' : 'webm';
      show(new Blob(chunks, { type: mime.split(';')[0] }), 'video', `podrec-${stamp()}.${ext}`);
      document.body.classList.remove('recording'); $('timer').textContent = '00:00';
      invoke('set_recording', { v: false }); status(`Recording ready (${ext.toUpperCase()}) — play it, then download.`);
      setMode('full');
    };
    screenStream?.getVideoTracks()[0].addEventListener('ended', stopRec);
    recorder.start(1000); startT = Date.now(); pausedAcc = 0;
    tick = setInterval(() => {
      const s = Math.floor(((recorder.state === 'paused' ? pauseT : Date.now()) - startT - pausedAcc) / 1000);
      $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 250);
    document.body.classList.add('recording'); invoke('set_recording', { v: true });
    status('Recording… press Shift+Ctrl+X or Stop to finish.');
  } catch (e) { clearInterval(drawTimer); fail('Could not start: ' + (e.message || e)); }
};

$('pause').onclick = () => {
  if (recorder.state === 'recording') { recorder.pause(); pauseT = Date.now(); $('pause').textContent = '▶ Resume'; }
  else { recorder.resume(); pausedAcc += Date.now() - pauseT; $('pause').textContent = '⏸ Pause'; }
};
$('stop').onclick = () => stopRec();
function stopRec() { if (recorder && recorder.state !== 'inactive') { recorder.stop(); $('pause').textContent = '⏸ Pause'; } }

// ---- save / copy ----
$('dl').onclick = async () => {
  if (!last) return;
  const { blob, name } = last;
  try {
    if (T.dialog && T.fs && !isMobile) { // native "Save as" on desktop
      const ext = name.split('.').pop();
      const path = await T.dialog.save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
      if (!path) return;
      await T.fs.writeFile(path, new Uint8Array(await blob.arrayBuffer()));
      return status('Saved to ' + path);
    }
    const file = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
  } catch (e) { status('Save failed: ' + (e.message || e)); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
};
$('copy').onclick = async () => {
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': last.blob })]); status('Copied to clipboard.'); }
  catch { status('Copy failed — use Download.'); }
};
