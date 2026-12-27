// Camera scanner shared by the Scan page and the "scan serial" button.
// Order: the phone's built-in detector (Android/Chrome) → ZXing (iPhone too, QR + barcode lines) → jsQR (QR only).
const FORMATS = ['qr_code', 'code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'data_matrix', 'itf', 'codabar', 'pdf417'];

export async function startScanner(video, onText) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
  video.srcObject = stream; video.setAttribute('playsinline', ''); video.muted = true;
  await video.play();
  let stopped = false, zxControls = null;
  const stop = () => { stopped = true; try { zxControls && zxControls.stop(); } catch {} stream.getTracks().forEach((t) => t.stop()); };
  const hit = (txt) => { if (stopped || !txt) return; if (onText(String(txt)) !== false) stop(); };

  // 1) built-in detector
  try {
    if ('BarcodeDetector' in window) {
      const sup = await BarcodeDetector.getSupportedFormats();
      const det = new BarcodeDetector({ formats: FORMATS.filter((f) => sup.includes(f)) });
      const loop = async () => {
        if (stopped) return;
        try { const r = await det.detect(video); if (r.length) hit(r[0].rawValue); } catch {}
        if (!stopped) setTimeout(loop, 120);
      };
      loop();
      return stop;
    }
  } catch {}

  // 2) ZXing (works on iPhone, reads QR and barcode lines)
  try {
    const { BrowserMultiFormatReader } = await import('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm');
    const reader = new BrowserMultiFormatReader();
    zxControls = await reader.decodeFromVideoElement(video, (result) => { if (result) hit(result.getText()); });
    return stop;
  } catch {}

  // 3) jsQR fallback (QR only)
  const jsQR = (await import('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm')).default;
  const canvas = document.createElement('canvas'); const g = canvas.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      canvas.width = video.videoWidth; canvas.height = video.videoHeight; g.drawImage(video, 0, 0);
      const code = jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
      if (code) hit(code.data);
    }
    requestAnimationFrame(tick);
  };
  tick();
  return stop;
}
