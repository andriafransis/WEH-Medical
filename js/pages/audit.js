import { sb, t, esc, $, $$, num, fmtDateTime, ICON } from '../lib.js';
import { diffHtml } from './details.js';

const ACTIONS = ['create', 'update', 'status_change', 'transfer', 'archive', 'permission_change'];
const TABLES = ['equipment', 'branches', 'floors', 'rooms', 'room_types', 'departments', 'categories', 'profiles', 'ecn_settings'];
const PAGE = 100;

export async function render(view, _a, ctx) {
  ctx.setTitle(t('nav_audit'));
  const f = { table: '', action: '', from: '', to: '', q: '' };
  let page = 0;
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('audit_title'))}</h1><p class="muted">${esc(t('audit_sub'))}</p></div></div>
    <div class="panel"><div class="filter-grid">
      <label class="field sm"><span>${esc(t('section'))}</span><select id="aT"><option value="">${esc(t('all'))}</option>${TABLES.map((x) => `<option value="${x}">${esc(t('tbl_' + x))}</option>`).join('')}</select></label>
      <label class="field sm"><span>${esc(t('action'))}</span><select id="aA"><option value="">${esc(t('all'))}</option>${ACTIONS.map((x) => `<option value="${x}">${esc(t('act_' + x))}</option>`).join('')}</select></label>
      <label class="field sm"><span>${esc(t('date_from'))}</span><input type="date" id="aF"></label>
      <label class="field sm"><span>${esc(t('date_to'))}</span><input type="date" id="aTo"></label>
      <label class="field sm"><span>${esc(t('user_email'))}</span><input id="aQ" type="search" dir="ltr"></label>
    </div></div>
    <div class="panel flush"><div class="table-wrap"><table class="table"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('section'))}</th><th>${esc(t('action'))}</th>
      <th>${esc(t('record'))}</th><th>${esc(t('changes'))}</th><th>${esc(t('by'))}</th></tr></thead><tbody id="aBody"></tbody></table></div>
      <div class="pager" id="aPager"></div></div>`;

  const load = async () => {
    $('#aBody').innerHTML = `<tr><td colspan="6"><div class="loading"><span class="spinner"></span></div></td></tr>`;
    let q = sb.from('audit_log').select('*', { count: 'exact' }).order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (f.table) q = q.eq('table_name', f.table);
    if (f.action) q = q.eq('action', f.action);
    if (f.from) q = q.gte('created_at', f.from);
    if (f.to) q = q.lte('created_at', f.to + 'T23:59:59');
    if (f.q) q = q.ilike('user_email', `%${f.q}%`);
    const { data, error, count } = await q;
    if (error) throw error;
    if (!ctx.isCurrent()) return;
    const eqIds = [...new Set(data.map((x) => x.equipment_id).filter(Boolean))];
    const eqs = {};
    if (eqIds.length) {
      const r = await sb.from('equipment').select('id,ecn,name').in('id', eqIds);
      (r.data || []).forEach((e) => eqs[e.id] = e);
    }
    $('#aBody').innerHTML = data.length ? data.map((x) => {
      const e = eqs[x.equipment_id];
      const rec = e ? `<a class="ecn" href="#/e/${encodeURIComponent(e.ecn)}">${esc(e.ecn)}</a><div class="muted">${esc(e.name)}</div>`
        : esc((x.new_data && (x.new_data.code || x.new_data.name_en || x.new_data.email)) || (x.old_data && (x.old_data.code || x.old_data.name_en || x.old_data.email)) || '');
      return `<tr><td class="nowrap">${fmtDateTime(x.created_at)}</td><td>${esc(t('tbl_' + x.table_name))}</td><td>${esc(t('act_' + x.action))}</td>
        <td>${rec}</td><td class="changes">${diffHtml(x)}</td><td dir="ltr">${esc(x.user_email || t('system'))}</td></tr>`;
    }).join('') : `<tr><td colspan="6"><div class="empty"><p>${esc(t('no_data'))}</p></div></td></tr>`;
    const pages = Math.max(1, Math.ceil((count || 0) / PAGE));
    $('#aPager').innerHTML = `<button class="btn sm" ${page === 0 ? 'disabled' : ''} data-p="-1">${esc(t('prev'))}</button>
      <span>${num(page + 1)} / ${num(pages)} · ${num(count || 0)} ${esc(t('records'))}</span>
      <button class="btn sm" ${page >= pages - 1 ? 'disabled' : ''} data-p="1">${esc(t('next'))}</button>`;
    $$('#aPager [data-p]').forEach((b) => b.onclick = () => { page += Number(b.dataset.p); load(); });
  };
  const on = (id, k) => $(id).onchange = (e) => { f[k] = e.target.value.trim(); page = 0; load(); };
  on('#aT', 'table'); on('#aA', 'action'); on('#aF', 'from'); on('#aTo', 'to'); on('#aQ', 'q');
  await load();
}
