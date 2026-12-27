// Preventive maintenance (PM): monthly list, overdue, done, plans, devices without a plan
import { sb, state, t, esc, $, $$, num, nm, fmtDate, ICON, modal, toast, fail, fetchAll, XLSX, visibleBranches, branchById, deptById,
  catsOf, curSection, sectionSwitch, bindSectionSwitch, track, isManager, canEditBranch, hasSection, can, canApprove, inScope, compressImage, HOSPITAL, options, placeText } from '../lib.js';
import { loadEquipment } from './equipment.js';

export const FREQS = ['annual', 'semi', 'every4', 'quarterly', 'custom'];
const STEP = { annual: 12, semi: 6, every4: 4, quarterly: 3 };
export const monthName = (m) => t('m_' + m);
export const monthsOf = (freq, start) => freq === 'custom' ? [] : Array.from({ length: 12 / STEP[freq] }, (_, i) => ((start - 1 + i * STEP[freq]) % 12) + 1).sort((a, b) => a - b);
export const monthsText = (ms) => (ms || []).map(monthName).join(' · ');
export const pmChip = (s) => `<span class="chip pm-${s}"><i></i>${esc(t('pm_' + s))}</span>`;
export const canPM = (x) => hasSection(x.section || 'medical') && inScope(x.branch_id) && can('pm_record');
export const canPlan = (x) => hasSection(x.section || 'medical') && inScope(x.branch_id) && can('pm_plan');
const thisMonth = () => { const d = new Date(Date.now() + 2 * 3600e3); return d.toISOString().slice(0, 7); };   // Cairo
const monthLabel = (ym) => { const [y, m] = ym.split('-').map(Number); return `${monthName(m)} ${state.lang === 'ar' ? num(y).replace(/[٬,]/g, '') : y}`; };
const shift = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return d.toISOString().slice(0, 7); };
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);

export async function render(view, _a, ctx) {
  ctx.setTitle(t('nav_pm'));
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const sec = curSection();
  const f = { tab: qs.get('tab') || 'month', month: qs.get('m') || sessionStorage.getItem('weh.pmMonth') || thisMonth(), branch: '', q: '' };
  const branches = visibleBranches();
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('pm_title'))}</h1><p class="muted">${esc(t('pm_sub'))}</p></div>
      <div class="row gap-s wrap">${can('pm_plan') || can('pm_record') ? `<button class="btn primary" id="pmExcel">${ICON.upload}<span>${esc(t('px_btn'))}</span></button>` : ''}
        <button class="btn" id="pmXls" data-need="export">${ICON.download}<span>${esc(t('export_excel'))}</span></button>
        <button class="btn" id="pmPrint">${ICON.print}<span>${esc(t('print'))}</span></button></div></div>
    ${sectionSwitch('pmSec')}
    <div class="panel pm-month">
      <button class="btn icon" id="mPrev" aria-label="${esc(t('prev_month'))}">${state.lang === 'ar' ? '›' : '‹'}</button>
      <label class="pm-m"><span id="mLbl"></span><input type="month" id="mPick" value="${f.month}" aria-label="${esc(t('month'))}"></label>
      <button class="btn icon" id="mNext" aria-label="${esc(t('next_month'))}">${state.lang === 'ar' ? '‹' : '›'}</button>
      <button class="btn sm ghost" id="mNow">${esc(t('this_month'))}</button>
    </div>
    <div class="stats pm-kpi" id="pmKpi"></div>
    <div class="tabs" role="tablist">${['month', 'overdue', 'done', 'plans', 'noplan'].map((k) =>
      `<button role="tab" class="tab ${f.tab === k ? 'on' : ''}" data-tab="${k}">${esc(t('pm_tab_' + k))}<span class="tab-n" data-n="${k}"></span></button>`).join('')}</div>
    <div class="panel filters"><div class="filter-grid">
      <label class="field sm"><span>${esc(t('search'))}</span><input id="pq" type="search" placeholder="${esc(t('pm_search_ph'))}"></label>
      <label class="field sm"><span>${esc(t('branch'))}</span><select id="pb">${options(branches, '', { empty: t('all_branches') })}</select></label>
      <label class="field sm" id="pcBox" hidden><span>${esc(t('category'))}</span><select id="pc">${options(catsOf(sec), '', { empty: t('all') })}</select></label>
      <label class="field sm" id="pdBox" hidden><span>${esc(t('department'))}</span><select id="pd">${options(state.departments, '', { empty: t('all') })}</select></label>
    </div></div>
    <div id="pmBulk" class="bulk-bar" hidden></div>
    <div id="pmList"><div class="loading"><span class="spinner"></span></div></div>`;
  bindSectionSwitch(() => render(view, _a, ctx), 'pmSec');

  sb.rpc('pm_roll').then(() => {}, () => {});   // makes sure this month's tasks exist (cheap, once a month)
  let tasks = [], plans = [], eqs = [];
  try {
    const [a, b, c] = await Promise.all([
      fetchAll(() => sb.from('v_pm').select('*').eq('section', sec).eq('is_archived', false).order('due_month')),
      fetchAll(() => sb.from('pm_plans').select('*')),
      loadEquipment(),
    ]);
    tasks = a; plans = b; eqs = c.rows.filter((e) => (e.section || 'medical') === sec);
  } catch (e) { fail(e); $('#pmList').innerHTML = ''; return; }
  if (!ctx.isCurrent()) return;
  const planOf = new Map(plans.map((p) => [p.equipment_id, p]));
  const picked = new Set();

  const match = (x) => (!f.branch || x.branch_id === f.branch) && (!f.cat || x.category_id === f.cat) && (!f.dept || x.department_id === f.dept) &&
    (!f.q || [x.ecn, x.name, x.equipment_name, x.serial_number, x.model, x.manufacturer, x.room_name, x.provider].some((v) => String(v || '').toLowerCase().includes(f.q)));

  function draw() {
    $('#mLbl').textContent = monthLabel(f.month);
    sessionStorage.setItem('weh.pmMonth', f.month);
    const inMonth = tasks.filter((x) => x.month === f.month && match(x));
    const overdue = tasks.filter((x) => x.state === 'overdue' && match(x));
    const done = inMonth.filter((x) => x.state === 'completed');
    const withPlan = eqs.filter((e) => planOf.has(e.id) && match(e));
    const noPlan = eqs.filter((e) => !planOf.has(e.id) && match(e));
    const kpi = (lbl, n, cls, tab) => `<button type="button" class="stat ${cls}" data-go="${tab}"><span>${esc(lbl)}</span><b>${num(n)}</b></button>`;
    $('#pmKpi').innerHTML = kpi(t('pm_due_month'), inMonth.filter((x) => x.state !== 'skipped').length, 'total', 'month')
      + kpi(t('pm_completed'), done.length, 'ok', 'done')
      + kpi(t('pm_pending'), inMonth.filter((x) => x.state === 'pending').length, 'warn', 'month')
      + kpi(t('pm_overdue_all'), overdue.length, 'bad', 'overdue');
    $$('[data-go]').forEach((b) => b.onclick = () => setTab(b.dataset.go));
    const counts = { month: inMonth.length, overdue: overdue.length, done: done.length, plans: withPlan.length, noplan: noPlan.length };
    $$('[data-n]').forEach((el) => el.textContent = counts[el.dataset.n] ? ` ${num(counts[el.dataset.n])}` : '');
    $('#pcBox').hidden = $('#pdBox').hidden = !['plans', 'noplan'].includes(f.tab);
    $('#pmBulk').hidden = f.tab !== 'noplan' && f.tab !== 'plans';
    const L = $('#pmList');
    if (f.tab === 'plans' || f.tab === 'noplan') {
      const rows = f.tab === 'plans' ? withPlan : noPlan;
      bulkBar(rows);
      L.innerHTML = rows.length ? `<ul class="cards pm-cards">${rows.map((e) => { const p = planOf.get(e.id); return `<li class="card pm-card">
          ${canPM(e) ? `<label class="pick"><input type="checkbox" data-pick="${e.id}" ${picked.has(e.id) ? 'checked' : ''} aria-label="${esc(e.ecn)}"></label>` : ''}
          <a class="pm-main" href="#/e/${encodeURIComponent(e.ecn)}"><span class="ecn">${esc(e.ecn)}</span> <b>${esc(e.name)}</b>
            <small class="muted">${esc([e.branch_code, nm(deptById(e.department_id)), placeText(e)].filter((x) => x && x !== '—').join(' · '))}</small>
            ${p ? `<small>${esc(t('pmf_' + p.frequency))} · ${esc(monthsText(p.months))}${p.due_day ? ' · ' + esc(t('pm_day_n', { n: p.due_day })) : ''}${p.provider ? ' · ' + esc(p.provider) : ''}${p.is_active ? '' : ' · ' + esc(t('pm_paused'))}</small>` : `<small class="muted">${esc(t('pm_no_plan'))}</small>`}</a>
          ${canPlan(e) ? `<button class="btn sm" data-plan="${e.id}">${ICON.edit}<span>${esc(p ? t('pm_edit_plan') : t('pm_set_plan'))}</span></button>` : ''}
        </li>`; }).join('')}</ul>` : `<div class="empty">${ICON.check}<p>${esc(t(f.tab === 'noplan' ? 'pm_all_planned' : 'pm_no_plans'))}</p></div>`;
      $$('[data-pick]', L).forEach((c) => c.onchange = () => { c.checked ? picked.add(c.dataset.pick) : picked.delete(c.dataset.pick); bulkBar(rows); });
      $$('[data-plan]', L).forEach((b) => b.onclick = () => planModal([eqs.find((e) => e.id === b.dataset.plan)], planOf.get(b.dataset.plan), reload));
      return;
    }
    const rows = f.tab === 'overdue' ? overdue : f.tab === 'done' ? done : inMonth;
    L.innerHTML = rows.length ? `<ul class="cards pm-cards">${rows.map((x) => `<li class="card pm-card st-${x.state}">
        <a class="pm-main" href="#/e/${encodeURIComponent(x.ecn)}"><span class="ecn">${esc(x.ecn)}</span> <b>${esc(x.equipment_name)}</b>
          <small class="muted">${esc([x.branch_code, state.lang === 'ar' ? x.department_name_ar : x.department_name_en, [x.floor_code, x.room_name].filter(Boolean).join(' / ')].filter(Boolean).join(' · '))}</small>
          <small>${pmChip(x.state)} ${f.tab === 'overdue' ? esc(monthLabel(x.month)) + ' · ' : ''}${x.state === 'completed' || x.state === 'skipped'
            ? esc(t('pm_done_on', { d: fmtDate(x.done_at), who: x.performed_by || x.done_by_name || '—' }))
            : esc(t('pm_due_by', { d: fmtDate(x.due_by) }))}${x.unplanned ? ' · ' + esc(t('pm_unplanned')) : ''}${x.provider ? ' · ' + esc(x.provider) : ''}</small>
          ${x.notes ? `<small class="muted">${esc(x.notes)}</small>` : ''}</a>
        <div class="row gap-s">${x.report_path ? `<button class="btn sm ghost" data-rep="${esc(x.report_path)}" title="${esc(x.report_name || '')}">${ICON.file}<span>${esc(t('pm_report'))}</span></button>` : ''}
        ${canPM(x) && (x.state === 'pending' || x.state === 'overdue' || canApprove(x.section)) ? `<button class="btn sm ${x.state === 'completed' ? '' : 'primary'}" data-do="${x.id}">${ICON.check}<span>${esc(x.state === 'completed' || x.state === 'skipped' ? t('edit') : t('pm_record'))}</span></button>` : ''}</div>
      </li>`).join('')}</ul>` : `<div class="empty">${ICON.check}<p>${esc(t(f.tab === 'overdue' ? 'pm_none_overdue' : 'pm_none_month'))}</p></div>`;
    $$('[data-do]', L).forEach((b) => b.onclick = () => completeModal(tasks.find((x) => x.id === b.dataset.do), reload));
    $$('[data-rep]', L).forEach((b) => b.onclick = () => openReport(b.dataset.rep));
  }
  function bulkBar(rows) {
    const mine = rows.filter(canPlan);
    const n = mine.filter((e) => picked.has(e.id)).length;
    $('#pmBulk').innerHTML = mine.length ? `<label class="check"><input type="checkbox" id="pickAll" ${n && n === mine.length ? 'checked' : ''}><span>${esc(t('select_all'))} (${num(mine.length)})</span></label>
      <button class="btn primary sm" id="bulkPlan" ${n ? '' : 'disabled'}>${ICON.calendar}<span>${esc(t('pm_plan_for_n', { n: num(n) }))}</span></button>` : '';
    $('#pickAll') && ($('#pickAll').onchange = (e) => { mine.forEach((x) => e.target.checked ? picked.add(x.id) : picked.delete(x.id)); draw(); });
    $('#bulkPlan') && ($('#bulkPlan').onclick = () => planModal(mine.filter((e) => picked.has(e.id)), null, () => { picked.clear(); reload(); }));
  }
  const setTab = (k) => { f.tab = k; $$('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === k)); draw(); };
  const reload = () => render(view, _a, ctx);
  $$('[data-tab]').forEach((b) => b.onclick = () => setTab(b.dataset.tab));
  let deb; $('#pq').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => { f.q = e.target.value.trim().toLowerCase(); draw(); }, 200); };
  $('#pb').onchange = (e) => { f.branch = e.target.value; draw(); };
  $('#pc').onchange = (e) => { f.cat = e.target.value; draw(); };
  $('#pd').onchange = (e) => { f.dept = e.target.value; draw(); };
  $('#mPrev').onclick = () => { f.month = shift(f.month, -1); $('#mPick').value = f.month; draw(); };
  $('#mNext').onclick = () => { f.month = shift(f.month, 1); $('#mPick').value = f.month; draw(); };
  $('#mNow').onclick = () => { f.month = thisMonth(); $('#mPick').value = f.month; draw(); };
  $('#mPick').onchange = (e) => { if (e.target.value) { f.month = e.target.value; draw(); } };
  $('#pmXls').onclick = () => exportPM(tasks.filter((x) => (f.tab === 'overdue' ? x.state === 'overdue' : x.month === f.month) && match(x)), f.tab === 'overdue' ? t('pm_tab_overdue') : monthLabel(f.month));
  $('#pmExcel') && ($('#pmExcel').onclick = async () => { const { pmExcel } = await import('./pmexcel.js'); pmExcel(() => render(view, _a, ctx)); });
  $('#pmPrint').onclick = () => { track('print_pm', { month: f.month }); window.print(); };
  draw();
}

// ---------- plan for one device or many ----------
export function planModal(eqList, plan, onDone) {
  const startOf = (p) => p?.months?.[0] || (new Date().getMonth() + 1);
  const freq0 = plan?.frequency || 'semi';
  const m = modal(eqList.length === 1 ? t('pm_plan_for', { ecn: eqList[0].ecn }) : t('pm_plan_for_n', { n: num(eqList.length) }), `
    <form class="stack" id="planF" novalidate>
      ${eqList.length > 1 ? `<p class="muted">${esc(eqList.slice(0, 6).map((e) => e.ecn).join(' · '))}${eqList.length > 6 ? ' …' : ''}</p>` : `<p><b>${esc(eqList[0].name)}</b></p>`}
      <fieldset class="field"><legend>${esc(t('pm_frequency'))}</legend>
        <div class="seg wrap5" role="radiogroup">${FREQS.map((k) => `<label><input type="radio" name="freq" value="${k}" ${k === freq0 ? 'checked' : ''}><span>${esc(t('pmf_' + k))}</span></label>`).join('')}</div></fieldset>
      <label class="field" id="startBox"><span>${esc(t('pm_first_month'))}</span><select name="start">${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${startOf(plan) === i + 1 ? 'selected' : ''}>${esc(monthName(i + 1))}</option>`).join('')}</select></label>
      <fieldset class="field" id="customBox"><legend>${esc(t('pm_custom_months'))}</legend>
        <div class="month-grid">${Array.from({ length: 12 }, (_, i) => `<label class="check"><input type="checkbox" name="cm" value="${i + 1}" ${plan?.frequency === 'custom' && plan.months.includes(i + 1) ? 'checked' : ''}><span>${esc(monthName(i + 1))}</span></label>`).join('')}</div></fieldset>
      <p class="notice" id="planPrev"></p>
      <div class="form-grid">
        <label class="field"><span>${esc(t('pm_due_day'))}</span><input type="number" name="due_day" min="1" max="28" inputmode="numeric" value="${plan?.due_day || ''}" placeholder="${esc(t('pm_due_day_ph'))}"></label>
        <label class="field"><span>${esc(t('pm_provider'))}</span><input name="provider" maxlength="120" value="${esc(plan?.provider || '')}" placeholder="${esc(t('pm_provider_ph'))}"></label>
      </div>
      <label class="field"><span>${esc(t('notes'))}</span><textarea name="notes" rows="2" maxlength="500">${esc(plan?.notes || '')}</textarea></label>
      ${plan ? `<label class="check"><input type="checkbox" name="active" ${plan.is_active ? 'checked' : ''}><span>${esc(t('pm_active'))}</span></label>` : ''}
      ${eqList.length > 1 ? `<label class="check"><input type="checkbox" name="overwrite"><span>${esc(t('pm_overwrite'))}</span></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  const F = m.el.querySelector('#planF');
  const months = () => { const fr = F.freq.value; return fr === 'custom' ? [...F.querySelectorAll('[name=cm]:checked')].map((x) => +x.value) : monthsOf(fr, +F.start.value); };
  const sync = () => { const fr = F.freq.value; m.el.querySelector('#startBox').hidden = fr === 'custom'; m.el.querySelector('#customBox').hidden = fr !== 'custom';
    const ms = months(); m.el.querySelector('#planPrev').textContent = ms.length ? t('pm_months_are', { m: monthsText(ms) }) : t('pm_pick_months'); };
  F.addEventListener('change', sync); sync();
  F.onsubmit = async (ev) => {
    ev.preventDefault();
    const ms = months(); if (!ms.length) return toast(t('pm_pick_months'), 'err');
    const dd = F.due_day.value ? Math.min(28, Math.max(1, +F.due_day.value)) : null;
    const btn = F.querySelector('.btn.primary'); btn.disabled = true;
    const { data, error } = await sb.rpc('pm_set_plan', { p_equipment: eqList.map((e) => e.id), p_frequency: F.freq.value, p_months: ms, p_due_day: dd,
      p_provider: F.provider.value, p_notes: F.notes.value, p_active: F.active ? F.active.checked : true, p_overwrite: eqList.length === 1 || !!F.overwrite?.checked });
    btn.disabled = false;
    if (error) return fail(error);
    track('pm_plan', { n: data, freq: F.freq.value, months: ms, ecn: eqList.length === 1 ? eqList[0].ecn : undefined });
    toast(t('pm_plan_saved', { n: num(data) })); m.close(); onDone && onDone();
  };
}

// ---------- record a PM (planned task, or an extra one on a device) ----------
export function completeModal(task, onDone, eq) {
  const x = task || { equipment_id: eq.id, ecn: eq.ecn, equipment_name: eq.name, state: 'pending' };
  const me = state.profile?.full_name || '';
  const m = modal(t(task ? 'pm_record_title' : 'pm_extra_title', { ecn: x.ecn }), `
    <form class="stack" id="pmF" novalidate>
      <p><b>${esc(x.equipment_name)}</b>${task ? ` · ${esc(monthLabel(x.month))} ${pmChip(x.state)}` : ''}</p>
      <div class="seg" role="radiogroup">
        <label><input type="radio" name="st" value="completed" ${x.state !== 'skipped' ? 'checked' : ''}><span>${esc(t('pm_completed'))}</span></label>
        <label><input type="radio" name="st" value="skipped" ${x.state === 'skipped' ? 'checked' : ''}><span>${esc(t('pm_skipped'))}</span></label>
        ${task && canApprove(x.section) && (x.state === 'completed' || x.state === 'skipped') ? `<label><input type="radio" name="st" value="pending"><span>${esc(t('pm_reopen'))}</span></label>` : ''}
      </div>
      <div class="form-grid">
        <label class="field"><span>${esc(t('pm_done_date'))} *</span><input type="date" name="d" required max="${today()}" value="${x.done_at || today()}"></label>
        <label class="field"><span>${esc(t('pm_performed_by'))}</span><input name="by" maxlength="120" value="${esc(x.performed_by || me)}" placeholder="${esc(t('pm_performed_ph'))}"></label>
      </div>
      <label class="field"><span>${esc(t('pm_notes'))}</span><textarea name="notes" rows="3" maxlength="1000" placeholder="${esc(t('pm_notes_ph'))}">${esc(x.notes || '')}</textarea></label>
      <label class="field"><span>${esc(t('pm_attach'))}</span><input type="file" name="file" accept="application/pdf,image/*">
        ${x.report_name ? `<small class="muted">${esc(t('pm_current_file', { f: x.report_name }))}</small>` : `<small class="muted">${esc(t('pm_attach_hint'))}</small>`}</label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${ICON.check}<span>${esc(t('save'))}</span></button></div>
    </form>`);
  const F = m.el.querySelector('#pmF');
  F.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!F.d.value) return toast(t('pm_done_date') + ' *', 'err');
    if (F.d.value > today()) return toast(t('pm_future'), 'err');
    const btn = F.querySelector('.btn.primary'); btn.disabled = true;
    try {
      let path = null, name = null;
      const file = F.file.files[0];
      if (file) {
        if (file.size > 15 * 1024 * 1024) throw new Error(t('file_too_big'));
        const isImg = file.type.startsWith('image/');
        const blob = isImg ? await compressImage(file, 1800) : file;
        const ext = isImg ? 'jpg' : (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '');
        path = `${x.ecn}/${(x.month || F.d.value.slice(0, 7))}-${Date.now().toString(36)}.${ext}`;
        name = file.name.slice(0, 120);
        const up = await sb.storage.from('pm-reports').upload(path, blob, { contentType: isImg ? 'image/jpeg' : file.type || 'application/pdf' });
        if (up.error) throw up.error;
      }
      const st = F.st.value;
      const { error } = await sb.rpc('pm_complete', { p_task: task ? task.id : null, p_equipment: task ? null : x.equipment_id, p_done_at: F.d.value,
        p_performed_by: F.by.value, p_notes: F.notes.value, p_report_path: path, p_report_name: name, p_status: st });
      if (error) throw error;
      track('pm_' + (st === 'pending' ? 'reopen' : st), { ecn: x.ecn, month: x.month || F.d.value.slice(0, 7) });
      toast(t(st === 'completed' ? 'pm_saved' : 'saved')); m.close(); onDone && onDone();
    } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
}

export async function openReport(path) {
  const w = window.open('', '_blank');
  const { data, error } = await sb.storage.from('pm-reports').createSignedUrl(path, 600);
  if (error) { w && w.close(); return fail(error); }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}

async function exportPM(rows, label) {
  try {
    const X = await XLSX();
    const head = [t('ecn'), t('equipment_name'), t('branch'), t('department'), t('pm_month'), t('pm_due_by_col'), t('status'), t('pm_done_date'), t('pm_performed_by'), t('pm_provider'), t('pm_notes')];
    const data = rows.map((x) => [x.ecn, x.equipment_name, x.branch_code, state.lang === 'ar' ? x.department_name_ar : x.department_name_en, x.month, x.due_by, t('pm_' + x.state), x.done_at || '', x.performed_by || x.done_by_name || '', x.provider || '', x.notes || '']);
    const ws = X.utils.aoa_to_sheet([[`${HOSPITAL.name_en} — ${t('pm_title')} — ${label}`], [], head, ...data]);
    ws['!cols'] = head.map((_, i) => ({ wch: [16, 28, 8, 18, 10, 12, 12, 12, 20, 18, 40][i] }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'PM');
    X.writeFile(wb, `WEH-PM-${label.replace(/\s+/g, '-')}.xlsx`);
    track('export_pm', { n: rows.length, label });
  } catch (e) { fail(e); }
}
