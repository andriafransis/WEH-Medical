import { t, esc, $, ICON, toast, sb, canAdd, modal, track, mySections, sectionLabel } from '../lib.js';

import { startScanner } from '../scanner.js';
let stopper = null;
export function stopScan() { if (stopper) { try { stopper(); } catch {} stopper = null; } }

function ecnFrom(text) {
  const s = String(text || '').trim();
  const m = s.match(/#\/e\/([^/?#\s]+)/);
  if (m) return decodeURIComponent(m[1]);
  if (/^[A-Z0-9]{1,10}[-/_.](?:[A-Z]{2,5}[-/_.])?[A-Z]{2,5}[-/_.]\d+$/i.test(s)) return s.toUpperCase();
  return null;
}

// any scanned code: our label (ECN) → open the device; a manufacturer barcode/QR → open the device
// that has this serial, or offer to register a new device with it
export async function handleCode(raw, msgEl) {
  const ecn = ecnFrom(raw);
  if (ecn) { track('scan', { code: ecn, result: 'device' }); location.hash = '#/e/' + encodeURIComponent(ecn); return true; }
  const serial = String(raw).trim().slice(0, 80);
  const { data } = await sb.from('equipment').select('ecn').or(`serial_number.ilike.${serial.replace(/[,()]/g, ' ')},legacy_code.ilike.${serial.replace(/[,()]/g, ' ')}`).limit(1);
  if (data && data.length) { track('scan', { code: serial, result: 'serial', ecn: data[0].ecn }); location.hash = '#/e/' + encodeURIComponent(data[0].ecn); return true; }
  track('scan', { code: serial, result: 'unknown' });
  if (msgEl) {
    msgEl.innerHTML = `${esc(t('scan_unknown'))} <b dir="ltr">${esc(serial)}</b>`;
    if (canAdd()) msgEl.insertAdjacentHTML('afterend', mySections().map((x) => `<a class="btn ${x === mySections()[0] ? 'primary' : ''} block" href="#/equipment/new?sec=${x}&serial=${encodeURIComponent(serial)}">${ICON.plus}<span>${esc(t('register_with_serial'))}${mySections().length > 1 ? ' · ' + esc(sectionLabel(x)) : ''}</span></a>`).join(''));
  }
  return false;
}

export async function scanModal() {
  const m = modal(t('scan_qr'), `<div class="scan-box"><video playsinline muted></video><div class="scan-frame" aria-hidden="true"></div></div>
    <p class="muted" data-msg>${esc(t('scan_any_hint'))}</p>`);
  let stop = null;
  const closeAll = () => { try { stop && stop(); } catch {} };
  m.el.addEventListener('click', (ev) => { if (ev.target === m.el || ev.target.closest('[data-close]')) closeAll(); }, true);
  window.addEventListener('hashchange', () => { closeAll(); m.close(); }, { once: true });
  try {
    stop = await startScanner(m.el.querySelector('video'), (txt) => { if (navigator.vibrate) navigator.vibrate(60); handleCode(txt, m.el.querySelector('[data-msg]')); return true; });
  } catch { m.el.querySelector('[data-msg]').textContent = t('camera_failed'); }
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
  $('#manual').onsubmit = (e) => { e.preventDefault(); const v = e.target.ecn.value.trim(); if (v) { stopScan(); handleCode(v, $('#scanMsg')); } };
  stopScan();
  try {
    const video = $('#cam');
    stopper = await startScanner(video, (txt) => {
      if (!ctx.isCurrent()) return true;
      if (navigator.vibrate) navigator.vibrate(80);
      handleCode(txt, $('#scanMsg'));
      return true;
    });
    if (!ctx.isCurrent()) return stopScan();
    $('#scanMsg').textContent = t('scan_point');
  } catch (e) {
    stopScan();
    $('#scanMsg').textContent = t('camera_failed');
    if (e && e.name !== 'NotAllowedError') toast(e.message || String(e), 'err');
  }
}
