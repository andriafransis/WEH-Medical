import { t, esc, $, nm, num, qrDataUrl, equipUrl, fetchAll, sb, ICON, HOSPITAL, state, statusLabel, isManager } from '../lib.js';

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
export const DEFAULT_LABEL = { w: 70, h: 40, qr: true, bars: true, titles: false, font: 1, border: true, mode: 'a4',
  fields: ['hospital', 'name', 'model', 'ecn', 'place', 'serial'] };
export const labelCfg = () => ({ ...DEFAULT_LABEL, ...(state.labelCfg || {}) });

const dmy = (d) => d ? new Date(d).toLocaleDateString('en-GB') : '';
function fieldValue(f, r) {
  switch (f) {
    case 'hospital': return HOSPITAL.name_en;
    case 'name': return r.name;
    case 'model': return r.model;
    case 'manufacturer': return r.manufacturer;
    case 'ecn': return r.ecn;
    case 'place': return [r.branch_code, r.floor_code ? nm({ name_ar: r.floor_name_ar, name_en: r.floor_name_en }) : '', r.room_name || ''].filter(Boolean).join(' · ');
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

export function labelHtml(r, cfg, qr) {
  const base = Math.max(5, Math.min(12, cfg.h / 40 * 7)) * (cfg.font || 1); // pt
  const qrMm = cfg.qr ? Math.max(10, Math.min(cfg.h - 5, cfg.w * 0.45)) : 0;
  const lines = cfg.fields.map((f) => {
    const v = fieldValue(f, r); if (!v) return '';
    const title = cfg.titles && SHORT[f] ? `<i>${esc(SHORT[f] === 'S/N' ? 'S/N' : t(SHORT[f]))}:</i> ` : (f === 'serial' ? 'S/N ' : '');
    const size = f === 'ecn' ? base * 1.35 : f === 'name' ? base * 1.15 : f === 'hospital' ? base * .85 : base * .9;
    const cls = f === 'ecn' ? 'lecn' : f === 'name' ? 'lname' : 'lfield';
    return `<span class="${cls}" style="font-size:${size.toFixed(1)}pt" ${['ecn', 'serial', 'legacy_code'].includes(f) ? 'dir="ltr"' : ''}>${title}${esc(v)}</span>`;
  }).join('');
  return `<div class="label ${cfg.border ? '' : 'noborder'}" style="width:${cfg.w}mm;height:${cfg.h}mm">
    ${cfg.qr ? `<img class="lqr" src="${qr}" alt="" style="width:${qrMm}mm;height:${qrMm}mm">` : ''}
    <div class="lt">${lines}${cfg.bars ? `<div class="lbars" style="height:${Math.max(4, Math.min(12, cfg.h * .16)).toFixed(1)}mm">${code128Svg(r.ecn)}</div>` : ''}</div></div>`;
}

// page size for printing: one label per page on label printers, or a sheet of labels on A4
export function applyPrintPage(cfg) {
  let st = document.getElementById('labelPage');
  if (!st) { st = document.createElement('style'); st.id = 'labelPage'; document.head.appendChild(st); }
  st.textContent = cfg.mode === 'roll'
    ? `@media print { @page { size: ${cfg.w}mm ${cfg.h}mm; margin: 0; } .labels { gap: 0 !important; display: block !important; } .label { page-break-after: always; break-after: page; border: none !important; border-radius: 0 !important; } }`
    : `@media print { @page { size: A4; margin: 8mm; } }`;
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
  for (const r of rows) html.push(labelHtml(r, cfg, cfg.qr ? await qrDataUrl(equipUrl(r.ecn), 300).catch(() => '') : ''));
  if (!ctx.isCurrent()) return;
  $('#labels').innerHTML = html.join('');
  applyPrintPage(cfg);
  $('#printBtn').onclick = () => window.print();
}
