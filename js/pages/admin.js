import { sb, state, t, esc, $, $$, nm, options, num, fmtDate, ROLES, isAdmin, modal, toast, fail, loadRefs, ICON, branchById, toLogin, showLogin } from '../lib.js';

export async function render(view, { tab }, ctx) {
  const titles = { branches: t('nav_branches'), lists: t('nav_lists'), users: t('nav_users'), ecn: t('nav_ecn') };
  ctx.setTitle(titles[tab]);
  await loadRefs();
  if (!ctx.isCurrent()) return;
  const again = () => render(view, { tab }, ctx);
  if (tab === 'branches') return branches(view, again);
  if (tab === 'lists') return lists(view, again);
  if (tab === 'users') return users(view, again, ctx);
  if (tab === 'ecn') return ecn(view, again);
}

// ---------------- Branches ----------------
async function branches(view, again) {
  const { data: counts, error } = await sb.rpc('dashboard_stats', { p_branch: null });
  if (error) throw error;
  const n = Object.fromEntries((counts.by_branch || []).map((b) => [b.id, b.total]));
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_branches'))}</h1><p class="muted">${esc(t('branches_sub'))}</p></div>
      <button class="btn primary" id="addBranch">${ICON.plus}<span>${esc(t('add_branch'))}</span></button></div>
    <div class="panel flush"><div class="table-wrap"><table class="table"><thead><tr>
      <th>${esc(t('code'))}</th><th>${esc(t('name_ar'))}</th><th>${esc(t('name_en'))}</th><th>${esc(t('address'))}</th><th>${esc(t('devices'))}</th><th>${esc(t('active'))}</th><th></th></tr></thead>
      <tbody>${state.branches.map((b) => `<tr><td><span class="code">${esc(b.code)}</span></td><td>${esc(b.name_ar)}</td><td>${esc(b.name_en)}</td>
        <td>${esc(b.address || '—')}</td><td>${num(n[b.id] || 0)}</td><td>${b.is_active ? '✓' : '—'}</td>
        <td><button class="btn sm" data-edit="${b.id}">${ICON.edit}<span>${esc(t('edit'))}</span></button></td></tr>`).join('')}</tbody></table></div></div>`;
  $('#addBranch').onclick = () => branchModal(null, again);
  $$('[data-edit]').forEach((b) => b.onclick = () => branchModal(branchById(b.dataset.edit), again));
}
function branchModal(b, again) {
  const m = modal(b ? t('edit_branch') : t('add_branch'), `
    <form class="stack" id="bf">
      <label class="field"><span>${esc(t('code'))} *</span><input name="code" required pattern="[A-Za-z]{2,5}" maxlength="5" dir="ltr" value="${esc(b?.code || '')}" ${b ? 'disabled' : ''}>
        <small class="muted">${esc(b ? t('code_locked') : t('code_hint'))}</small></label>
      <label class="field"><span>${esc(t('name_ar'))} *</span><input name="name_ar" required value="${esc(b?.name_ar || '')}"></label>
      <label class="field"><span>${esc(t('name_en'))} *</span><input name="name_en" required dir="ltr" value="${esc(b?.name_en || '')}"></label>
      <label class="field"><span>${esc(t('address'))}</span><input name="address" value="${esc(b?.address || '')}"></label>
      ${b ? `<label class="check"><input type="checkbox" name="is_active" ${b.is_active ? 'checked' : ''}><span>${esc(t('active'))}</span></label>` : ''}
      ${!b ? `<label class="check"><input type="checkbox" name="copy_depts" checked><span>${esc(t('copy_depts'))}</span></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#bf').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const rec = { name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(), address: f.address.value.trim() || null };
    let res;
    if (b) { rec.is_active = f.is_active.checked; res = await sb.from('branches').update(rec).eq('id', b.id); }
    else {
      rec.code = f.code.value.trim().toUpperCase();
      res = await sb.from('branches').insert(rec).select().single();
      if (!res.error && f.copy_depts.checked) {
        const names = [...new Map(state.departments.map((d) => [d.name_en, d])).values()];
        if (names.length) {
          const r2 = await sb.from('departments').insert(names.map((d) => ({ branch_id: res.data.id, name_en: d.name_en, name_ar: d.name_ar })));
          if (r2.error) fail(r2.error);
        }
      }
    }
    if (res.error) return fail(res.error);
    m.close(); toast(t('saved')); again();
  };
}

// ---------------- Categories & departments ----------------
function lists(view, again) {
  const br = sessionStorage.getItem('neh.listBranch') || state.branches[0]?.id;
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_lists'))}</h1><p class="muted">${esc(t('lists_sub'))}</p></div></div>
    <div class="grid-2">
      <div class="panel"><div class="panel-head"><h2>${esc(t('categories'))}</h2>
        ${isAdmin() ? `<button class="btn sm" id="addCat">${ICON.plus}<span>${esc(t('add'))}</span></button>` : ''}</div>
        <ul class="list-edit">${state.categories.map((c) => itemRow(c, 'cat')).join('')}</ul></div>
      <div class="panel"><div class="panel-head"><h2>${esc(t('departments'))}</h2>
        <select id="lBranch" class="select sm" aria-label="${esc(t('branch'))}">${options(state.branches, br)}</select>
        <button class="btn sm" id="addDept">${ICON.plus}<span>${esc(t('add'))}</span></button></div>
        <ul class="list-edit">${state.departments.filter((d) => d.branch_id === br).map((d) => itemRow(d, 'dept')).join('')}</ul></div>
    </div>`;
  $('#lBranch').onchange = (e) => { sessionStorage.setItem('neh.listBranch', e.target.value); again(); };
  $('#addCat') && ($('#addCat').onclick = () => itemModal('categories', null, {}, again));
  $('#addDept').onclick = () => itemModal('departments', null, { branch_id: br }, again);
  $$('[data-cat]').forEach((b) => b.onclick = () => itemModal('categories', state.categories.find((c) => c.id === b.dataset.cat), {}, again));
  $$('[data-dept]').forEach((b) => b.onclick = () => itemModal('departments', state.departments.find((c) => c.id === b.dataset.dept), {}, again));
}
function itemRow(x, kind) {
  const editable = isAdmin();
  return `<li class="${x.is_active ? '' : 'inactive'}"><div><b>${esc(x.name_ar)}</b><small class="muted">${esc(x.name_en)}</small></div>
    ${x.is_active ? '' : `<span class="tag">${esc(t('inactive'))}</span>`}
    ${editable ? `<button class="icon-btn" data-${kind}="${x.id}" aria-label="${esc(t('edit'))} ${esc(x.name_en)}">${ICON.edit}</button>` : ''}</li>`;
}
function itemModal(table, x, extra, again) {
  const m = modal(x ? t('edit') : t('add'), `
    <form class="stack" id="if">
      <label class="field"><span>${esc(t('name_ar'))} *</span><input name="name_ar" required value="${esc(x?.name_ar || '')}"></label>
      <label class="field"><span>${esc(t('name_en'))} *</span><input name="name_en" required dir="ltr" value="${esc(x?.name_en || '')}"></label>
      ${x ? `<label class="check"><input type="checkbox" name="is_active" ${x.is_active ? 'checked' : ''}><span>${esc(t('active'))}</span></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#if').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const rec = { name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(), ...extra };
    const res = x ? await sb.from(table).update({ ...rec, is_active: f.is_active.checked }).eq('id', x.id) : await sb.from(table).insert(rec);
    if (res.error) return fail(res.error);
    m.close(); toast(t('saved')); again();
  };
}

// ---------------- Users ----------------
async function users(view, again, ctx) {
  const { data, error } = await sb.from('profiles').select('*').order('created_at');
  if (error) throw error;
  if (!ctx.isCurrent()) return;
  const pending = data.filter((u) => !u.is_active).length;
  const canTouch = (u) => isAdmin() || u.role !== 'super_admin';
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_users'))}</h1><p class="muted">${esc(t('users_sub'))}</p></div>
      <button class="btn primary" id="addUser">${ICON.plus}<span>${esc(t('add_user'))}</span></button></div>
    ${pending ? `<div class="notice warn">${esc(t('users_pending', { n: num(pending) }))}</div>` : ''}
    <div class="panel flush"><div class="table-wrap"><table class="table"><thead><tr>
      <th>${esc(t('full_name'))}</th><th>${esc(t('username'))}</th><th>${esc(t('role'))}</th><th>${esc(t('branches'))}</th><th>${esc(t('active'))}</th><th></th></tr></thead>
      <tbody>${data.map((u) => `<tr class="${u.is_active ? '' : 'pending'}"><td><b>${esc(u.full_name || '—')}</b></td><td dir="ltr">${esc(showLogin(u.email))}</td>
        <td>${esc(t('role_' + u.role))}${u.can_manage_users ? ` <span class="tag ok">${esc(t('can_create_users_short'))}</span>` : ''}</td>
        <td>${u.branch_ids && u.role !== 'super_admin' && u.role !== 'manager' ? u.branch_ids.map((id) => `<span class="code">${esc(branchById(id)?.code || '?')}</span>`).join(' ') : esc(t('all'))}</td>
        <td>${u.is_active ? '✓' : `<span class="tag warn">${esc(t('pending'))}</span>`}</td>
        <td class="nowrap">${canTouch(u) ? `<button class="btn sm" data-u="${u.id}">${ICON.edit}<span>${esc(t('permissions'))}</span></button>
          <button class="btn sm" data-pw="${u.id}">${ICON.shield}<span>${esc(t('password'))}</span></button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>
    <div class="panel"><h2>${esc(t('add_user_how'))}</h2><p class="muted">${esc(t('add_user_steps'))}</p></div>`;
  $('#addUser').onclick = () => userModal(null, again);
  $$('[data-u]').forEach((b) => b.onclick = () => userModal(data.find((u) => u.id === b.dataset.u), again));
  $$('[data-pw]').forEach((b) => b.onclick = () => passwordModal(data.find((u) => u.id === b.dataset.pw)));
}

function userModal(u, again) {
  const isNew = !u;
  const self = !isNew && u.id === state.profile.id;
  const roles = ROLES.filter((r) => isAdmin() || r !== 'super_admin');
  const m = modal(isNew ? t('add_user') : t('permissions') + ' · ' + (u.full_name || showLogin(u.email)), `
    <form class="stack" id="uf">
      <label class="field"><span>${esc(t('full_name'))} *</span><input name="full_name" required value="${esc(u?.full_name || '')}"></label>
      ${isNew ? `
      <label class="field"><span>${esc(t('username'))} *</span><input name="login" required dir="ltr" autocapitalize="none" spellcheck="false" placeholder="amr">
        <small class="muted">${esc(t('username_hint'))}</small></label>
      <label class="field"><span>${esc(t('password'))} *</span><input name="password" required minlength="6" dir="ltr" autocomplete="new-password"></label>` : ''}
      <label class="field"><span>${esc(t('role'))}</span><select name="role" ${self ? 'disabled' : ''}>${options(roles.map((r) => ({ id: r })), u?.role || 'technician', { label: (x) => t('role_' + x.id) })}</select></label>
      <p class="hint" id="roleHint"></p>
      <fieldset class="field" id="brSet"><legend>${esc(t('allowed_branches'))}</legend>
        <label class="check"><input type="checkbox" name="all_br" ${!u?.branch_ids ? 'checked' : ''}><span>${esc(t('all_branches'))}</span></label>
        <div class="row gap-s wrap" id="brList">${state.branches.map((b) => `<label class="check"><input type="checkbox" name="br" value="${b.id}" ${u?.branch_ids?.includes(b.id) ? 'checked' : ''}><span>${esc(b.code)} · ${esc(nm(b))}</span></label>`).join('')}</div>
      </fieldset>
      <div id="techSet" class="stack">
        <label class="check"><input type="checkbox" name="can_add" ${isNew || u.can_add ? 'checked' : ''}><span>${esc(t('perm_can_add'))}</span></label>
        <label class="check"><input type="checkbox" name="can_change_status" ${isNew || u.can_change_status ? 'checked' : ''}><span>${esc(t('perm_can_status'))}</span></label>
      </div>
      ${isAdmin() ? `<label class="check" id="mgrSet"><input type="checkbox" name="can_manage_users" ${u?.can_manage_users ? 'checked' : ''}><span>${esc(t('perm_can_users'))}</span></label>` : ''}
      ${isNew ? '' : `<label class="check"><input type="checkbox" name="is_active" ${u.is_active ? 'checked' : ''} ${self ? 'disabled' : ''}><span>${esc(t('account_active'))}</span></label>`}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  const f = m.el.querySelector('#uf');
  const sync = () => {
    const r = f.role.value;
    m.el.querySelector('#roleHint').textContent = t('role_desc_' + r);
    m.el.querySelector('#brSet').hidden = r === 'super_admin' || r === 'manager';
    m.el.querySelector('#techSet').hidden = r !== 'technician';
    const mg = m.el.querySelector('#mgrSet'); if (mg) mg.hidden = r !== 'manager';
    m.el.querySelector('#brList').hidden = f.all_br.checked;
  };
  f.role.onchange = sync; f.all_br.onchange = sync; sync();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const r = f.role.value;
    const brs = [...f.querySelectorAll('[name=br]:checked')].map((x) => x.value);
    const branchIds = (r === 'super_admin' || r === 'manager' || f.all_br.checked) ? null : brs;
    if (branchIds && !branchIds.length) { toast(t('pick_branch'), 'err'); return; }
    const btn = f.querySelector('.primary'); btn.disabled = true;
    const common = { p_full_name: f.full_name.value.trim(), p_role: r, p_branch_ids: branchIds,
      p_can_add: f.can_add.checked, p_can_change_status: f.can_change_status.checked,
      p_can_manage_users: f.can_manage_users ? f.can_manage_users.checked : null };
    const res = isNew
      ? await sb.rpc('admin_create_user', { p_email: toLogin(f.login.value), p_password: f.password.value, ...common, p_can_manage_users: !!common.p_can_manage_users })
      : await sb.rpc('admin_update_user', { p_id: u.id, ...common, p_is_active: self ? true : f.is_active.checked });
    btn.disabled = false;
    if (res.error) return fail(res.error);
    m.close();
    toast(isNew ? t('user_created', { u: showLogin(toLogin(f.login.value)) }) : t('saved'));
    again();
  };
}

function passwordModal(u) {
  const m = modal(t('set_password') + ' · ' + (u.full_name || showLogin(u.email)), `
    <form class="stack" id="pf">
      <p class="muted">${esc(t('username'))}: <b dir="ltr">${esc(showLogin(u.email))}</b></p>
      <label class="field"><span>${esc(t('new_password'))}</span><input name="p" required minlength="6" dir="ltr" autocomplete="new-password"></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#pf').onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = u.id === state.profile.id
      ? await sb.auth.updateUser({ password: ev.target.p.value })
      : await sb.rpc('admin_set_password', { p_id: u.id, p_password: ev.target.p.value });
    if (error) return fail(error);
    m.close(); toast(t('pw_changed'));
  };
}

// ---------------- ECN settings ----------------
async function ecn(view, again) {
  const s = state.ecn;
  const { data: hist, error } = await sb.from('ecn_history').select('*, equipment:equipment_id(name)').order('assigned_at', { ascending: false }).limit(50);
  if (error) throw error;
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_ecn'))}</h1><p class="muted">${esc(t('ecn_sub'))}</p></div></div>
    <div class="grid-2">
      <form class="panel stack" id="ef"><h2>${esc(t('ecn_format'))}</h2>
        <div class="form-grid three">
          <label class="field"><span>${esc(t('ecn_prefix'))}</span><input name="prefix" required pattern="[A-Za-z0-9]{1,10}" dir="ltr" value="${esc(s.prefix)}"></label>
          <label class="field"><span>${esc(t('ecn_sep'))}</span><select name="separator">${['-', '/', '_', '.'].map((x) => `<option ${x === s.separator ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label class="field"><span>${esc(t('ecn_digits'))}</span><input name="digits" type="number" min="3" max="8" value="${s.digits}"></label>
        </div>
        <div class="ecn-preview" id="prev"></div>
        <p class="hint">${esc(t('ecn_change_note'))}</p>
        <div class="actions"><button class="btn primary">${esc(t('save'))}</button></div>
      </form>
      <div class="panel"><h2>${esc(t('ecn_rules'))}</h2><ul class="rules">
        ${['ecn_r1', 'ecn_r2', 'ecn_r3', 'ecn_r4', 'ecn_r5'].map((k) => `<li>${esc(t(k))}</li>`).join('')}</ul></div>
    </div>
    <div class="panel"><h2>${esc(t('ecn_history'))}</h2><div class="table-wrap"><table class="table"><thead><tr>
      <th>${esc(t('ecn'))}</th><th>${esc(t('equipment_name'))}</th><th>${esc(t('branch'))}</th><th>${esc(t('source'))}</th><th>${esc(t('date'))}</th></tr></thead>
      <tbody>${hist.map((h) => `<tr><td class="mono"><a href="#/e/${encodeURIComponent(h.ecn)}">${esc(h.ecn)}</a></td><td>${esc(h.equipment?.name || '')}</td>
        <td>${esc(branchById(h.branch_id)?.code || '')}</td><td>${esc(t('src_' + h.source))}</td><td>${fmtDate(h.assigned_at)}</td></tr>`).join('')}</tbody></table></div></div>`;
  const f = $('#ef');
  const prev = () => {
    const p = f.prefix.value.toUpperCase() || 'WEH', sp = f.separator.value, d = Math.max(3, Math.min(8, Number(f.digits.value) || 4));
    $('#prev').innerHTML = state.branches.slice(0, 3).map((b) => `<span>${esc(p + sp + b.code + sp + '1'.padStart(d, '0'))}</span>`).join('');
  };
  f.oninput = prev; prev();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = await sb.from('ecn_settings').update({ prefix: f.prefix.value.toUpperCase(), separator: f.separator.value, digits: Number(f.digits.value) }).eq('id', 1);
    if (error) return fail(error);
    toast(t('saved')); again();
  };
}
