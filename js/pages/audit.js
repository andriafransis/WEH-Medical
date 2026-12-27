import { sb, t, esc, $, $$, num, fmtDateTime, ICON, XLSX, fail, track, state, statusLabel } from '../lib.js';
import { diffHtml } from './details.js';

const ACTIONS = ['create', 'update', 'status_change', 'transfer', 'archive', 'permission_change'];
const TABLES = ['equipment', 'branches', 'floors', 'rooms', 'room_types', 'departments', 'categories', 'profiles', 'ecn_settings', 'app_settings'];
const PAGE = 100;

export const ACTIVITY = ['login', 'login_failed', 'logout', 'unlock', 'view', 'equipment_create', 'equipment_edit', 'status_change', 'transfer', 'archive', 'unarchive',
  'fault_report', 'fault_update', 'scan', 'print_labels', 'print_sheet', 'print_test', 'open_labels', 'export_excel', 'report', 'report_excel', 'report_print', 'import_excel',
  'user_create', 'user_update', 'user_password_reset', 'password_change', 'biometric_on', 'biometric_off', 'push_on', 'push_off', 'switch_section', 'install_app', 'pm_plan', 'pm_completed', 'pm_skipped', 'pm_reopen', 'export_pm', 'print_pm', 'export_faults',
  'branch_add', 'branch_edit', 'floor_add', 'floor_edit', 'room_add', 'room_edit', 'list_add', 'list_edit', 'settings_label', 'ecn_settings', 'settings_brand'];
const deviceName = (ua) => {
  if (!ua) return '—';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || ua.slice(0, 40);
};
function detailText(a) {
  const d = a.details || {};
  if (a.action === 'view') return d.title || a.page || '';
  if (a.action === 'login' || a.action === 'unlock') return t(d.method === 'biometric' ? 'act2_by_bio' : 'act2_by_pw');
  if (a.action === 'status_change') return `${d.ecn || ''}: ${d.from ? statusLabel(d.from) : ''} → ${d.to ? statusLabel(d.to) : ''}${d.reason ? ' · ' + d.reason : ''}`;
  const parts = [];
  for (const [k, v] of Object.entries(d)) {
    if (v === null || v === undefined || v === '' || typeof v === 'object') continue;
    parts.push(k === 'ecn' || k === 'ref' || k === 'code' || k === 'user' ? String(v) : `${t('dk_' + k) !== 'dk_' + k ? t('dk_' + k) : k}: ${v}`);
  }
  if (Array.isArray(d.ecns) && d.ecns.length) parts.push(d.ecns.slice(0, 5).join('، ') + (d.ecns.length > 5 ? '…' : ''));
  return parts.join(' · ');
}

export async function render(view, _a, ctx) {
  const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || 'activity';
  if (tab === 'activity') return renderActivity(view, ctx);
  return renderChanges(view, ctx);
}

const tabsHtml = (on) => `<div class="tabs" role="tablist">
  <a class="tab ${on === 'activity' ? 'on' : ''}" href="#/audit?tab=activity" role="tab">${esc(t('activity_log'))}</a>
  <a class="tab ${on === 'changes' ? 'on' : ''}" href="#/audit?tab=changes" role="tab">${esc(t('data_changes'))}</a></div>`;

async function renderActivity(view, ctx) {
  ctx.setTitle(t('activity_log'));
  const f = { user: '', action: '', from: '', to: '', q: '', hideViews: false };
  let page = 0, lastRows = [];
  const { data: people } = await sb.from('profiles').select('id,full_name,email').order('full_name');
  if (!ctx.isCurrent()) return;
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('audit_title'))}</h1><p class="muted">${esc(t('activity_sub'))}</p></div>
      <button class="btn" id="actXls" data-need="export">${ICON.download}<span>Excel</span></button></div>
    ${tabsHtml('activity')}
    <div class="today-strip" id="today"></div>
    <div class="panel filters"><div class="filter-grid">
      <label class="field sm"><span>${esc(t('user'))}</span><select id="aU"><option value="">${esc(t('all'))}</option>${(people || []).map((p) => `<option value="${p.id}">${esc(p.full_name || p.email)}</option>`).join('')}<option value="__none">${esc(t('act2_login_failed'))}</option></select></label>
      <label class="field sm"><span>${esc(t('action'))}</span><select id="aA"><option value="">${esc(t('all'))}</option>${ACTIVITY.map((x) => `<option value="${x}">${esc(t('act2_' + x))}</option>`).join('')}</select></label>
      <label class="field sm"><span>${esc(t('date_from'))}</span><input type="date" id="aF"></label>
      <label class="field sm"><span>${esc(t('date_to'))}</span><input type="date" id="aTo"></label>
      <label class="field sm"><span>${esc(t('search'))}</span><input id="aQ" type="search" placeholder="${esc(t('act_search_ph'))}"></label>
      <label class="check sm"><input type="checkbox" id="aHide"><span>${esc(t('hide_views'))}</span></label>
    </div></div>
    <div class="panel flush"><div class="table-wrap"><table class="table act-table"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('user'))}</th><th>${esc(t('action'))}</th>
      <th>${esc(t('details'))}</th><th class="hide-sm">${esc(t('device'))}</th><th class="hide-sm">IP</th></tr></thead><tbody id="aBody"></tbody></table></div>
      <div class="pager" id="aPager"></div></div>`;
  const PAGE = 100;
  const query = (from, to) => {
    let q = sb.from('activity_log').select('*', { count: 'exact' }).order('created_at', { ascending: false });
    if (f.user === '__none') q = q.is('user_id', null); else if (f.user) q = q.eq('user_id', f.user);
    if (f.action) q = q.eq('action', f.action);
    if (f.hideViews && !f.action) q = q.neq('action', 'view');
    if (f.from) q = q.gte('created_at', f.from);
    if (f.to) q = q.lte('created_at', f.to + 'T23:59:59');
    if (f.q) q = q.or(`user_name.ilike.%${f.q.replace(/[,()%]/g, ' ')}%,page.ilike.%${f.q.replace(/[,()%]/g, ' ')}%,details_text.ilike.%${f.q.replace(/[,()%]/g, ' ')}%`);
    return q.range(from, to);
  };
  const load = async () => {
    $('#aBody').innerHTML = `<tr><td colspan="6"><div class="loading"><span class="spinner"></span></div></td></tr>`;
    const { data, error, count } = await query(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    if (!ctx.isCurrent()) return;
    lastRows = data;
    $('#aBody').innerHTML = data.length ? data.map((a) => `<tr class="act-${a.action}">
        <td class="nowrap">${fmtDateTime(a.created_at)}</td>
        <td><b>${esc(a.user_name || '—')}</b></td>
        <td><span class="act-chip a-${esc(a.action.split('_')[0])}">${esc(t('act2_' + a.action) !== 'act2_' + a.action ? t('act2_' + a.action) : a.action)}</span></td>
        <td class="changes">${esc(detailText(a))}</td>
        <td class="hide-sm nowrap">${esc(deviceName(a.device))}</td><td class="hide-sm mono">${esc(a.ip || '—')}</td></tr>`).join('')
      : `<tr><td colspan="6"><div class="empty"><p>${esc(t('no_data'))}</p></div></td></tr>`;
    const pages = Math.max(1, Math.ceil((count || 0) / PAGE));
    $('#aPager').innerHTML = `<button class="btn sm" ${page === 0 ? 'disabled' : ''} data-p="-1">${esc(t('prev'))}</button>
      <span>${num(page + 1)} / ${num(pages)} · ${num(count || 0)} ${esc(t('records'))}</span>
      <button class="btn sm" ${page >= pages - 1 ? 'disabled' : ''} data-p="1">${esc(t('next'))}</button>`;
    $$('#aPager [data-p]').forEach((b) => b.onclick = () => { page += Number(b.dataset.p); load().catch(fail); });
  };
  // today at a glance: who signed in, how many actions, failed sign-ins
  (async () => {
    const day = new Date(); day.setHours(0, 0, 0, 0);
    const { data } = await sb.from('activity_log').select('user_name,action,user_id').gte('created_at', day.toISOString()).limit(5000);
    if (!ctx.isCurrent() || !data) return;
    const users = new Set(data.filter((x) => x.user_id).map((x) => x.user_name));
    const acts = data.filter((x) => !['view', 'login', 'logout', 'unlock', 'login_failed'].includes(x.action)).length;
    const failed = data.filter((x) => x.action === 'login_failed').length;
    $('#today').innerHTML = `<span><b>${num(users.size)}</b> ${esc(t('users_today'))}</span><span><b>${num(acts)}</b> ${esc(t('actions_today'))}</span>
      <span class="${failed ? 'bad' : ''}"><b>${num(failed)}</b> ${esc(t('failed_today'))}</span>
      <span class="muted">${esc([...users].slice(0, 8).join('، '))}</span>`;
  })();
  const on = (id, k, ev = 'onchange') => $(id)[ev] = (e) => { f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value.trim(); page = 0; load().catch(fail); };
  on('#aU', 'user'); on('#aA', 'action'); on('#aF', 'from'); on('#aTo', 'to'); on('#aHide', 'hideViews');
  let deb; $('#aQ').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => { f.q = e.target.value.trim(); page = 0; load().catch(fail); }, 300); };
  $('#actXls').onclick = async () => {
    const { data, error } = await query(0, 4999); if (error) return fail(error);
    const X = await XLSX();
    const aoa = [[`Watany Eye Hospital — ${t('activity_log')}`], [`${t('generated_at')}: ${new Date().toLocaleString()}`], [],
      [t('date'), t('user'), t('action'), t('details'), t('page_col'), t('device'), 'IP'],
      ...data.map((a) => [a.created_at.replace('T', ' ').slice(0, 19), a.user_name || '', t('act2_' + a.action), detailText(a), a.page || '', deviceName(a.device), a.ip || ''])];
    const ws = X.utils.aoa_to_sheet(aoa); ws['!cols'] = [20, 20, 22, 50, 22, 18, 16].map((w) => ({ wch: w }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Activity'); X.writeFile(wb, `WEH-MEMS-Activity-${new Date().toISOString().slice(0, 10)}.xlsx`);
    track('export_excel', { list: 'activity', rows: data.length });
  };
  await load();
}

async function renderChanges(view, ctx) {
  ctx.setTitle(t('nav_audit'));
  const f = { table: '', action: '', from: '', to: '', q: '' };
  let page = 0;
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('audit_title'))}</h1><p class="muted">${esc(t('audit_sub'))}</p></div></div>
    ${tabsHtml('changes')}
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
