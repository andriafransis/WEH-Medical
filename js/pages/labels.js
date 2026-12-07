import { t, esc, $, nm, num, qrDataUrl, equipUrl, fetchAll, sb, ICON, HOSPITAL, state } from '../lib.js';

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

export async function render(view, _a, ctx) {
  ctx.setTitle(t('print_labels'));
  const ecns = JSON.parse(sessionStorage.getItem('neh.labels') || '[]');
  if (!ecns.length) { view.innerHTML = `<div class="empty"><p>${esc(t('no_labels'))}</p><a class="btn" href="#/equipment">${esc(t('back_to_list'))}</a></div>`; return; }
  const rows = [];
  for (let i = 0; i < ecns.length; i += 200) {
    const part = await fetchAll(() => sb.from('v_equipment')
      .select('ecn,name,serial_number,model,branch_code,branch_name_ar,branch_name_en,floor_code,floor_name_ar,floor_name_en,room_name,department_name_ar,department_name_en,location')
      .in('ecn', ecns.slice(i, i + 200)).order('ecn'));
    rows.push(...part);
  }
  if (!ctx.isCurrent()) return;
  const opt = JSON.parse(localStorage.getItem('weh.labelOpt') || '{"size":"m","bars":true,"place":true}');
  view.innerHTML = `
    <div class="page-head no-print"><div><h1>${esc(t('print_labels'))}</h1><p class="muted">${esc(t('labels_sub', { n: num(rows.length) }))}</p></div>
      <div class="row gap-s wrap">
        <label class="field sm inline"><span>${esc(t('label_size'))}</span>
          <select id="sz"><option value="m">70 × 40 mm</option><option value="s">50 × 30 mm</option><option value="l">100 × 50 mm</option></select></label>
        <label class="check sm"><input type="checkbox" id="optPlace" ${opt.place ? 'checked' : ''}><span>${esc(t('label_place'))}</span></label>
        <label class="check sm"><input type="checkbox" id="optBars" ${opt.bars ? 'checked' : ''}><span>${esc(t('label_bars'))}</span></label>
        <button class="btn primary" id="printBtn">${ICON.print}<span>${esc(t('print'))}</span></button></div></div>
    <p class="hint no-print">${esc(t('labels_hint'))}</p>
    <div class="labels" id="labels"><div class="loading"><span class="spinner"></span></div></div>`;
  const html = [];
  for (const r of rows) {
    const q = await qrDataUrl(equipUrl(r.ecn), 300).catch(() => '');
    const place = [r.branch_code, r.floor_code ? nm({ name_ar: r.floor_name_ar, name_en: r.floor_name_en }) : '', r.room_name || ''].filter(Boolean).join(' · ');
    html.push(`<div class="label">
      <img class="lqr" src="${q}" alt="">
      <div class="lt">
        <small class="lh">${esc(HOSPITAL.name_en)}</small>
        <b class="lname">${esc(r.name)}${r.model ? ` <span class="lmodel">${esc(r.model)}</span>` : ''}</b>
        <span class="lecn">${esc(r.ecn)}</span>
        <small class="lplace">${esc(place || nm({ name_ar: r.branch_name_ar, name_en: r.branch_name_en }))}</small>
        ${r.serial_number ? `<small class="lsn" dir="ltr">S/N ${esc(r.serial_number)}</small>` : ''}
        <div class="lbars">${code128Svg(r.ecn)}</div>
      </div></div>`);
  }
  if (!ctx.isCurrent()) return;
  $('#labels').innerHTML = html.join('');
  const apply = () => {
    const o = { size: $('#sz').value, bars: $('#optBars').checked, place: $('#optPlace').checked };
    localStorage.setItem('weh.labelOpt', JSON.stringify(o));
    $('#labels').className = `labels ${o.size} ${o.bars ? '' : 'nobars'} ${o.place ? '' : 'noplace'}`;
  };
  $('#sz').value = opt.size; apply();
  $('#sz').onchange = apply; $('#optBars').onchange = apply; $('#optPlace').onchange = apply;
  $('#printBtn').onclick = () => window.print();
}
