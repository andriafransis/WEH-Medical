import { sb, state, t, esc, $, nm, options, statusOptions, statusLabel, statusChip, fmtDate, fmtDateTime, num, fetchAll,
  visibleBranches, branchById, deptById, ICON, XLSX, fail, STATUSES, HOSPITAL, track, brand, brandName, brandOrg, brandTagline, curSection, mySections, myFaultSections, sectionLabel } from '../lib.js';
import { loadEquipment, matches, equipmentColumns } from './equipment.js';
import { faultReport, fChip, pChip, isLate as ACTIVE_LATE } from './faults.js';

const REPORTS = [
  { id: 'monthly', kind: 'monthly' },
  { id: 'inventory', kind: 'eq', dateField: 'installation_date' },
  { id: 'by_branch', kind: 'eq', group: 'branch', dateField: 'installation_date' },
  { id: 'by_department', kind: 'eq', group: 'department', dateField: 'installation_date' },
  { id: 'by_location', kind: 'eq', group: 'location', dateField: 'installation_date' },
  { id: 'by_status', kind: 'eq', group: 'status', dateField: 'installation_date' },
  { id: 'by_manufacturer', kind: 'eq', group: 'manufacturer', dateField: 'installation_date' },
  { id: 'new_equipment', kind: 'eq', dateField: 'created_at', defaultDays: 30 },
  { id: 'decommissioned', kind: 'eq', archived: true, dateField: 'updated_at' },
  { id: 'transfers', kind: 'transfer' },
  { id: 'status_history', kind: 'status' },
  { id: 'summary', kind: 'summary' },
  { id: 'faults', kind: 'faults', defaultDays: 7 },
];

export async function render(view, _a, ctx) {
  ctx.setTitle(t('nav_reports'));
  const today = new Date().toISOString().slice(0, 10);
  view.innerHTML = `
    <div class="page-head no-print"><div><h1>${esc(t('reports'))}</h1><p class="muted">${esc(t('reports_sub'))}</p></div></div>
    <div class="panel no-print">
      <div class="report-pick">${REPORTS.map((r, i) => `<label class="rp"><input type="radio" name="rep" value="${r.id}" ${i === 0 ? 'checked' : ''}><span>${num(i + 1)}. ${esc(t('rep_' + r.id))}</span></label>`).join('')}</div>
      <div class="filter-grid">
        <label class="field sm" id="rMonthBox" hidden><span>${esc(t('month'))}</span><input type="month" id="rMonth" max="${today.slice(0, 7)}" value="${today.slice(0, 7)}"></label>
        <label class="field sm" id="rSecBox"><span>${esc(t('section'))}</span><select id="rSec"></select></label>
        <label class="field sm"><span>${esc(t('branch'))}</span><select id="rBranch">${options(visibleBranches(), '', { empty: t('all_branches') })}</select></label>
        <label class="field sm"><span>${esc(t('department'))}</span><select id="rDept"></select></label>
        <label class="field sm"><span>${esc(t('status'))}</span><select id="rStatus">${statusOptions('', t('all'))}</select></label>
        <label class="field sm"><span id="rFromLbl">${esc(t('date_from'))}</span><input type="date" id="rFrom"></label>
        <label class="field sm"><span>${esc(t('date_to'))}</span><input type="date" id="rTo" max="${today}"></label>
        <label class="field sm"><span>${esc(t('search'))}</span><input id="rQ" type="search"></label>
      </div>
      <div class="row gap-s wrap" id="presets"><span class="muted small">${esc(t('quick_period'))}:</span>
        ${[['today', 'p_today'], ['week', 'p_week'], ['month', 'p_month'], ['lastmonth', 'p_lastmonth']].map(([k, l]) => `<button type="button" class="tag-btn" data-p="${k}">${esc(t(l))}</button>`).join('')}</div>
      <p class="muted small" id="dateNote"></p>
      <div class="row gap-s wrap">
        <button class="btn primary" id="runBtn">${ICON.report}<span>${esc(t('generate'))}</span></button>
        <button class="btn" id="xlsBtn" data-need="export" disabled>${ICON.download}<span>Excel</span></button>
        <button class="btn" id="pdfBtn" disabled>${ICON.print}<span>${esc(t('pdf_print'))}</span></button>
      </div>
    </div>
    <div id="reportOut"></div>`;

  const fillDept = () => {
    const b = $('#rBranch').value;
    $('#rDept').innerHTML = options(state.departments.filter((d) => !b || d.branch_id === b), '', { empty: t('all'), label: (d) => b ? nm(d) : `${nm(d)} · ${branchById(d.branch_id)?.code || ''}` });
  };
  $('#rBranch').onchange = fillDept; fillDept();
  const cur = () => REPORTS.find((r) => r.id === document.querySelector('[name=rep]:checked').value);
  const syncDate = () => {
    const r = cur();
    const df = r.kind === 'eq' ? r.dateField : r.kind === 'summary' ? null : 'event';
    $('#dateNote').textContent = df ? t('date_applies', { f: t('df_' + df) }) : t('date_na');
    // section: devices → medical / IT; faults → all, medical, IT, general maintenance
    const isF = r.kind === 'faults' || r.kind === 'monthly';
    const mo = r.kind === 'monthly';
    $('#rMonthBox').hidden = !mo;
    ['#rFrom', '#rTo', '#rDept', '#rStatus'].forEach((id) => { $(id).closest('.field').hidden = mo; });
    $('#presets').hidden = mo;
    if (mo) $('#dateNote').textContent = t('monthly_note');
    const list = isF ? myFaultSections() : mySections();
    if ($('#rSec').dataset.kind !== String(isF)) {   // switching between device and fault reports resets the section
      $('#rSec').dataset.kind = String(isF);
      $('#rSec').innerHTML = (isF && list.length > 1 ? `<option value="">${esc(t('all_sections'))}</option>` : '') + list.map((x) => `<option value="${x}">${esc(sectionLabel(x))}</option>`).join('');
      $('#rSec').value = isF ? (list.length > 1 ? '' : list[0]) : (list.includes(curSection()) ? curSection() : list[0]);
    }
    $('#rSecBox').hidden = list.length < 2;
    if (r.defaultDays && !$('#rFrom').value) $('#rFrom').value = new Date(Date.now() - r.defaultDays * 864e5).toISOString().slice(0, 10);
  };
  document.querySelectorAll('[name=rep]').forEach((el) => el.onchange = syncDate); syncDate();
  const ymd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  document.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
    const now = new Date(); let a = new Date(now), z = new Date(now);
    if (b.dataset.p === 'week') a = new Date(now.getTime() - 6 * 864e5);
    if (b.dataset.p === 'month') a = new Date(now.getFullYear(), now.getMonth(), 1);
    if (b.dataset.p === 'lastmonth') { a = new Date(now.getFullYear(), now.getMonth() - 1, 1); z = new Date(now.getFullYear(), now.getMonth(), 0); }
    $('#rFrom').value = ymd(a); $('#rTo').value = ymd(z);
  });
  { const qp = new URLSearchParams(location.hash.split('?')[1] || '');
    const want = qp.get('r');
    if (want && document.querySelector(`[name=rep][value="${want}"]`)) { document.querySelector(`[name=rep][value="${want}"]`).checked = true; if (qp.get('m')) $('#rMonth').value = qp.get('m'); syncDate(); } }

  let last = null;
  $('#runBtn').onclick = async () => {
    const btn = $('#runBtn'); btn.disabled = true;
    $('#reportOut').innerHTML = `<div class="loading"><span class="spinner"></span></div>`;
    try {
      const r = cur();
      const f = { month: r.kind === 'monthly' ? $('#rMonth').value : '', section: $('#rSec').value, branch: $('#rBranch').value, dept: $('#rDept').value, status: $('#rStatus').value, from: $('#rFrom').value, to: $('#rTo').value, q: $('#rQ').value.trim() };
      last = await build(r, f);
      track('report', { report: r.id, ...f });
      if (!ctx.isCurrent()) return;
      $('#reportOut').innerHTML = last.html;
      $('#xlsBtn').disabled = false; $('#pdfBtn').disabled = false;
    } catch (e) { fail(e); $('#reportOut').innerHTML = ''; } finally { btn.disabled = false; }
  };
  $('#xlsBtn').onclick = () => { if (!last) return; track('report_excel', { report: last.title }); exportXlsx(last).catch(fail); };
  $('#pdfBtn').onclick = () => { if (last) track('report_print', { report: last.title }); window.print(); };
}

function inRange(v, f) {
  if (!f.from && !f.to) return true;
  if (!v) return false;
  const d = String(v).slice(0, 10);
  return (!f.from || d >= f.from) && (!f.to || d <= f.to);
}
function metaText(f) {
  const parts = [];
  if (f.month) parts.push(`${t('month')}: ${monthLbl(f.month)}`);
  if (f.section) parts.push(`${t('section')}: ${sectionLabel(f.section)}`);
  parts.push(`${t('branch')}: ${f.branch ? `${branchById(f.branch)?.code} - ${nm(branchById(f.branch))}` : t('all_branches')}`);
  if (f.dept) parts.push(`${t('department')}: ${nm(deptById(f.dept))}`);
  if (f.status) parts.push(`${t('status')}: ${statusLabel(f.status)}`);
  if (f.from || f.to) parts.push(`${t('period')}: ${f.from || '…'} → ${f.to || '…'}`);
  if (f.q) parts.push(`${t('search')}: "${f.q}"`);
  return parts.join('  ·  ');
}
function header(title, f) {
  const b = brand();
  return `<div class="report-head"><div>${b.logo ? `<img class="rep-logo" src="${esc(b.logo)}" alt="">` : ''}<b>${esc(brandOrg())}</b><span>${esc(brandName())} · ${esc(brandTagline())}</span></div>
    <h2>${esc(title)}</h2><p>${esc(metaText(f))}</p><p class="muted">${esc(t('generated_at'))}: ${fmtDateTime(new Date())}</p></div>`;
}
function tableHtml(heads, rows) {
  return `<div class="table-wrap"><table class="table report"><thead><tr>${heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${heads.length}">${esc(t('no_data'))}</td></tr>`}</tbody></table></div>`;
}
function summaryTable(label, groups) {
  const rows = Object.entries(groups).sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, [, n]) => s + n, 0);
  return { heads: [label, t('count')], rows: [...rows.map(([k, n]) => [k, n]), [t('total'), total]] };
}

async function build(r, f) {
  const title = t('rep_' + r.id);
  if (r.kind === 'faults') return buildFaults(f, title);
  if (r.kind === 'monthly') return buildMonthly(f, title);
  if (r.kind === 'eq' || r.kind === 'summary') {
    const { rows: all } = await loadEquipment({ includeArchived: true });
    let rows = all.filter((x) => (!f.section || (x.section || 'medical') === f.section) && (!f.branch || x.branch_id === f.branch) && (!f.dept || x.department_id === f.dept) &&
      (!f.status || x.status === f.status) && matches(x, f.q));
    if (r.kind === 'summary') return buildSummary(rows.filter((x) => !x.is_archived), f, title);
    rows = r.archived ? rows.filter((x) => x.is_archived || x.status === 'decommissioned') : rows.filter((x) => !x.is_archived);
    rows = rows.filter((x) => inRange(x[r.dateField], f));
    const keyOf = {
      branch: (x) => `${x.branch_code} - ${nm({ name_ar: x.branch_name_ar, name_en: x.branch_name_en })}`,
      department: (x) => `${nm({ name_ar: x.department_name_ar, name_en: x.department_name_en })} (${x.branch_code})`,
      status: (x) => statusLabel(x.status),
      manufacturer: (x) => x.manufacturer || '—',
      location: (x) => `${x.branch_code} · ${x.floor_code ? nm({ name_ar: x.floor_name_ar, name_en: x.floor_name_en }) : t('no_floor')} · ${x.room_name ? x.room_name + (x.room_type_name_ar ? ' (' + nm({ name_ar: x.room_type_name_ar, name_en: x.room_type_name_en }) + ')' : '') : t('no_room')}`,
    }[r.group];
    if (keyOf) rows.sort((a, b) => r.group === 'location' ? (a.branch_code.localeCompare(b.branch_code) || (a.floor_sort ?? 99) - (b.floor_sort ?? 99) || (a.room_name || '~').localeCompare(b.room_name || '~', undefined, { numeric: true }) || a.ecn.localeCompare(b.ecn)) : (keyOf(a).localeCompare(keyOf(b)) || a.ecn.localeCompare(b.ecn)));
    const cols = equipmentColumns(f.section);
    const showCols = f.section === 'it' ? [0, 2, 4, 5, 6, 7, 9, 10, 18, 19, 22, 17] : [0, 2, 4, 5, 6, 7, 9, 10, 8, 13, 15, 17];
    let html = header(title, f);
    let summary = null;
    if (keyOf) {
      const g = {}; rows.forEach((x) => g[keyOf(x)] = (g[keyOf(x)] || 0) + 1);
      summary = summaryTable(t('grp_' + r.group), g);
      html += `<h3 class="rep-sub">${esc(t('summary'))}</h3>` + tableHtml(summary.heads, summary.rows.map((x) => x.map((c) => esc(c))));
    }
    html += `<h3 class="rep-sub">${esc(t('details'))} · ${num(rows.length)} ${esc(t('devices'))}</h3>`;
    let lastKey = null; const body = [];
    rows.forEach((x) => {
      if (keyOf && keyOf(x) !== lastKey) { lastKey = keyOf(x); body.push(`<tr class="grp"><td colspan="${showCols.length}">${esc(lastKey)}</td></tr>`); }
      body.push(`<tr>${showCols.map((i) => `<td>${i === 17 ? statusChip(x.status) : esc(cols[i][1](x) ?? '')}</td>`).join('')}</tr>`);
    });
    html += `<div class="table-wrap"><table class="table report"><thead><tr>${showCols.map((i) => `<th>${esc(cols[i][0])}</th>`).join('')}</tr></thead>
      <tbody>${body.join('') || `<tr><td colspan="${showCols.length}">${esc(t('no_data'))}</td></tr>`}</tbody></table></div>`;
    return { title, f, html, sheets: [
      ...(summary ? [{ name: t('summary'), heads: summary.heads, rows: summary.rows }] : []),
      { name: t('details'), heads: cols.map((c) => c[0]), rows: rows.map((x) => cols.map((c) => c[1](x) ?? '')) },
    ] };
  }

  // history reports
  const isT = r.kind === 'transfer';
  const tbl = isT ? 'transfer_history' : 'status_history';
  const dcol = isT ? 'transferred_at' : 'changed_at';
  let hist = await fetchAll(() => {
    let q = sb.from(tbl).select('*, equipment:equipment_id(ecn,name,branch_id,department_id,serial_number,section)').order(dcol, { ascending: false });
    if (f.from) q = q.gte(dcol, f.from);
    if (f.to) q = q.lte(dcol, f.to + 'T23:59:59');
    return q;
  });
  hist = hist.filter((h) => h.equipment && (!f.section || (h.equipment.section || 'medical') === f.section));
  if (f.branch) hist = hist.filter((h) => isT ? (h.from_branch_id === f.branch || h.to_branch_id === f.branch) : h.equipment.branch_id === f.branch);
  if (f.dept) hist = hist.filter((h) => isT ? (h.from_department_id === f.dept || h.to_department_id === f.dept) : h.equipment.department_id === f.dept);
  if (f.status && !isT) hist = hist.filter((h) => h.new_status === f.status);
  if (f.q) { const s = f.q.toLowerCase(); hist = hist.filter((h) => [h.equipment.ecn, h.equipment.name, h.equipment.serial_number, h.reason].some((v) => v && v.toLowerCase().includes(s))); }
  const names = await userMap(hist.map((h) => isT ? h.transferred_by : h.changed_by));
  const place = (b, d, l) => [branchById(b)?.code, d ? nm(deptById(d)) : '', l].filter(Boolean).join(' · ') || '—';
  let heads, rowsPlain, rowsHtml;
  if (isT) {
    heads = [t('date'), t('ecn'), t('equipment_name'), t('from'), t('to'), t('reason'), t('by')];
    rowsPlain = hist.map((h) => [h.transferred_at.slice(0, 16).replace('T', ' '), h.equipment.ecn, h.equipment.name,
      place(h.from_branch_id, h.from_department_id, h.from_location), place(h.to_branch_id, h.to_department_id, h.to_location), h.reason || '', names[h.transferred_by] || '']);
    rowsHtml = rowsPlain.map((r) => r.map((c) => esc(c)));
  } else {
    heads = [t('date'), t('ecn'), t('equipment_name'), t('from'), t('to'), t('reason'), t('remarks'), t('by')];
    rowsPlain = hist.map((h) => [h.changed_at.slice(0, 16).replace('T', ' '), h.equipment.ecn, h.equipment.name,
      h.old_status ? statusLabel(h.old_status) : '—', statusLabel(h.new_status), h.reason === 'Registered' ? t('registered') : (h.reason || ''), h.remarks || '', names[h.changed_by] || '']);
    rowsHtml = hist.map((h, i) => rowsPlain[i].map((c, j) => j === 4 ? statusChip(h.new_status) : esc(c)));
  }
  const html = header(title, f) + `<h3 class="rep-sub">${num(hist.length)} ${esc(t('records'))}</h3>` + tableHtml(heads, rowsHtml);
  return { title, f, html, sheets: [{ name: title.slice(0, 30), heads, rows: rowsPlain }] };
}

async function buildFaults(f, title) {
  const R = await faultReport(f);
  const card = (l, v) => `<div class="stat"><span>${esc(l)}</span><b>${v}</b></div>`;
  const small = (label, list) => tableHtml([label, t('count')], list.map(([k, n]) => [esc(k), num(n)]));
  const heads = [t('fault_no'), t('section'), t('date'), t('branch'), t('place'), t('ecn'), t('equipment_name'), t('fault_title'), t('fault_kind'), t('priority'), t('status'), t('reported_by'), t('assigned_to'), t('took'), t('resolution'), t('fixed_by'), t('approved_by')];
  const plain = R.rows.map((x) => [x.ref, sectionLabel(x.section || 'medical'), x.reported_at.slice(0, 16).replace('T', ' '), x.branch_code, [x.floor_code, x.room_name].filter(Boolean).join(' · '), x.ecn || '', x.equipment_name || '', x.title,
    t('fk_' + x.kind), t('pr_' + x.priority), t('fs_' + x.status), x.reporter_name || '', x.assignee_name || '', x.resolved_at ? R.hours(x.hours_open) : (ACTIVE_LATE(x) ? t('late') + ' · ' + R.hours(x.hours_open) : ''), x.resolution || '', x.resolver_name || '', x.closer_name || '']);
  const html = header(title, f) + `
    <div class="stats small">${card(t('total_faults'), num(R.rows.length))}${card(t('ft_active'), num(R.open))}${card(t('ft_done'), num(R.done))}${card(t('avg_fix'), esc(R.hours(R.avg)))}${card(t('ft_late'), num(R.late))}</div>
    ${!f.section && R.bySection.length > 1 ? `<h3 class="rep-sub">${esc(t('by_section'))}</h3>` + small(t('section'), R.bySection) : ''}
    <div class="grid-2"><div>${`<h3 class="rep-sub">${esc(t('by_status'))}</h3>` + small(t('status'), R.byStatus)}</div><div>${`<h3 class="rep-sub">${esc(t('by_kind'))}</h3>` + small(t('fault_kind'), R.byKind)}</div></div>
    <div class="grid-2"><div>${`<h3 class="rep-sub">${esc(t('by_day'))}</h3>` + small(t('date'), R.byDay)}</div><div>${R.byPerson.length ? `<h3 class="rep-sub">${esc(t('fixed_by_person'))}</h3>` + small(t('fixed_by'), R.byPerson) : ''}${`<h3 class="rep-sub">${esc(t('repeat_devices'))}</h3>` + (R.byDevice.length ? small(t('equipment_name'), R.byDevice) : `<p class="muted">${esc(t('no_repeats'))}</p>`)}</div></div>
    <h3 class="rep-sub">${esc(t('details'))} · ${num(R.rows.length)}</h3>` +
    tableHtml(heads, R.rows.map((x, i) => plain[i].map((c, j) => j === 10 ? fChip(x.status) : j === 9 ? pChip(x.priority) : j === 0 ? `<a href="#/f/${x.no}">${esc(c)}</a>` : esc(c))));
  return { title, f, html, sheets: [
    { name: t('summary'), heads: [t('summary'), t('count')], rows: [[t('total_faults'), R.rows.length], [t('ft_active'), R.open], [t('ft_late'), R.late], [t('ft_done'), R.done], [t('avg_fix'), R.hours(R.avg)], [], ...R.bySection, [], ...R.byStatus, [], ...R.byKind, [], ...R.byPerson] },
    { name: t('details'), heads, rows: plain },
  ] };
}

function buildSummary(rows, f, title) {
  const branches = visibleBranches().filter((b) => !f.branch || b.id === f.branch);
  const heads = [t('branch'), ...STATUSES.map(statusLabel), t('total')];
  const body = branches.map((b) => {
    const mine = rows.filter((x) => x.branch_id === b.id);
    return [`${b.code} - ${nm(b)}`, ...STATUSES.map((s) => mine.filter((x) => x.status === s).length), mine.length];
  });
  body.push([t('hospital_total'), ...STATUSES.map((s) => rows.filter((x) => x.status === s).length), rows.length]);
  const cats = {}; rows.forEach((x) => { const k = nm({ name_ar: x.category_name_ar, name_en: x.category_name_en }); cats[k] = (cats[k] || 0) + 1; });
  const cs = summaryTable(t('category'), cats);
  const html = header(title, f) + `<h3 class="rep-sub">${esc(t('by_branch_status'))}</h3>` + tableHtml(heads, body.map((r) => r.map((c) => esc(c))))
    + `<h3 class="rep-sub">${esc(t('by_category'))}</h3>` + tableHtml(cs.heads, cs.rows.map((r) => r.map((c) => esc(c))));
  return { title, f, html, sheets: [{ name: t('summary'), heads, rows: body }, { name: t('category'), heads: cs.heads, rows: cs.rows }] };
}

async function userMap(ids) {
  const u = [...new Set(ids.filter(Boolean))]; const out = {};
  if (!u.length) return out;
  const { data } = await sb.from('profiles').select('id,full_name,email').in('id', u);
  (data || []).forEach((p) => out[p.id] = p.full_name || p.email);
  if (state.profile) out[state.profile.id] = state.profile.full_name || state.profile.email;
  return out;
}

async function exportXlsx(rep) {
  const X = await XLSX();
  const wb = X.utils.book_new();
  wb.Workbook = { Views: [{ RTL: state.lang === 'ar' }] };
  const used = new Set();
  rep.sheets.forEach((s) => {
    const aoa = [[`${brandOrg()} — ${rep.title}`], [metaText(rep.f)], [`${t('generated_at')}: ${new Date().toLocaleString()}`], [], s.heads, ...s.rows];
    const ws = X.utils.aoa_to_sheet(aoa);
    ws['!cols'] = s.heads.map(() => ({ wch: 20 }));
    let name = s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet';
    while (used.has(name)) name = name.slice(0, 28) + used.size;
    used.add(name);
    X.utils.book_append_sheet(wb, ws, name);
  });
  X.writeFile(wb, `WEH-MEMS-${rep.title.replace(/[^\p{L}\p{N}]+/gu, '-')}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const monthLbl = (ym) => `${t('m_' + +ym.slice(5))} ${ym.slice(0, 4)}`;

// ---------- monthly breakdown report (any month, kept for ever) ----------
async function buildMonthly(f, title) {
  if (!f.month) throw new Error(t('pick_month'));
  const [y, m] = f.month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const R = await faultReport({ ...f, from: `${f.month}-01`, to: last });
  title = `${title} — ${monthLbl(f.month)}`;
  const rows = R.rows, DONE = ['resolved', 'closed'], OPEN = ['open', 'in_progress', 'waiting_parts'];
  const avg = (k) => { const v = rows.map((x) => x[k]).filter((x) => x != null && x >= 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const fixed = rows.filter((x) => DONE.includes(x.status)), open = rows.filter((x) => OPEN.includes(x.status));
  const count = (key, list = rows) => { const g = {}; list.forEach((x) => { const k = key(x); if (k) g[k] = (g[k] || 0) + 1; }); return Object.entries(g).sort((a, b) => b[1] - a[1]); };
  const byBranch = count((x) => `${x.branch_code} - ${nm({ name_ar: x.branch_name_ar, name_en: x.branch_name_en })}`);
  const byDevice = count((x) => x.ecn ? `${x.ecn} · ${x.equipment_name}` : '');
  const top = byDevice.filter(([, n]) => n > 1).slice(0, 10);
  const actions = rows.filter((x) => x.resolution);
  // preventive maintenance of the same month
  let pm = [];
  try {
    pm = await fetchAll(() => { let q = sb.from('v_pm').select('state,branch_id,section,ecn,equipment_name,done_at,performed_by,done_by_name,notes').eq('month', f.month).eq('is_archived', false); return q; });
    pm = pm.filter((x) => (!f.branch || x.branch_id === f.branch) && (f.section ? x.section === f.section : mySections().includes(x.section || 'medical')));
  } catch { pm = []; }
  const pmDue = pm.filter((x) => x.state !== 'skipped');
  const card = (l, v, cls = '') => `<div class="stat ${cls}"><span>${esc(l)}</span><b>${v}</b></div>`;
  const small = (label, list) => tableHtml([label, t('count')], list.map(([k, n]) => [esc(k), num(n)]));
  const actHeads = [t('fault_no'), t('date'), t('ecn'), t('equipment_name'), t('branch'), t('fault_desc'), t('corrective_action'), t('technician'), t('response_time'), t('repair_time'), t('status')];
  const actPlain = actions.map((x) => [x.ref, fmtDateTime(x.reported_at), x.ecn || '', x.equipment_name || t('fk_' + x.kind), x.branch_code, x.title, x.resolution, x.resolver_name || x.assignee_name || '', R.hours(x.response_hours), R.hours(x.repair_hours), t('fs_' + x.status)]);
  const openHeads = [t('fault_no'), t('date'), t('ecn'), t('equipment_name'), t('branch'), t('fault_desc'), t('assigned_to'), t('open_for'), t('status')];
  const openPlain = open.map((x) => [x.ref, fmtDateTime(x.reported_at), x.ecn || '', x.equipment_name || t('fk_' + x.kind), x.branch_code, x.title, x.assignee_name || '', R.hours(x.hours_open), t('fs_' + x.status)]);
  const logHeads = [t('fault_no'), t('reported_at'), t('equipment_name'), t('ecn'), t('branch'), t('fault_desc'), t('corrective_action'), t('technician'), t('response_time'), t('repair_time'), t('status')];
  const logPlain = rows.map((x) => [x.ref, fmtDateTime(x.reported_at), x.equipment_name || t('fk_' + x.kind), x.ecn || '', x.branch_code, [x.title, x.description].filter(Boolean).join(' — '), x.resolution || '', x.resolver_name || x.assignee_name || '', R.hours(x.response_hours), R.hours(x.repair_hours), t('fs_' + x.status)]);
  const html = header(title, f) + `
    <div class="stats small m6">${card(t('total_faults'), num(rows.length), 'total')}${card(t('bd_fixed'), num(fixed.length), 'ok')}${card(t('bd_open'), num(open.length), open.length ? 'bad' : '')}
      ${card(t('avg_response'), esc(R.hours(avg('response_hours'))))}${card(t('avg_repair'), esc(R.hours(avg('repair_hours'))))}${card(t('ft_late'), num(R.late))}</div>
    <div class="grid-2"><div><h3 class="rep-sub">1 · ${esc(t('faults_by_branch'))}</h3>${small(t('branch'), byBranch)}</div>
      <div><h3 class="rep-sub">2 · ${esc(t('repeat_devices'))}</h3>${top.length ? small(t('equipment_name'), top) : `<p class="muted">${esc(t('no_repeats'))}</p>`}</div></div>
    <h3 class="rep-sub">3 · ${esc(t('faults_by_device'))}</h3>${small(t('equipment_name'), byDevice)}
    <h3 class="rep-sub">4 · ${esc(t('corrective_actions'))} · ${num(actions.length)}</h3>${tableHtml(actHeads, actPlain.map((r, i) => r.map((c, j) => j === 0 ? `<a href="#/f/${actions[i].no}">${esc(c)}</a>` : j === 10 ? fChip(actions[i].status) : esc(c))))}
    <h3 class="rep-sub">5 · ${esc(t('still_open'))} · ${num(open.length)}</h3>${open.length ? tableHtml(openHeads, openPlain.map((r, i) => r.map((c, j) => j === 8 ? fChip(open[i].status) : esc(c)))) : `<p class="muted">${esc(t('none_open'))}</p>`}
    <h3 class="rep-sub">6 · ${esc(t('pm_title'))}</h3>
    <div class="stats small">${card(t('pm_due_month'), num(pmDue.length))}${card(t('pm_completed'), num(pm.filter((x) => x.state === 'completed').length), 'ok')}
      ${card(t('pm_pending'), num(pm.filter((x) => x.state === 'pending').length))}${card(t('pm_overdue'), num(pm.filter((x) => x.state === 'overdue').length), pm.some((x) => x.state === 'overdue') ? 'bad' : '')}</div>
    <h3 class="rep-sub">7 · ${esc(t('breakdown_log'))} · ${num(rows.length)}</h3>${tableHtml(logHeads, logPlain.map((r, i) => r.map((c, j) => j === 10 ? fChip(rows[i].status) : esc(c))))}`;
  const summaryRows = [[t('total_faults'), rows.length], [t('bd_fixed'), fixed.length], [t('bd_open'), open.length], [t('avg_response'), R.hours(avg('response_hours'))], [t('avg_repair'), R.hours(avg('repair_hours'))], [t('ft_late'), R.late],
    [], [t('faults_by_branch')], ...byBranch, [], [t('repeat_devices')], ...top, [],
    [t('pm_title')], [t('pm_due_month'), pmDue.length], [t('pm_completed'), pm.filter((x) => x.state === 'completed').length], [t('pm_pending'), pm.filter((x) => x.state === 'pending').length], [t('pm_overdue'), pm.filter((x) => x.state === 'overdue').length]];
  return { title, f, html, sheets: [
    { name: t('summary'), heads: [t('summary'), t('count')], rows: summaryRows },
    { name: t('faults_by_device'), heads: [t('equipment_name'), t('count')], rows: byDevice },
    { name: t('corrective_actions'), heads: actHeads, rows: actPlain },
    { name: t('still_open'), heads: openHeads, rows: openPlain },
    { name: t('breakdown_log'), heads: logHeads, rows: logPlain },
  ] };
}
