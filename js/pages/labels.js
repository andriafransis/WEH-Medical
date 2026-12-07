import { t, esc, $, num, qrDataUrl, equipUrl, fetchAll, sb, ICON, HOSPITAL } from '../lib.js';

export async function render(view, _a, ctx) {
  ctx.setTitle(t('print_labels'));
  const ecns = JSON.parse(sessionStorage.getItem('neh.labels') || '[]');
  if (!ecns.length) { view.innerHTML = `<div class="empty"><p>${esc(t('no_labels'))}</p><a class="btn" href="#/equipment">${esc(t('back_to_list'))}</a></div>`; return; }
  const rows = [];
  for (let i = 0; i < ecns.length; i += 200) {
    const part = await fetchAll(() => sb.from('equipment').select('ecn,name,serial_number').in('ecn', ecns.slice(i, i + 200)).order('ecn'));
    rows.push(...part);
  }
  if (!ctx.isCurrent()) return;
  view.innerHTML = `
    <div class="page-head no-print"><div><h1>${esc(t('print_labels'))}</h1><p class="muted">${esc(t('labels_sub', { n: num(rows.length) }))}</p></div>
      <div class="row gap-s"><label class="field sm inline"><span>${esc(t('label_size'))}</span>
        <select id="sz"><option value="m">70 × 40 mm</option><option value="s">50 × 30 mm</option><option value="l">100 × 50 mm</option></select></label>
        <button class="btn primary" onclick="window.print()">${ICON.print}<span>${esc(t('print'))}</span></button></div></div>
    <div class="labels m" id="labels"><div class="loading"><span class="spinner"></span></div></div>`;
  const html = [];
  for (const r of rows) {
    const q = await qrDataUrl(equipUrl(r.ecn), 300).catch(() => '');
    html.push(`<div class="label"><img src="${q}" alt=""><div class="lt">
      <small>${esc(HOSPITAL.name_en)}</small><b class="lname">${esc(r.name)}</b><span class="lecn">${esc(r.ecn)}</span>
      ${r.serial_number ? `<small dir="ltr">S/N ${esc(r.serial_number)}</small>` : ''}</div></div>`);
  }
  if (!ctx.isCurrent()) return;
  $('#labels').innerHTML = html.join('');
  $('#sz').onchange = (e) => { $('#labels').className = 'labels ' + e.target.value; };
}
