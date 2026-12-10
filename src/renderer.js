const $ = id => document.getElementById(id);
const T = window.__TAURI__ || {};
const invoke = (cmd, args) => (T.core ? T.core.invoke(cmd, args) : Promise.resolve());
const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
const canScreen = !isMobile && !!navigator.mediaDevices?.getDisplayMedia;

let camStream, micStream, screenStream, recorder, chunks = [], drawTimer, tick, startT, pausedAcc = 0, pauseT, last = null;
const status = t => $('status').textContent = t;
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

if (!canScreen) {
  $('shot').disabled = true; $('sysLbl').style.display = 'none'; $('keyHint').style.display = 'none';
  $('rec').textContent = '⏺ Record camera';
  $('empty').textContent = 'Screen capture isn\'t available on this device — camera + mic recording only.';
}
T.event?.listen('stop-recording', () => stopRec());
if (isMobile) { $('desk').style.display = 'none'; $('keyHint').style.display = 'none'; } // no shortcut / window controls on Android
$('hide').onclick = () => invoke('hide_window');
$('quit').onclick = () => invoke('quit');
$('pin').onchange = e => invoke('set_pin', { v: e.target.checked });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !isMobile) invoke('hide_window'); });

async function enableCam() {
  camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
  $('cam').srcObject = camStream; $('cam').style.display = 'block';
}
$('camOn').onchange = async e => {
  if (e.target.checked) { try { await enableCam(); } catch { e.target.checked = false; status('Camera unavailable / permission denied.'); } }
  else { camStream?.getTracks().forEach(t => t.stop()); camStream = null; $('cam').style.display = 'none'; }
};

const makeVideo = async stream => {
  const v = document.createElement('video'); v.srcObject = stream; v.muted = true;
  await v.play(); if (!v.videoWidth) await new Promise(r => v.onloadedmetadata = r); return v;
};

function show(blob, type, name) {
  last = { blob, name };
  const url = URL.createObjectURL(blob), stage = $('stage');
  stage.querySelectorAll('img,video.play,#empty').forEach(n => n.remove());
  const el = document.createElement(type === 'image' ? 'img' : 'video');
  if (type === 'video') { el.controls = true; el.className = 'play'; }
  el.src = url; stage.prepend(el);
  $('dl').disabled = false; $('copy').disabled = type !== 'image';
}

$('shot').onclick = async () => {
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true }); const v = await makeVideo(s);
    await new Promise(r => setTimeout(r, 200));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0); s.getTracks().forEach(t => t.stop());
    c.toBlob(b => { show(b, 'image', `podrec-screenshot-${stamp()}.png`); status('Screenshot captured.'); }, 'image/png');
  } catch (e) { status('Screenshot failed: ' + (e.message || e)); }
};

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
    let v;
    if (canScreen) {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: $('sys').checked });
      v = await makeVideo(screenStream);
    } else {
      if (!camStream) { $('camOn').checked = true; await enableCam(); }
      v = $('cam'); if (!v.videoWidth) await new Promise(r => v.onloadedmetadata = r);
    }
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const g = c.getContext('2d'), cv = $('cam'), d = Math.round(c.height * 0.22), m = Math.round(c.height * 0.03);
    drawTimer = setInterval(() => {
      g.drawImage(v, 0, 0, c.width, c.height);
      if (canScreen && camStream && cv.videoWidth) { // webcam bubble, bottom-left
        const s = Math.min(cv.videoWidth, cv.videoHeight), x = m, y = c.height - d - m;
        g.save(); g.beginPath(); g.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); g.clip();
        g.translate(x + d, y); g.scale(-1, 1);
        g.drawImage(cv, (cv.videoWidth - s) / 2, (cv.videoHeight - s) / 2, s, s, 0, 0, d, d); g.restore();
      }
    }, 33);

    const ac = new AudioContext(), dest = ac.createMediaStreamDestination(); let hasAudio = false;
    if ($('mic').checked) {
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
      setUI(false); invoke('set_recording', { v: false }); status(`Recording ready (${ext.toUpperCase()}) — play it, then download.`);
    };
    screenStream?.getVideoTracks()[0].addEventListener('ended', stopRec);
    recorder.start(1000); startT = Date.now(); pausedAcc = 0;
    tick = setInterval(() => {
      const s = Math.floor(((recorder.state === 'paused' ? pauseT : Date.now()) - startT - pausedAcc) / 1000);
      $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    }, 250);
    setUI(true); invoke('set_recording', { v: true }); status('Recording… press Shift+Ctrl+X or Stop to finish.');
  } catch (e) { clearInterval(drawTimer); status('Could not start: ' + (e.message || e)); }
};

$('pause').onclick = () => {
  if (recorder.state === 'recording') { recorder.pause(); pauseT = Date.now(); $('pause').textContent = '▶ Resume'; }
  else { recorder.resume(); pausedAcc += Date.now() - pauseT; $('pause').textContent = '⏸ Pause'; }
};
$('stop').onclick = stopRec;
function stopRec() { if (recorder && recorder.state !== 'inactive') recorder.stop(); }
function setUI(on) {
  $('rec').disabled = on; $('shot').disabled = on || !canScreen;
  $('pause').disabled = $('stop').disabled = !on; $('pause').textContent = '⏸ Pause';
  if (!on) $('timer').textContent = '00:00';
}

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
