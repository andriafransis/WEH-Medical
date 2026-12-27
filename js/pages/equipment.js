import { sb, state, t, esc, $, $$, nm, options, statusOptions, statusChip, statusLabel, fmtDate, num, fetchAll,
  visibleBranches, deptById, catById, branchById, canAdd, ICON, XLSX, fail, floorsOf, placeText, track, curSection, sectionSwitch, bindSectionSwitch, catsOf } from '../lib.js';

const PAGE = window.innerWidth <= 820 ? 20 : 50;
const CACHE = 'neh.equipCache';

export async function loadEquipment({ includeArchived = false } = {}) {
  try {
    const rows = await fetchAll(() => {
      let q = sb.from('v_equipment').select('*').order('ecn');
      if (!includeArchived) q = q.eq('is_archived', false);
      return q;
    });
    if (!includeArchived) { try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), rows })); } catch {} }
    return { rows, cached: false };
  } catch (e) {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
    if (c && !navigator.onLine) return { rows: c.rows, cached: c.at };
    throw e;
  }
}

export function matches(r, q) {
  if (!q) return true;
  const s = q.toLowerCase();
  return [r.ecn, r.name, r.serial_number, r.manufacturer, r.model, r.branch_code, r.branch_name_ar, r.branch_name_en,
    r.department_name_ar, r.department_name_en, r.legacy_code, r.location, r.room_name, r.floor_code, r.floor_name_ar, r.room_type_name_ar, r.room_type_name_en,
    r.hostname, r.ip_address, r.mac_address, r.user_name]
    .some((v) => v && String(v).toLowerCase().includes(s));
}

export async function render(view, _args, ctx) {
  ctx.setTitle(t('nav_equipment'));
  const sec = curSection();
  const qs = new URLSearchParams((location.hash.split('?')[1]) || '');
  const f = {
    q: qs.get('q') || '', branch: qs.get('branch') || '', dept: '', cat: '', manu: '', status: qs.get('status') || '',
    floor: '', rtype: '', room: qs.get('room') || '',
    from: '', to: '', archived: qs.get('archived') === '1',
  };
  let page = 0;

  view.innerHTML = `
    <div class="page-head">
      <div><h1>${esc(t(sec === 'it' ? 'inventory_it' : 'inventory'))}</h1><p class="muted" id="countLine"></p></div>
      <div class="row gap-s wrap">
        <button class="btn primary" id="scanBtn">${ICON.qr}<span>${esc(t('scan_device_btn'))}</span></button>
        ${canAdd() ? `<a class="btn" href="#/equipment/new">${ICON.plus}<span>${esc(t('add_equipment'))}</span></a>` : ''}
        <button class="btn" id="exportBtn" data-need="export">${ICON.download}<span>${esc(t('export_excel'))}</span></button>
        <button class="btn" data-need="labels" id="labelsBtn">${ICON.qr}<span>${esc(t('print_labels'))}</span></button>
      </div>
    </div>
    ${sectionSwitch('eqSec')}
    <div class="panel filters">
      <div class="search-box">${ICON.search}<input id="q" type="search" placeholder="${esc(t('search_ph'))}" value="${esc(f.q)}" aria-label="${esc(t('search'))}"></div>
      <details class="more-filters" ${window.innerWidth > 820 || f.status || f.branch || f.room ? 'open' : ''}><summary>${esc(t('filters'))}</summary>
      <div class="filter-grid">
        <label class="field sm"><span>${esc(t('branch'))}</span><select id="fBranch">${options(visibleBranches(), f.branch, { empty: t('all') })}</select></label>
        <label class="field sm"><span>${esc(t('department'))}</span><select id="fDept"></select></label>
        <label class="field sm"><span>${esc(t('floor'))}</span><select id="fFloor"></select></label>
        <label class="field sm"><span>${esc(t('room_type'))}</span><select id="fRtype">${options(state.roomTypes, '', { empty: t('all') })}</select></label>
        <label class="field sm"><span>${esc(t('category'))}</span><select id="fCat">${options(catsOf(sec), f.cat, { empty: t('all') })}</select></label>
        <label class="field sm"><span>${esc(t('manufacturer'))}</span><select id="fManu"></select></label>
        <label class="field sm"><span>${esc(t('status'))}</span><select id="fStatus">${statusOptions(f.status, t('all'))}</select></label>
        <label class="field sm"><span>${esc(t('installed_from'))}</span><input type="date" id="fFrom"></label>
        <label class="field sm"><span>${esc(t('installed_to'))}</span><input type="date" id="fTo"></label>
        <label class="check sm"><input type="checkbox" id="fArch" ${f.archived ? 'checked' : ''}><span>${esc(t('show_archived'))}</span></label>
      </div></details>
    </div>
    <div id="offlineNote"></div>
    <div class="panel flush"><div class="table-wrap"><table class="table" id="tbl">
      <thead><tr><th>${esc(t('ecn'))}</th><th>${esc(t('equipment_name'))}</th><th class="hide-sm">${esc(t('manufacturer'))} / ${esc(t('model'))}</th>
      <th class="hide-sm">${esc(t('serial_number'))}</th><th>${esc(t('branch'))}</th><th class="hide-sm">${esc(t('place'))}</th><th>${esc(t('status'))}</th></tr></thead>
      <tbody></tbody></table></div>
      <div class="pager" id="pager"></div></div>`;

  let all = [];
  const load = async () => {
    $('#tbl tbody').innerHTML = `<tr><td colspan="7"><div class="loading"><span class="spinner"></span></div></td></tr>`;
    const res = await loadEquipment({ includeArchived: f.archived });
    if (!ctx.isCurrent()) return;
    all = res.rows.filter((r) => (r.section || 'medical') === sec);
    $('#offlineNote').innerHTML = res.cached ? `<div class="notice warn">${esc(t('offline_cached', { d: fmtDate(res.cached) }))}</div>` : '';
    const manus = [...new Set(all.map((r) => r.manufacturer).filter(Boolean))].sort();
    $('#fManu').innerHTML = options(manus.map((m) => ({ id: m })), f.manu, { empty: t('all'), label: (x) => x.id });
    fillDepts(); fillFloors(); draw();
  };
  const fillFloors = () => {
    const fl = f.branch ? floorsOf(f.branch) : [...new Map(state.floors.map((x) => [x.code, x])).values()].sort((a, b) => a.sort_order - b.sort_order);
    $('#fFloor').innerHTML = options(fl, f.floor, { empty: t('all'), value: (x) => f.branch ? x.id : 'code:' + x.code, label: (x) => f.branch ? `${x.code} · ${nm(x)}` : x.code });
  };
  const fillDepts = () => {
    const ds = state.departments.filter((d) => !f.branch || d.branch_id === f.branch);
    $('#fDept').innerHTML = options(ds, f.dept, { empty: t('all'), label: (d) => f.branch ? nm(d) : `${nm(d)} · ${branchById(d.branch_id)?.code || ''}` });
  };
  const filtered = () => all.filter((r) =>
    (!f.branch || r.branch_id === f.branch) && (!f.dept || r.department_id === f.dept) &&
    (!f.floor || (f.floor.startsWith('code:') ? r.floor_code === f.floor.slice(5) : r.floor_id === f.floor)) &&
    (!f.rtype || r.room_type_name_en === state.roomTypes.find((x) => x.id === f.rtype)?.name_en) && (!f.room || r.room_id === f.room) && (!f.cat || r.category_id === f.cat) &&
    (!f.manu || r.manufacturer === f.manu) && (!f.status || r.status === f.status) &&
    (!f.from || (r.installation_date && r.installation_date >= f.from)) && (!f.to || (r.installation_date && r.installation_date <= f.to)) &&
    (f.archived ? true : !r.is_archived) && matches(r, f.q));
  const draw = () => {
    const rows = filtered();
    const pages = Math.max(1, Math.ceil(rows.length / PAGE));
    page = Math.min(page, pages - 1);
    $('#countLine').textContent = t('showing_n_of', { n: num(rows.length), total: num(all.length) });
    const slice = rows.slice(page * PAGE, page * PAGE + PAGE);
    $('#tbl tbody').innerHTML = slice.length ? slice.map((r) => `
      <tr data-ecn="${esc(r.ecn)}" tabindex="0" class="${r.is_archived ? 'archived' : ''}">
        <td><a class="ecn" href="#/e/${encodeURIComponent(r.ecn)}">${esc(r.ecn)}</a></td>
        <td><b>${esc(r.name)}</b>${r.is_archived ? ` <span class="tag">${esc(t('archived'))}</span>` : ''}<div class="muted show-sm">${esc(r.manufacturer || '')} ${esc(r.model || '')}</div></td>
        <td class="hide-sm">${esc(r.manufacturer || '—')}<div class="muted">${esc(r.model || '')}</div></td>
        <td class="hide-sm mono">${esc(r.serial_number || '—')}</td>
        <td><span class="code">${esc(r.branch_code)}</span></td>
        <td class="hide-sm">${esc(placeText(r))}<div class="muted">${esc(nm({ name_ar: r.department_name_ar, name_en: r.department_name_en }))}</div></td>
        <td>${statusChip(r.status)}</td></tr>`).join('')
      : `<tr><td colspan="7"><div class="empty">${ICON.search}<p>${esc(t('no_results'))}</p></div></td></tr>`;
    $('#pager').innerHTML = pages > 1 ? `
      <button class="btn sm" ${page === 0 ? 'disabled' : ''} data-p="-1">${esc(t('prev'))}</button>
      <span>${num(page + 1)} / ${num(pages)}</span>
      <button class="btn sm" ${page >= pages - 1 ? 'disabled' : ''} data-p="1">${esc(t('next'))}</button>` : '';
    $$('#pager [data-p]').forEach((b) => b.onclick = () => { page += Number(b.dataset.p); draw(); view.scrollIntoView(); });
  };

  let deb;
  $('#q').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => { f.q = e.target.value.trim(); page = 0; draw(); }, 150); };
  $('#fBranch').onchange = (e) => { f.branch = e.target.value; f.dept = ''; f.floor = ''; fillDepts(); fillFloors(); page = 0; draw(); };
  $('#fFloor').onchange = (e) => { f.floor = e.target.value; page = 0; draw(); };
  $('#fRtype').onchange = (e) => { f.rtype = e.target.value; page = 0; draw(); };
  $('#fDept').onchange = (e) => { f.dept = e.target.value; page = 0; draw(); };
  $('#fCat').onchange = (e) => { f.cat = e.target.value; page = 0; draw(); };
  $('#fManu').onchange = (e) => { f.manu = e.target.value; page = 0; draw(); };
  $('#fStatus').onchange = (e) => { f.status = e.target.value; page = 0; draw(); };
  $('#fFrom').onchange = (e) => { f.from = e.target.value; page = 0; draw(); };
  $('#fTo').onchange = (e) => { f.to = e.target.value; page = 0; draw(); };
  $('#fArch').onchange = (e) => { f.archived = e.target.checked; page = 0; load().catch(fail); };
  $('#tbl tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-ecn]'); if (tr && !e.target.closest('a')) location.hash = '#/e/' + encodeURIComponent(tr.dataset.ecn);
  });
  $('#tbl tbody').addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr[data-ecn]'); if (tr && e.key === 'Enter') location.hash = '#/e/' + encodeURIComponent(tr.dataset.ecn);
  });
  bindSectionSwitch(() => render(view, _args, ctx), 'eqSec');
  $('#scanBtn').onclick = async () => (await import('./scan.js')).scanModal();
  $('#exportBtn').onclick = () => { const rows = filtered(); track('export_excel', { list: 'inventory', rows: rows.length }); exportRows(rows, t('inventory')).catch(fail); };
  $('#labelsBtn').onclick = () => {
    const ecns = filtered().map((r) => r.ecn);
    sessionStorage.setItem('neh.labels', JSON.stringify(ecns));
    track('open_labels', { count: ecns.length });
    location.hash = '#/labels';
  };
  await load();
}

export function equipmentColumns(sec = 'medical') {
  const it = sec === 'it' ? [[t('hostname'), (r) => r.hostname], [t('ip_address'), (r) => r.ip_address], [t('mac_address'), (r) => r.mac_address],
    [t('os_version'), (r) => r.os_version], [t('device_user'), (r) => r.user_name]] : [];
  return [
    [t('ecn'), (r) => r.ecn], [t('legacy_code'), (r) => r.legacy_code], [t('equipment_name'), (r) => r.name],
    [t('category'), (r) => nm({ name_ar: r.category_name_ar, name_en: r.category_name_en })],
    [t('manufacturer'), (r) => r.manufacturer], [t('model'), (r) => r.model], [t('serial_number'), (r) => r.serial_number],
    [t('branch'), (r) => `${r.branch_code} - ${nm({ name_ar: r.branch_name_ar, name_en: r.branch_name_en })}`],
    [t('department'), (r) => nm({ name_ar: r.department_name_ar, name_en: r.department_name_en })],
    [t('floor'), (r) => r.floor_code ? `${r.floor_code} - ${nm({ name_ar: r.floor_name_ar, name_en: r.floor_name_en })}` : ''],
    [t('room'), (r) => r.room_name], [t('room_type'), (r) => r.room_type_name_ar ? nm({ name_ar: r.room_type_name_ar, name_en: r.room_type_name_en }) : ''],
    [t('location_detail'), (r) => r.location], [t('installation_date'), (r) => r.installation_date], [t('purchase_date'), (r) => r.purchase_date],
    [t('warranty_expiry'), (r) => r.warranty_expiry], [t('supplier'), (r) => r.supplier], [t('status'), (r) => statusLabel(r.status)],
    ...it, [t('notes'), (r) => r.notes], [t('created_at'), (r) => r.created_at?.slice(0, 10)], [t('updated_at'), (r) => r.updated_at?.slice(0, 10)],
  ];
}

export async function exportRows(rows, title, meta = '') {
  const X = await XLSX();
  const sec = rows[0]?.section || curSection();
  const cols = equipmentColumns(sec);
  const aoa = [[`Watany Eye Hospital — ${title}`], [`${t('generated_at')}: ${new Date().toLocaleString()}${meta ? ' · ' + meta : ''}`], [],
    cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => c[1](r) ?? ''))];
  const ws = X.utils.aoa_to_sheet(aoa);
  ws['!cols'] = cols.map(() => ({ wch: 18 }));
  if (state.lang === 'ar') ws['!views'] = [{ RTL: true }];
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: state.lang === 'ar' }] };
  X.utils.book_append_sheet(wb, ws, 'Equipment');
  X.writeFile(wb, `WEH-MEMS-${title.replace(/[^\p{L}\p{N}]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}
