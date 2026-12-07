import { t, esc, $, ICON, toast } from '../lib.js';

let stream = null;
export function stopScan() { if (stream) { stream.getTracks().forEach((x) => x.stop()); stream = null; } }

function ecnFrom(text) {
  const s = String(text || '').trim();
  const m = s.match(/#\/e\/([^/?#\s]+)/);
  if (m) return decodeURIComponent(m[1]);
  if (/^[A-Z0-9]{1,10}[-/_.][A-Z]{2,5}[-/_.]\d+$/i.test(s)) return s.toUpperCase();
  return null;
}

export async function render(view, _a, ctx) {
  ctx.setTitle(t('scan_qr'));
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('scan_qr'))}</h1><p class="muted">${esc(t('scan_sub'))}</p></div></div>
    <div class="panel scan-panel">
      <div class="scan-box"><video id="cam" playsinline muted></video><div class="scan-frame" aria-hidden="true"></div></div>
      <p class="muted" id="scanMsg">${esc(t('scan_starting'))}</p>
      <form class="row gap-s" id="manual"><input class="input" name="ecn" placeholder="WEH-TH-0001" dir="ltr" aria-label="${esc(t('ecn'))}">
        <button class="btn primary">${ICON.search}<span>${esc(t('open'))}</span></button></form>
    </div>`;
  $('#manual').onsubmit = (e) => { e.preventDefault(); const v = e.target.ecn.value.trim().toUpperCase(); if (v) { stopScan(); location.hash = '#/e/' + encodeURIComponent(v); } };
  stopScan();
  try {
    const jsQR = (await import('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm')).default;
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!ctx.isCurrent()) return stopScan();
    const video = $('#cam'); video.srcObject = stream; await video.play();
    $('#scanMsg').textContent = t('scan_point');
    const canvas = document.createElement('canvas'); const g = canvas.getContext('2d', { willReadFrequently: true });
    // Android/Chrome: native detector reads both the QR code and the barcode lines (Code 128)
    let detector = null;
    try { if ('BarcodeDetector' in window) { const f = await BarcodeDetector.getSupportedFormats(); if (f.includes('qr_code') || f.includes('code_128')) detector = new BarcodeDetector({ formats: f.filter((x) => ['qr_code', 'code_128'].includes(x)) }); } } catch { detector = null; }
    let busy = false;
    const found = (raw) => {
      const ecn = ecnFrom(raw);
      if (ecn) { stopScan(); if (navigator.vibrate) navigator.vibrate(80); location.hash = '#/e/' + encodeURIComponent(ecn); return true; }
      $('#scanMsg').textContent = t('scan_not_ours'); return false;
    };
    const tick = async () => {
      if (detector && !busy && video.readyState >= 2) {
        busy = true;
        try { const res = await detector.detect(video); for (const r of res) if (found(r.rawValue)) return; } catch { detector = null; }
        busy = false;
      }
      if (!stream || !ctx.isCurrent() || !document.body.contains(video)) return stopScan();
      if (!stream) return;
      if (video.readyState >= 2) {
        canvas.width = video.videoWidth; canvas.height = video.videoHeight;
        g.drawImage(video, 0, 0);
        const code = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
        if (code && found(code.data)) return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  } catch (e) {
    stopScan();
    $('#scanMsg').textContent = t('camera_failed');
    if (e && e.name !== 'NotAllowedError') toast(e.message || String(e), 'err');
  }
}
