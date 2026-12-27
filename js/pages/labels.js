import { t, esc, $, nm, num, qrDataUrl, equipUrl, fetchAll, sb, ICON, HOSPITAL, state, statusLabel, isManager, QR, track } from '../lib.js';

// ---- Code 128 (set B) barcode as SVG: readable by any barcode gun / scanner app ----
const C128 = ['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412','211214','211232','2331112'];
export function code128Svg(text, height = 40) {
  const s = String(text).replace(/[^\x20-\x7E]/g, '');
  const codes = [104]; // Start B
  for (const ch of s) codes.push(ch.charCodeAt(0) - 32);
  let sum = 104; codes.slice(1).forEach((c, i) => { sum += c * (i + 1); });
  codes.push(sum % 103, 106); // checksum + Stop
  let x = 10, bars = '';
  for (const c of codes) {
    const p = C128[c];
    for (let i = 0; i < p.length; i++) { const w = +p[i]; if (i % 2 === 0) bars += `<rect x="${x}" y="0" width="${w}" height="${height}"/>`; x += w; }
  }
  const width = x + 10;
  return `<svg class="bc" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${esc(s)}" xmlns="http://www.w3.org/2000/svg"><g fill="#000">${bars}</g></svg>`;
}

// ---- label layout (set by the administrator in "Label settings") ----
export const LABEL_FIELDS = ['hospital', 'name', 'model', 'manufacturer', 'ecn', 'place', 'department', 'category', 'serial', 'legacy_code', 'installation_date', 'warranty_expiry', 'print_date'];
// default = Zebra roll 50 × 25 mm (2.5 × 5 cm): QR + name + ECN + place, big and bold
export const DEFAULT_LABEL = { w: 50, h: 25, qr: true, bars: false, titles: false, font: 1, border: false, mode: 'roll',
  fields: ['name', 'ecn', 'place'] };
export const ZEBRA_50x25 = { ...DEFAULT_LABEL };
export const labelCfg = () => ({ ...DEFAULT_LABEL, ...(state.labelCfg || {}) });

const dmy = (d) => d ? new Date(d).toLocaleDateString('en-GB') : '';
function fieldValue(f, r) {
  switch (f) {
    case 'hospital': return HOSPITAL.name_en;
    case 'name': return r.name;
    case 'model': return r.model;
    case 'manufacturer': return r.manufacturer;
    case 'ecn': return r.ecn;
    case 'place': return [r.branch_code, r.floor_code, r.room_name || ''].filter(Boolean).join(' · ');
    case 'department': return r.department_name_ar ? nm({ name_ar: r.department_name_ar, name_en: r.department_name_en }) : '';
    case 'category': return r.category_name_ar ? nm({ name_ar: r.category_name_ar, name_en: r.category_name_en }) : '';
    case 'serial': return r.serial_number;
    case 'legacy_code': return r.legacy_code;
    case 'installation_date': return dmy(r.installation_date);
    case 'warranty_expiry': return dmy(r.warranty_expiry);
    case 'print_date': return dmy(new Date());
  }
  return '';
}
const SHORT = { serial: 'S/N', installation_date: 'lbl_inst', warranty_expiry: 'lbl_warr', print_date: 'lbl_printed', legacy_code: 'lbl_old', department: 'department', category: 'category', manufacturer: 'manufacturer', model: 'model', place: 'place' };

// One stylesheet for the preview and for printing: pure black, bold, crisp (thermal printers have no grey)
export const LABEL_CSS = `
.wlabel{display:flex;align-items:center;gap:1.3mm;box-sizing:border-box;padding:1.2mm 1.6mm;background:#fff;color:#000;overflow:hidden;
  font-family:Arial,"Segoe UI",Tahoma,sans-serif;direction:ltr;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.wlabel.bordered{border:.35mm solid #000;border-radius:1.2mm}
.wlabel.bordered.roll{border:0;position:relative;padding:1.9mm 2.2mm}
.wlabel.bordered.roll::after{content:'';position:absolute;inset:.7mm;border:.35mm solid #000;border-radius:1.2mm;pointer-events:none}
.wlabel .q{flex:none;display:block;background:#fff}
.wlabel .q svg{width:100%;height:100%;display:block;shape-rendering:crispEdges}
.wlabel .tx{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:center;gap:.5mm;line-height:1.1}
.wlabel .f{display:block;white-space:nowrap;overflow:hidden;font-weight:700;color:#000;unicode-bidi:plaintext;text-align:start}
.wlabel .f i{font-style:normal;font-weight:400}
.wlabel .nm{font-weight:800;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.wlabel .ecn{border:0;padding:0;background:none;border-radius:0;color:#000;font-size:inherit;line-height:inherit;display:block;font-family:"Arial Black",Arial,sans-serif;font-weight:900;letter-spacing:.15mm;direction:ltr;text-align:left;unicode-bidi:normal}
.wlabel .bars{flex:none;width:100%}
.wlabel .bars svg{display:block;width:100%;height:100%;shape-rendering:crispEdges}`;
(function injectCss() { if (document.getElementById('wlabelCss')) return; const st = document.createElement('style'); st.id = 'wlabelCss'; st.textContent = LABEL_CSS; document.head.appendChild(st); })();

export function labelHtml(r, cfg, qrSvg) {
  const pad = cfg.border && cfg.mode === 'roll' ? 1.9 : 1.2;   // the inner frame on a roll needs a little room
  const base = Math.max(6, Math.min(13, cfg.h * 0.27)) * (cfg.font || 1); // pt — 25 mm → 6.75 pt
  const qrMm = cfg.qr ? Math.max(10, Math.min(cfg.h - pad * 2, cfg.w * 0.46)) : 0;
  const lines = cfg.fields.map((f) => {
    const v = fieldValue(f, r); if (!v) return '';
    const title = cfg.titles && SHORT[f] ? `<i>${esc(SHORT[f] === 'S/N' ? 'S/N' : t(SHORT[f]))}: </i>` : (f === 'serial' ? '<i>S/N </i>' : '');
    const size = f === 'ecn' ? base * 1.38 : f === 'name' ? base * 1.18 : f === 'hospital' ? base * .85 : base;
    const cls = f === 'ecn' ? 'f ecn' : f === 'name' ? 'f nm' : 'f';
    return `<span class="${cls}" data-fit style="font-size:${size.toFixed(2)}pt">${title}${esc(v)}</span>`;
  }).join('');
  const barsH = Math.max(3.5, Math.min(12, cfg.h * 0.22));
  // on a roll the frame sits slightly inside the sticker, so a small feed shift never cuts it off
  return `<div class="wlabel ${cfg.border ? 'bordered' : ''} ${cfg.mode === 'roll' ? 'roll' : ''}" style="width:${cfg.w}mm;height:${cfg.h}mm">
    ${cfg.qr ? `<div class="q" style="width:${qrMm.toFixed(2)}mm;height:${qrMm.toFixed(2)}mm">${qrSvg || ''}</div>` : ''}
    <div class="tx">${lines}${cfg.bars ? `<div class="bars" style="height:${barsH.toFixed(2)}mm">${code128Svg(r.ecn)}</div>` : ''}</div></div>`;
}

// shrink any line that does not fit its label (down to 65 %), so nothing is cut off
export function fitLabels(root) {
  root.querySelectorAll('[data-fit]').forEach((el) => {
    const start = parseFloat(el.style.fontSize); let size = start;
    const over = () => el.classList.contains('nm') ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
    while (over() && size > start * 0.65) { size -= start * 0.05; el.style.fontSize = size.toFixed(2) + 'pt'; }
  });
}

// QR as a vector (SVG) with low error-correction = fewer, bigger squares → sharp on 203 dpi printers
export async function qrSvg(ecn) {
  const q = await QR();
  if (q.toString) return q.toString(equipUrl(ecn), { type: 'svg', margin: 0, errorCorrectionLevel: 'L', color: { dark: '#000000', light: '#ffffff' } });
  return `<img src="${await qrDataUrl(equipUrl(ecn), 300)}" alt="" style="width:100%;height:100%">`;
}

// Print ONLY the labels, in a hidden frame with the exact label page size (no page title, no browser header/footer)
export function printLabels(htmls, cfg) {
  const old = document.getElementById('labelFrame'); if (old) old.remove();
  const fr = document.createElement('iframe');
  fr.id = 'labelFrame'; fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const page = cfg.mode === 'roll'
    ? `@page{size:${cfg.w}mm ${cfg.h}mm;margin:0}.wlabel{page-break-after:always;break-after:page}.wlabel:last-child{page-break-after:auto;break-after:auto}`
    : `@page{size:A4;margin:6mm}body{display:flex;flex-wrap:wrap;gap:2mm;align-content:flex-start}`;
  const d = fr.contentDocument;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><title>WEH-MEMS labels</title><style>html,body{margin:0;padding:0;background:#fff}${LABEL_CSS}${page}</style></head><body>${htmls.join('')}</body></html>`);
  d.close();
  setTimeout(() => {
    fitLabels(d);
    fr.contentWindow.focus();
    fr.contentWindow.print();
    setTimeout(() => fr.remove(), 60000);
  }, 250);
}

export async function render(view, _a, ctx) {
  ctx.setTitle(t('print_labels'));
  const ecns = JSON.parse(sessionStorage.getItem('neh.labels') || '[]');
  if (!ecns.length) { view.innerHTML = `<div class="empty"><p>${esc(t('no_labels'))}</p><a class="btn" href="#/equipment">${esc(t('back_to_list'))}</a></div>`; return; }
  const rows = [];
  for (let i = 0; i < ecns.length; i += 200) {
    const part = await fetchAll(() => sb.from('v_equipment').select('*').in('ecn', ecns.slice(i, i + 200)).order('ecn'));
    rows.push(...part);
  }
  if (!ctx.isCurrent()) return;
  const cfg = labelCfg();
  view.innerHTML = `
    <div class="page-head no-print"><div><h1>${esc(t('print_labels'))}</h1>
      <p class="muted">${esc(t('labels_sub', { n: num(rows.length) }))} · ${cfg.w} × ${cfg.h} mm · ${esc(t(cfg.mode === 'roll' ? 'lbl_mode_roll' : 'lbl_mode_a4'))}</p></div>
      <div class="row gap-s wrap">
        ${isManager() ? `<a class="btn" href="#/admin/label">${ICON.edit}<span>${esc(t('nav_label'))}</span></a>` : ''}
        <button class="btn primary" id="printBtn">${ICON.print}<span>${esc(t('print'))}</span></button></div></div>
    <p class="hint no-print">${esc(t('labels_hint'))}</p>
    <div class="labels" id="labels"><div class="loading"><span class="spinner"></span></div></div>`;
  const html = [];
  for (const r of rows) html.push(labelHtml(r, cfg, cfg.qr ? await qrSvg(r.ecn).catch(() => '') : ''));
  if (!ctx.isCurrent()) return;
  $('#labels').innerHTML = html.join('');
  fitLabels($('#labels'));
  $('#printBtn').onclick = () => { track('print_labels', { count: rows.length, ecns: rows.slice(0, 30).map((r) => r.ecn), size: `${cfg.w}x${cfg.h}` }); printLabels(html, cfg); };
}
