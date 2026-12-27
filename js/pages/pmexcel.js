// Preventive maintenance through Excel: download the styled sheet (empty or filled with your devices),
// fill it, upload it back. Every row is checked before saving; unchanged rows are skipped.
import { sb, state, t, esc, num, ICON, modal, toast, fail, fetchAll, branchById, deptById, curSection, sectionLabel, can, track, inScope, hasSection, errMsg } from '../lib.js';
import { readXlsx, openTemplate, fillTemplate, download } from '../xlsxlite.js';
import { FREQS, monthsOf } from './pm.js';

const TEMPLATE = './WEH-MEMS-PM-Template.xlsx';
const SHEET_PLANS = 'خطط الصيانة', SHEET_REC = 'سجل الصيانات';
const FREQ_AR = { annual: 'سنوي', semi: 'نصف سنوي', every4: 'كل 4 شهور', quarterly: 'ربع سنوي', custom: 'شهور محددة' };
const today = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const ymNow = () => today().slice(0, 7);
const shiftYm = (ym, k) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 7); };
const clean = (v) => String(v ?? '').replace(/[\u200f\u200e]/g, '').trim();
const norm = (v) => clean(v).toLowerCase().replace(/[\s_\-–—.]+/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

// ---------- value parsers ----------
const FREQ_IN = {};
for (const k of FREQS) { [k, FREQ_AR[k], t('pmf_' + k)].forEach((x) => { FREQ_IN[norm(x)] = k; }); }
Object.assign(FREQ_IN, { [norm('Annual')]: 'annual', [norm('Yearly')]: 'annual', [norm('سنويا')]: 'annual', [norm('Semi-annual')]: 'semi', [norm('نص سنوي')]: 'semi',
  [norm('6 months')]: 'semi', [norm('كل 6 شهور')]: 'semi', [norm('Every 4 months')]: 'every4', [norm('Quarterly')]: 'quarterly', [norm('كل 3 شهور')]: 'quarterly',
  [norm('Custom')]: 'custom', [norm('مخصص')]: 'custom' });
const MONTH_IN = {};
const AR_M = ['يناير', 'فبراير', 'مارس', 'ابريل', 'مايو', 'يونيو', 'يوليو', 'اغسطس', 'سبتمبر', 'اكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_M = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
AR_M.forEach((x, i) => { MONTH_IN[norm(x)] = i + 1; }); EN_M.forEach((x, i) => { MONTH_IN[norm(x)] = i + 1; MONTH_IN[x.slice(0, 3)] = i + 1; });
function parseMonths(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1 && v <= 12 ? [v] : null;
  const parts = clean(v).split(/[,،;/|+\s]+/).filter(Boolean);
  const out = [];
  for (const p of parts) { const n = /^\d+$/.test(p) ? +p : MONTH_IN[norm(p)]; if (!n || n < 1 || n > 12) return null; out.push(n); }
  return [...new Set(out)].sort((a, b) => a - b);
}
function parseDate(v) {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  const s = clean(v);
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return 'bad';
}
function parseYm(v) {
  if (v === '' || v == null) return null;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 7);
  const m = clean(v).match(/^(\d{4})[-/.](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  const m2 = clean(v).match(/^(\d{1,2})[-/.](\d{4})$/); if (m2) return `${m2[2]}-${m2[1].padStart(2, '0')}`;
  return 'bad';
}
const yes = (v) => { const n = norm(v); if (n === '' ) return true; if (['نعم', 'ايوه', 'yes', 'y', 'true', '1', 'شغاله'].includes(n) || v === true) return true;
  if (['لا', 'no', 'n', 'false', '0', 'موقوفه'].includes(n) || v === false) return false; return null; };
const STATUS_IN = { [norm('تمت')]: 'completed', [norm('اتعملت')]: 'completed', [norm('تم')]: 'completed', completed: 'completed', done: 'completed',
  [norm('اتلغت')]: 'skipped', [norm('ملغيه')]: 'skipped', [norm('الغيت')]: 'skipped', skipped: 'skipped', cancelled: 'skipped', canceled: 'skipped' };

// ---------- columns ----------
const COLS = {
  plans: { ecn: /ecn/i, frequency: /التكرار|frequency/i, months: /الشهور|months/i, due_day: /يوم الاستحقاق|due/i, provider: /الشركه|الشركة|provider/i, notes: /ملاحظات|notes/i, active: /شغاله|شغالة|active/i },
  records: { ecn: /ecn/i, month: /شهر الصيانه|شهر الصيانة|^month|\nmonth|yyyy-mm$/i, done_at: /تاريخ التنفيذ|done/i, status: /الحاله|الحالة|status/i, performed_by: /نفذها|نفّذها|performed/i, notes: /ملاحظات|notes/i },
};
function findTable(sheet, kind) {
  const need = kind === 'plans' ? 'frequency' : 'done_at';
  for (let r = 0; r < Math.min(10, sheet.rows.length); r++) {
    const hdr = sheet.rows[r] || [];
    const map = {};
    hdr.forEach((h, i) => { const txt = clean(h); if (!txt) return; for (const [k, re] of Object.entries(COLS[kind])) if (map[k] === undefined && re.test(txt)) { map[k] = i; break; } });
    if (map.ecn !== undefined && map[need] !== undefined) return { hr: r, map };
  }
  return null;
}
const isExample = (row) => row.some((c) => String(c).includes('صف مثال'));

// ---------- analyse the uploaded file ----------
function analyse(book, eqByEcn) {
  const res = { plans: null, records: null };
  for (const kind of ['plans', 'records']) {
    const sheet = book.find((s) => s.name === (kind === 'plans' ? SHEET_PLANS : SHEET_REC) && findTable(s, kind)) || book.find((s) => findTable(s, kind));
    if (!sheet) continue;
    const { hr, map } = findTable(sheet, kind);
    const allowed = can(kind === 'plans' ? 'pm_plan' : 'pm_record');
    const items = []; let empty = 0;
    sheet.rows.slice(hr + 1).forEach((row, idx) => {
      if (!row.some((c) => clean(c) !== '') || isExample(row)) return;
      const g = (k) => (map[k] === undefined ? '' : row[map[k]]);
      const o = { row: hr + idx + 2, ecn: clean(g('ecn')).toUpperCase(), errs: [], warns: [] };
      if (!o.ecn) { if (kind === 'plans' ? !clean(g('frequency')) : !clean(g('done_at'))) { empty++; return; } o.errs.push(t('px_no_ecn')); }
      const eq = eqByEcn.get(o.ecn);
      if (o.ecn && !eq) o.errs.push(t('px_ecn_unknown'));
      o.eq = eq;
      if (eq && !(inScope(eq.branch_id) && hasSection(eq.section))) o.errs.push(t('px_out_of_scope'));
      if (!allowed) o.errs.push(t('px_no_perm_' + kind));
      if (kind === 'plans') {
        const fr = clean(g('frequency'));
        if (!fr) { empty++; return; }
        o.frequency = FREQ_IN[norm(fr)];
        if (!o.frequency) o.errs.push(t('px_bad_freq', { v: fr }));
        const ms = parseMonths(g('months'));
        if (clean(g('months')) && !ms) o.errs.push(t('px_bad_months', { v: clean(g('months')) }));
        if (o.frequency === 'custom') { if (!ms?.length) o.errs.push(t('px_custom_needs_months')); else o.months = ms; }
        else if (o.frequency) {
          const start = ms?.[0] || 1;
          o.months = monthsOf(o.frequency, start);
          if (!ms?.length) o.warns.push(t('px_start_jan'));
          else if (ms.length > 1 && ms.join() !== o.months.join()) o.warns.push(t('px_months_fixed', { m: o.months.join('، ') }));
        }
        const dd = clean(g('due_day'));
        if (dd) { const n = Number(dd); if (!Number.isInteger(n) || n < 1 || n > 28) o.errs.push(t('px_bad_day', { v: dd })); else o.due_day = n; }
        o.provider = clean(g('provider')).slice(0, 120); o.notes = clean(g('notes')).slice(0, 500);
        const a = yes(g('active')); if (a === null) o.errs.push(t('px_bad_active', { v: clean(g('active')) })); else o.active = a;
        o.show = [o.frequency ? FREQ_AR[o.frequency] : fr, (o.months || []).join('، '), o.due_day || '', o.provider].filter(Boolean).join(' · ');
      } else {
        const d = parseDate(g('done_at')); const st = clean(g('status'));
        if (!d && !st) { empty++; return; }   // not done yet
        if (!d) o.errs.push(t('px_no_date')); else if (d === 'bad') o.errs.push(t('px_bad_date', { v: clean(g('done_at')) }));
        else if (d > today()) o.errs.push(t('px_future_date')); else o.done_at = d;
        o.status = st ? STATUS_IN[norm(st)] : 'completed';
        if (!o.status) o.errs.push(t('px_bad_status', { v: st }));
        const m = parseYm(g('month')); if (m === 'bad') o.errs.push(t('px_bad_month', { v: clean(g('month')) })); else o.month = m;
        o.performed_by = clean(g('performed_by')).slice(0, 120); o.notes = clean(g('notes')).slice(0, 1000);
        o.show = [o.month || (o.done_at || '').slice(0, 7), o.done_at, o.status ? t('pm_' + o.status) : st, o.performed_by].filter(Boolean).join(' · ');
      }
      items.push(o);
    });
    res[kind] = { sheet: sheet.name, items, empty, ok: items.filter((x) => !x.errs.length) };
  }
  return res;
}

// ---------- export: the template filled with the user's devices, plans and this year's visits ----------
async function exportFilled(sec, btn) {
  btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = `<span class="spinner"></span><span>${esc(t('px_preparing'))}</span>`;
  try {
    const y = today().slice(0, 4);
    const [eqs, plans, tasks, zip] = await Promise.all([
      fetchAll(() => sb.from('equipment').select('id,ecn,name,model,branch_id,department_id,location,section,is_archived').eq('section', sec).eq('is_archived', false).order('ecn')),
      fetchAll(() => sb.from('pm_plans').select('equipment_id,frequency,months,due_day,provider,notes,is_active')),
      fetchAll(() => sb.from('v_pm').select('ecn,equipment_name,branch_code,branch_id,month,done_at,status,performed_by,notes,section').eq('section', sec).gte('month', `${y}-01`).lte('month', shiftYm(ymNow(), 2)).order('month').order('ecn')),
      openTemplate(TEMPLATE),
    ]);
    const mine = eqs.filter((e) => inScope(e.branch_id));
    const planOf = new Map(plans.map((p) => [p.equipment_id, p]));
    const prow = mine.map((e) => {
      const p = planOf.get(e.id); const b = branchById(e.branch_id); const d = deptById(e.department_id);
      return [e.ecn, e.name || '', e.model || '', b?.code || '', [d ? (d.name_ar || d.name_en) : '', e.location || ''].filter(Boolean).join(' · '),
        p ? FREQ_AR[p.frequency] || p.frequency : '', p ? (p.frequency === 'custom' ? p.months : p.months.slice(0, 1)).join(',') : '', p?.due_day || '',
        p?.provider || '', p?.notes || '', p ? (p.is_active ? 'نعم' : 'لا') : ''];
    });
    const rrow = tasks.filter((x) => inScope(x.branch_id)).map((x) => [x.ecn, x.equipment_name || '', x.branch_code || '', x.month,
      x.status === 'pending' ? '' : (x.done_at || ''), x.status === 'completed' ? 'تمت' : x.status === 'skipped' ? 'اتلغت' : '', x.performed_by || '', x.notes || '']);
    await fillTemplate(zip, SHEET_PLANS, prow);
    await fillTemplate(zip, SHEET_REC, rrow);
    await download(zip, `WEH-MEMS-PM-${sec === 'it' ? 'IT-' : ''}${today()}.xlsx`);
    track('pm_excel_export', { section: sec, devices: prow.length, visits: rrow.length });
    toast(t('px_exported', { d: num(prow.length), v: num(rrow.length) }));
  } catch (e) { fail(e); } finally { btn.disabled = false; btn.innerHTML = old; }
}

// ---------- the dialog ----------
export function pmExcel(onDone) {
  const sec = curSection();
  const m = modal(t('px_title'), `
    <div class="px">
      <p class="muted px-sub">${esc(t('px_sub', { s: sectionLabel(sec) }))}</p>
      <ol class="px-steps">
        <li><span class="px-n">1</span><div><b>${esc(t('px_s1'))}</b><small>${esc(t('px_s1_d'))}</small>
          <div class="row gap-s wrap"><button class="btn primary sm" id="pxFilled">${ICON.download}<span>${esc(t('px_filled'))}</span></button>
          <a class="btn sm" href="${TEMPLATE}" download>${ICON.file}<span>${esc(t('px_blank'))}</span></a></div></div></li>
        <li><span class="px-n">2</span><div><b>${esc(t('px_s2'))}</b><small>${esc(t('px_s2_d'))}</small></div></li>
        <li><span class="px-n">3</span><div><b>${esc(t('px_s3'))}</b><small>${esc(t('px_s3_d'))}</small>
          <label class="drop px-drop" id="pxDrop"><input type="file" id="pxFile" accept=".xlsx" hidden>${ICON.upload}<b>${esc(t('choose_file'))}</b><small class="muted">.xlsx</small></label></div></li>
      </ol>
      <div id="pxOut"></div>
    </div>`, { wide: true });
  const $m = (s) => m.el.querySelector(s);
  $m('#pxFilled').onclick = (e) => exportFilled(sec, e.currentTarget);
  const drop = $m('#pxDrop'), input = $m('#pxFile');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && handle(e.dataTransfer.files[0]); });
  input.onchange = () => input.files[0] && handle(input.files[0]);

  async function handle(file) {
    const out = $m('#pxOut');
    out.innerHTML = `<div class="loading"><span class="spinner"></span></div>`;
    try {
      const [book, eqs] = await Promise.all([
        readXlsx(await file.arrayBuffer()),
        fetchAll(() => sb.from('equipment').select('id,ecn,branch_id,section,is_archived').eq('is_archived', false)),
      ]);
      const eqByEcn = new Map(eqs.map((e) => [String(e.ecn).toUpperCase(), e]));
      const res = analyse(book, eqByEcn);
      if (!res.plans && !res.records) { out.innerHTML = `<div class="notice err">${esc(t('px_no_sheets'))}</div>`; return; }
      show(res, file.name);
    } catch (e) { out.innerHTML = ''; if (/XLSX_ONLY/.test(e.message)) toast(t('px_xlsx_only'), 'err'); else fail(e); }
  }

  function show(res, fname) {
    const out = $m('#pxOut');
    const card = (kind) => { const r = res[kind]; if (!r) return '';
      const bad = r.items.length - r.ok.length;
      return `<div class="px-card"><div class="px-ch"><b>${esc(t('px_k_' + kind))}</b>${r.sheet !== (kind === 'plans' ? SHEET_PLANS : SHEET_REC) ? `<small class="muted">${esc(r.sheet)}</small>` : ''}</div>
        <div class="px-nums"><span class="ok"><b>${num(r.ok.length)}</b>${esc(t('px_ready'))}</span><span class="${bad ? 'bad' : ''}"><b>${num(bad)}</b>${esc(t('px_errors'))}</span>
        <span><b>${num(r.empty)}</b>${esc(t(kind === 'plans' ? 'px_empty_plans' : 'px_empty_rec'))}</span></div></div>`; };
    const rows = ['plans', 'records'].flatMap((k) => (res[k]?.items || []).map((x) => ({ ...x, kind: k })));
    const draw = (onlyBad) => rows.filter((x) => !onlyBad || x.errs.length || x.warns.length).slice(0, 400).map((x) => `<tr class="${x.errs.length ? 'row-err' : x.warns.length ? 'row-warn' : ''}" data-k="${x.kind}" data-r="${x.row}">
      <td class="muted">${esc(t('px_k_' + x.kind))} · ${x.row}</td><td><span class="ecn">${esc(x.ecn || '—')}</span></td><td>${esc(x.show || '')}</td>
      <td class="px-res">${x.errs.length ? `<b class="bad">${esc(x.errs.join(' · '))}</b>` : x.warns.length ? `<span class="warn">${esc(x.warns.join(' · '))}</span>` : '<span class="okc">✓</span>'}</td></tr>`).join('');
    const total = (res.plans?.ok.length || 0) + (res.records?.ok.length || 0);
    const anyIssue = rows.some((x) => x.errs.length || x.warns.length);
    out.innerHTML = `<div class="px-result">
      <div class="px-file">${ICON.file}<b>${esc(fname)}</b></div>
      <div class="px-cards">${card('plans')}${card('records')}</div>
      <div class="row gap-s wrap px-act"><button class="btn primary" id="pxSave" ${total ? '' : 'disabled'}>${ICON.check}<span>${esc(t('px_save', { n: num(total) }))}</span></button>
        ${anyIssue ? `<label class="check"><input type="checkbox" id="pxOnly" checked><span>${esc(t('px_only_issues'))}</span></label>` : ''}</div>
      <div id="pxProg"></div>
      ${rows.length ? `<div class="table-wrap px-table"><table class="table"><thead><tr><th>${esc(t('px_row'))}</th><th>ECN</th><th>${esc(t('px_what'))}</th><th>${esc(t('result'))}</th></tr></thead>
        <tbody id="pxBody">${draw(anyIssue)}</tbody></table></div>` : ''}
    </div>`;
    $m('#pxOnly') && ($m('#pxOnly').onchange = (e) => { $m('#pxBody').innerHTML = draw(e.target.checked); });
    $m('#pxSave').onclick = () => save(res);
  }

  async function save(res) {
    const btn = $m('#pxSave'); btn.disabled = true;
    const prog = $m('#pxProg');
    const sum = { saved: 0, unchanged: 0, error: 0 }; const errs = [];
    const jobs = [];
    if (res.plans?.ok.length) jobs.push(['plans', res.plans.ok.map((o) => ({ row: o.row, ecn: o.ecn, frequency: o.frequency, months: o.months, due_day: o.due_day ?? null, provider: o.provider, notes: o.notes, active: o.active }))]);
    if (res.records?.ok.length) jobs.push(['records', res.records.ok.map((o) => ({ row: o.row, ecn: o.ecn, month: o.month || '', done_at: o.done_at, status: o.status, performed_by: o.performed_by, notes: o.notes }))]);
    const all = jobs.reduce((n, j) => n + j[1].length, 0); let done = 0;
    try {
      for (const [kind, list] of jobs) {
        for (let i = 0; i < list.length; i += 200) {
          const chunk = list.slice(i, i + 200);
          const { data, error } = await sb.rpc('pm_import', { p_kind: kind, p_rows: chunk });
          if (error) throw error;
          for (const r of data || []) {
            sum[r.result] = (sum[r.result] || 0) + 1;
            if (r.result === 'error') errs.push({ kind, row: r.row, msg: r.msg });
            const tr = $m(`#pxBody tr[data-k="${kind}"][data-r="${r.row}"] .px-res`);
            if (tr) tr.innerHTML = r.result === 'error' ? `<b class="bad">${esc(srvMsg(r.msg))}</b>` : r.result === 'unchanged' ? `<span class="muted">${esc(t('px_unchanged'))}</span>` : `<span class="okc">✓ ${esc(t('px_saved_one'))}</span>`;
          }
          done += chunk.length;
          prog.innerHTML = `<div class="progress"><i style="width:${(done / all) * 100}%"></i></div>`;
        }
      }
      prog.innerHTML = `<div class="px-done">
        <span class="ok"><b>${num(sum.saved)}</b>${esc(t('px_saved'))}</span><span><b>${num(sum.unchanged)}</b>${esc(t('px_unchanged'))}</span>
        <span class="${sum.error ? 'bad' : ''}"><b>${num(sum.error)}</b>${esc(t('px_errors'))}</span></div>
        ${errs.length ? `<div class="notice err">${errs.slice(0, 12).map((e) => esc(`${t('px_k_' + e.kind)} · ${t('px_row')} ${e.row}: ${srvMsg(e.msg)}`)).join('<br>')}${errs.length > 12 ? '<br>…' : ''}</div>` : ''}`;
      if ($m('#pxOnly')) { $m('#pxOnly').checked = false; }
      track('pm_excel_import', { section: curSection(), saved: sum.saved, unchanged: sum.unchanged, errors: sum.error });
      toast(t('px_import_done', { n: num(sum.saved) }));
      onDone && onDone();
    } catch (e) { fail(e); btn.disabled = false; }
  }
  return m;
}
const srvMsg = (m) => m === 'ecn_not_found' ? t('px_ecn_unknown') : m === 'no_permission' ? t('px_out_of_scope') : errMsg({ message: m });
