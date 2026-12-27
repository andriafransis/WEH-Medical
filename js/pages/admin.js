import { labelHtml, labelCfg, LABEL_FIELDS, DEFAULT_LABEL, ZEBRA_50x25, qrSvg, fitLabels, printLabels } from './labels.js';
import { PERM_GROUPS, ALL_PERMS, rolePerms, permsOf, can } from '../lib.js';
import { qrDataUrl, equipUrl, brand, applyBranding, BRAND_DEFAULT, brandName, brandOrg, brandTagline, logoInner, compressImage, confirmBox } from '../lib.js';
import { sb, state, t, esc, $, $$, nm, options, num, fmtDate, ROLES, isAdmin, modal, toast, fail, loadRefs, ICON, branchById, deptById, toLogin, showLogin, track, floorsOf, roomsOf, roomTypeById, floorById, roomById, SECTIONS, sectionLabel, catsOf, curSection } from '../lib.js';

export async function render(view, { tab }, ctx) {
  const titles = { label: t('nav_label'), places: t('nav_places'), branches: t('nav_branches'), lists: t('nav_lists'), users: t('nav_users'), ecn: t('nav_ecn'), brand: t('nav_brand') };
  ctx.setTitle(titles[tab]);
  await loadRefs();
  if (!ctx.isCurrent()) return;
  const again = () => render(view, { tab }, ctx);
  if (tab === 'label') return labelSettings(view, again, ctx);
  if (tab === 'places') return places(view, again, ctx);
  if (tab === 'branches') return branches(view, again);
  if (tab === 'lists') return lists(view, again);
  if (tab === 'users') return users(view, again, ctx);
  if (tab === 'ecn') return ecn(view, again);
  if (tab === 'brand') return brandSettings(view, again);
}

// ---------------- Label settings ----------------
async function labelSettings(view, again, ctx) {
  const cfg = labelCfg();
  // a real device for the preview (or an example)
  const { data } = await sb.from('v_equipment').select('*').eq('is_archived', false).order('updated_at', { ascending: false }).limit(1);
  if (!ctx.isCurrent()) return;
  const sample = data?.[0] || { ecn: `${state.ecn.prefix}-TH-0001`, name: 'Slit Lamp', model: 'BQ 900', manufacturer: 'Haag-Streit', serial_number: 'SN-0098812',
    branch_code: 'TH', floor_code: '1', floor_name_ar: 'الدور الأول', floor_name_en: 'First Floor', room_name: 'عيادة 4', department_name_ar: 'العيادات الخارجية', department_name_en: 'Outpatient Clinics',
    category_name_ar: 'أجهزة رمد', category_name_en: 'Ophthalmology Equipment', installation_date: '2022-03-14', warranty_expiry: '2027-03-14', legacy_code: 'OLD-0153' };
  const qr = await qrSvg(sample.ecn).catch(() => '');
  const PRESETS = [[50, 25], [50, 30], [70, 40], [60, 40], [100, 50], [100, 70]];
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_label'))}</h1><p class="muted">${esc(t('label_sub'))}</p></div></div>
    <div class="label-settings">
      <form class="panel stack" id="lf">
        <h2>${esc(t('lbl_size'))}</h2>
        <div class="form-grid three">
          <label class="field"><span>${esc(t('lbl_width'))} (mm)</span><input name="w" type="number" min="20" max="200" step="0.5" value="${cfg.w}" dir="ltr"></label>
          <label class="field"><span>${esc(t('lbl_height'))} (mm)</span><input name="h" type="number" min="15" max="200" step="0.5" value="${cfg.h}" dir="ltr"></label>
          <label class="field"><span>${esc(t('lbl_font'))}</span><select name="font">${[[.8, 'lbl_small'], [1, 'lbl_normal'], [1.2, 'lbl_large']].map(([v, k]) => `<option value="${v}" ${+cfg.font === v ? 'selected' : ''}>${esc(t(k))}</option>`).join('')}</select></label>
        </div>
        <button type="button" class="btn primary block" id="zebraPreset">${ICON.print}<span>${esc(t('lbl_zebra_preset'))}</span></button>
        <div class="tags">${PRESETS.map(([w, h]) => `<button type="button" class="tag-btn" data-preset="${w}x${h}">${w} × ${h}</button>`).join('')}</div>
        <fieldset class="field"><legend>${esc(t('lbl_printer'))}</legend>
          <label class="check"><input type="radio" name="mode" value="roll" ${cfg.mode === 'roll' ? 'checked' : ''}><span>${esc(t('lbl_mode_roll'))}</span></label>
          <label class="check"><input type="radio" name="mode" value="a4" ${cfg.mode !== 'roll' ? 'checked' : ''}><span>${esc(t('lbl_mode_a4'))}</span></label>
        </fieldset>
        <h2>${esc(t('lbl_content'))}</h2>
        <div class="check-grid">
          <label class="check"><input type="checkbox" name="qr" ${cfg.qr ? 'checked' : ''}><span>${esc(t('lbl_qr'))}</span></label>
          <label class="check"><input type="checkbox" name="bars" ${cfg.bars ? 'checked' : ''}><span>${esc(t('label_bars'))}</span></label>
          ${LABEL_FIELDS.map((f) => `<label class="check"><input type="checkbox" name="f_${f}" ${cfg.fields.includes(f) ? 'checked' : ''}><span>${esc(t('lf_' + f))}</span></label>`).join('')}
          <label class="check"><input type="checkbox" name="titles" ${cfg.titles ? 'checked' : ''}><span>${esc(t('lbl_titles'))}</span></label>
          <label class="check"><input type="checkbox" name="border" ${cfg.border ? 'checked' : ''}><span>${esc(t('lbl_border'))}</span></label>
        </div>
        <div class="actions"><button type="button" class="btn" id="resetLbl">${esc(t('lbl_reset'))}</button>
          <button type="button" class="btn" id="testPrint">${ICON.print}<span>${esc(t('lbl_test'))}</span></button>
          <button class="btn primary">${esc(t('save'))}</button></div>
      </form>
      <div class="panel label-preview"><h2>${esc(t('lbl_preview'))}</h2>
        <p class="muted small">${esc(t('lbl_preview_hint'))}</p>
        <div class="preview-stage"><div class="labels" id="prev"></div></div>
        <p class="muted small" id="prevSize"></p>
        <details class="zebra-help"><summary>${esc(t('zebra_help_title'))}</summary>
          <ol>${['zh1', 'zh2', 'zh3', 'zh4', 'zh5', 'zh6'].map((k) => `<li>${esc(t(k))}</li>`).join('')}</ol></details></div>
    </div>`;
  const f = $('#lf');
  const read = () => ({
    w: Math.max(20, Math.min(200, +f.w.value || 70)), h: Math.max(15, Math.min(200, +f.h.value || 40)), font: +f.font.value || 1,
    mode: f.querySelector('[name=mode]:checked')?.value || 'a4', qr: f.qr.checked, bars: f.bars.checked, titles: f.titles.checked, border: f.border.checked,
    fields: LABEL_FIELDS.filter((x) => f['f_' + x].checked),
  });
  const draw = () => { const c = read(); $('#prev').innerHTML = labelHtml(sample, c, qr); fitLabels($('#prev')); $('#prevSize').textContent = `${c.w} × ${c.h} mm`; };
  const setForm = (c) => {
    f.w.value = c.w; f.h.value = c.h; f.font.value = String(c.font); f.qr.checked = c.qr; f.bars.checked = c.bars; f.titles.checked = c.titles; f.border.checked = c.border;
    f.querySelector(`[name=mode][value=${c.mode}]`).checked = true;
    LABEL_FIELDS.forEach((x) => { f['f_' + x].checked = c.fields.includes(x); });
    draw();
  };
  $('#zebraPreset').onclick = () => { setForm(ZEBRA_50x25); toast(t('lbl_zebra_applied')); };
  f.oninput = draw; f.onchange = draw; draw();
  view.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => { const [w, h] = b.dataset.preset.split('x'); f.w.value = w; f.h.value = h; draw(); });
  $('#resetLbl').onclick = () => setForm(DEFAULT_LABEL);
  $('#testPrint').onclick = () => { const c = read(); track('print_test', { size: `${c.w}x${c.h}` }); printLabels([labelHtml(sample, c, qr)], c); };
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const value = read();
    const { error } = await sb.from('app_settings').upsert({ key: 'label', value, updated_at: new Date().toISOString() });
    if (error) return fail(error);
    state.labelCfg = value; toast(t('saved')); track('settings_label', value);
  };
}

// ---------------- Floors & places ----------------
async function places(view, again, ctx) {
  const br = sessionStorage.getItem('weh.placeBranch') || state.branches.find((b) => b.is_active)?.id || state.branches[0]?.id;
  const b = branchById(br);
  // device count per room
  const { data: eq, error } = await sb.from('equipment').select('room_id,floor_id').eq('branch_id', br).eq('is_archived', false);
  if (error) throw error;
  if (!ctx.isCurrent()) return;
  const perRoom = {}, perFloor = {};
  eq.forEach((x) => { if (x.room_id) perRoom[x.room_id] = (perRoom[x.room_id] || 0) + 1; if (x.floor_id) perFloor[x.floor_id] = (perFloor[x.floor_id] || 0) + 1; });
  const floors = floorsOf(br);
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_places'))}</h1><p class="muted">${esc(t('places_sub'))}</p></div>
      <div class="row gap-s wrap">
        <label class="sr-only" for="pBranch">${esc(t('branch'))}</label>
        <select id="pBranch" class="select">${options(state.branches, br, { label: (x) => `${x.code} · ${nm(x)}` })}</select>
        <button class="btn primary" id="addFloor">${ICON.plus}<span>${esc(t('add_floor'))}</span></button>
      </div></div>
    <div class="place-summary">
      <span><b>${num(floors.length)}</b> ${esc(t('floors_count'))}</span>
      <span><b>${num(floors.reduce((n, f) => n + roomsOf(f.id).length, 0))}</b> ${esc(t('rooms_count'))}</span>
      <span><b>${num(eq.length)}</b> ${esc(t('devices'))}</span>
    </div>
    ${floors.length ? floors.map((f) => `
      <section class="panel floor ${f.is_active ? '' : 'inactive'}">
        <div class="panel-head">
          <span class="floor-code">${esc(f.code)}</span>
          <h2>${esc(nm(f))}${f.is_active ? '' : ` <span class="tag">${esc(t('inactive'))}</span>`}</h2>
          <small class="muted">${num(roomsOf(f.id).length)} ${esc(t('rooms_count'))} · ${num(perFloor[f.id] || 0)} ${esc(t('devices'))}</small>
          <button class="btn sm" data-addroom="${f.id}">${ICON.plus}<span>${esc(t('add_room'))}</span></button>
          <button class="icon-btn" data-editfloor="${f.id}" aria-label="${esc(t('edit'))} ${esc(nm(f))}">${ICON.edit}</button>
        </div>
        ${roomsOf(f.id).length ? `<div class="room-grid">${roomsOf(f.id).map((r) => {
          const ty = roomTypeById(r.room_type_id), de = deptById(r.department_id);
          return `<button class="room ${r.is_active ? '' : 'inactive'}" data-room="${r.id}">
            <b>${esc(r.name)}</b>
            <span class="rt">${esc(ty ? nm(ty) : t('no_type'))}</span>
            <small class="muted">${de ? esc(nm(de)) + ' · ' : ''}${num(perRoom[r.id] || 0)} ${esc(t('devices'))}</small>
          </button>`; }).join('')}</div>` : `<p class="muted">${esc(t('no_rooms'))}</p>`}
      </section>`).join('') : `<div class="panel empty"><p>${esc(t('no_floors'))}</p></div>`}
    <div class="panel"><div class="panel-head"><h2>${esc(t('room_types'))}</h2>
      <button class="btn sm" id="addType">${ICON.plus}<span>${esc(t('add_room_type'))}</span></button></div>
      <div class="tags">${state.roomTypes.map((x) => `<button class="tag-btn ${x.is_active ? '' : 'inactive'}" data-type="${x.id}">${esc(nm(x))}</button>`).join('')}</div>
    </div>`;
  $('#pBranch').onchange = (e) => { sessionStorage.setItem('weh.placeBranch', e.target.value); again(); };
  $('#addFloor').onclick = () => floorModal(null, br, again);
  $$('[data-editfloor]').forEach((x) => x.onclick = () => floorModal(floorById(x.dataset.editfloor), br, again));
  $$('[data-addroom]').forEach((x) => x.onclick = () => roomModal(null, br, x.dataset.addroom, again));
  $$('[data-room]').forEach((x) => x.onclick = () => { const r = roomById(x.dataset.room); roomModal(r, br, r.floor_id, again); });
  $('#addType').onclick = () => itemModal('room_types', null, {}, again);
  $$('[data-type]').forEach((x) => x.onclick = () => itemModal('room_types', state.roomTypes.find((r) => r.id === x.dataset.type), {}, again));
}

function floorModal(f, branchId, again) {
  const next = Math.max(-1, ...floorsOf(branchId).map((x) => x.sort_order)) + 1;
  const m = modal(f ? t('edit_floor') : t('add_floor') + ' · ' + (branchById(branchId)?.code || ''), `
    <form class="stack" id="ff">
      <div class="form-grid three">
        <label class="field"><span>${esc(t('floor_code'))} *</span><input name="code" required maxlength="6" dir="ltr" placeholder="UG / G / 1" value="${esc(f?.code || '')}"></label>
        <label class="field"><span>${esc(t('floor_order'))}</span><input name="sort_order" type="number" value="${f ? f.sort_order : next}"></label>
      </div>
      <label class="field"><span>${esc(t('name_ar'))} *</span><input name="name_ar" required placeholder="الدور الثالث" value="${esc(f?.name_ar || '')}"></label>
      <label class="field"><span>${esc(t('name_en'))} *</span><input name="name_en" required dir="ltr" placeholder="Third Floor" value="${esc(f?.name_en || '')}"></label>
      <p class="hint">${esc(t('floor_order_hint'))}</p>
      ${f ? `<label class="check"><input type="checkbox" name="is_active" ${f.is_active ? 'checked' : ''}><span>${esc(t('active'))}</span></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#ff').onsubmit = async (ev) => {
    ev.preventDefault();
    const x = ev.target;
    const rec = { code: x.code.value.trim().toUpperCase(), name_ar: x.name_ar.value.trim(), name_en: x.name_en.value.trim(), sort_order: Number(x.sort_order.value) || 0 };
    const res = f ? await sb.from('floors').update({ ...rec, is_active: x.is_active.checked }).eq('id', f.id)
                  : await sb.from('floors').insert({ ...rec, branch_id: branchId });
    if (res.error) return fail(/duplicate/.test(res.error.message) ? new Error(t('floor_exists')) : res.error);
    track(f ? 'floor_edit' : 'floor_add', { branch: branchById(branchId)?.code, code: rec.code });
    m.close(); toast(t('saved')); again();
  };
}

function roomModal(r, branchId, floorId, again) {
  const m = modal(r ? t('edit_room') : t('add_room'), `
    <form class="stack" id="rf">
      <label class="field"><span>${esc(t('floor'))} *</span><select name="floor_id" required>${options(floorsOf(branchId).filter((f) => f.is_active || f.id === floorId), floorId, { label: (f) => `${f.code} · ${nm(f)}` })}</select></label>
      <label class="field"><span>${esc(t('room_name'))} *</span><input name="name" required maxlength="80" placeholder="${esc(t('room_name_ph'))}" value="${esc(r?.name || '')}"></label>
      <label class="field"><span>${esc(t('room_type'))} *</span><select name="room_type_id" required>${options(state.roomTypes.filter((x) => x.is_active || x.id === r?.room_type_id), r?.room_type_id, { empty: '—' })}</select></label>
      <label class="field"><span>${esc(t('department'))}</span><select name="department_id">${options(state.departments.filter((d) => d.branch_id === branchId && (d.is_active || d.id === r?.department_id)), r?.department_id, { empty: '—' })}</select></label>
      ${r ? `<label class="check"><input type="checkbox" name="is_active" ${r.is_active ? 'checked' : ''}><span>${esc(t('active'))}</span></label>` : ''}
      <div class="actions">${r ? `<a class="btn ghost" href="#/equipment?room=${r.id}">${ICON.list}<span>${esc(t('room_devices'))}</span></a>` : ''}
        <button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#rf').onsubmit = async (ev) => {
    ev.preventDefault();
    const x = ev.target;
    const rec = { floor_id: x.floor_id.value, name: x.name.value.trim(), room_type_id: x.room_type_id.value || null, department_id: x.department_id.value || null };
    const res = r ? await sb.from('rooms').update({ ...rec, is_active: x.is_active.checked }).eq('id', r.id)
                  : await sb.from('rooms').insert({ ...rec, branch_id: branchId });
    if (res.error) return fail(/duplicate/.test(res.error.message) ? new Error(t('room_exists')) : res.error);
    track(r ? 'room_edit' : 'room_add', { branch: branchById(branchId)?.code, name: rec.name });
    m.close(); toast(t('saved')); again();
  };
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
    track(b ? 'branch_edit' : 'branch_add', { code: b?.code || rec.code, name: rec.name_ar });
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
        ${SECTIONS.map((sx) => `<h3 class="list-sub"><span class="sec-tag ${sx}">${esc(sectionLabel(sx))}</span></h3>
        <ul class="list-edit">${catsOf(sx).map((c) => itemRow(c, 'cat')).join('') || `<li class="muted">${esc(t('no_data'))}</li>`}</ul>`).join('')}</div>
      <div class="panel"><div class="panel-head"><h2>${esc(t('departments'))}</h2>
        <select id="lBranch" class="select sm" aria-label="${esc(t('branch'))}">${options(state.branches, br)}</select>
        <button class="btn sm" id="addDept">${ICON.plus}<span>${esc(t('add'))}</span></button></div>
        <ul class="list-edit">${state.departments.filter((d) => d.branch_id === br).map((d) => itemRow(d, 'dept')).join('')}</ul></div>
    </div>`;
  $('#lBranch').onchange = (e) => { sessionStorage.setItem('neh.listBranch', e.target.value); again(); };
  $('#addCat') && ($('#addCat').onclick = () => itemModal('categories', null, { section: curSection() }, again));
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
      ${table === 'categories' ? `<label class="field"><span>${esc(t('section'))}</span><select name="section">${SECTIONS.map((sx) => `<option value="${sx}" ${(x?.section || extra.section || 'medical') === sx ? 'selected' : ''}>${esc(sectionLabel(sx))}</option>`).join('')}</select></label>` : ''}
      ${x ? `<label class="check"><input type="checkbox" name="is_active" ${x.is_active ? 'checked' : ''}><span>${esc(t('active'))}</span></label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#if').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const rec = { name_ar: f.name_ar.value.trim(), name_en: f.name_en.value.trim(), ...extra };
    if (f.section) rec.section = f.section.value;
    const res = x ? await sb.from(table).update({ ...rec, is_active: f.is_active.checked }).eq('id', x.id) : await sb.from(table).insert(rec);
    if (res.error) return fail(res.error);
    track(x ? 'list_edit' : 'list_add', { list: table, name: rec.name_ar });
    m.close(); toast(t('saved')); again();
  };
}

// ---------------- Users ----------------
const todayStr = () => new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const daysTo = (d) => Math.round((new Date(d + 'T00:00:00Z') - new Date(todayStr() + 'T00:00:00Z')) / 864e5);
function userState(u) {
  if (u.valid_until && u.valid_until < todayStr()) return ['expired', 'bad'];
  if (!u.is_active) return ['pending', 'warn'];
  if (u.valid_until && daysTo(u.valid_until) <= 14) return ['expiring', 'warn'];
  return ['active', 'ok'];
}
const initials = (u) => (u.full_name || showLogin(u.email) || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('');

async function users(view, again, ctx) {
  const { data, error } = await sb.from('profiles').select('*').order('created_at');
  if (error) throw error;
  if (!ctx.isCurrent()) return;
  const canTouch = (u) => isAdmin() || u.role !== 'super_admin';
  const st = data.map(userState);
  const count = (k) => st.filter((x) => x[0] === k).length;
  let q = '', rf = '';
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_users'))}</h1><p class="muted">${esc(t('users_sub'))}</p></div>
      <button class="btn primary" id="addUser">${ICON.plus}<span>${esc(t('add_user'))}</span></button></div>
    <div class="u-stats">
      <div><b>${num(data.length)}</b><span>${esc(t('users_total'))}</span></div>
      <div class="ok"><b>${num(count('active') + count('expiring'))}</b><span>${esc(t('users_active'))}</span></div>
      <div class="${count('pending') ? 'warn' : ''}"><b>${num(count('pending'))}</b><span>${esc(t('users_pending_short'))}</span></div>
      <div class="${count('expiring') + count('expired') ? 'bad' : ''}"><b>${num(count('expiring') + count('expired'))}</b><span>${esc(t('users_expiring'))}</span></div>
    </div>
    <div class="u-tools">
      <label class="search">${ICON.search}<input id="uq" placeholder="${esc(t('search_users'))}" autocomplete="off"></label>
      <div class="chips" id="urf">${['', ...ROLES].map((r) => `<button type="button" class="tag-btn ${r === '' ? 'on' : ''}" data-r="${r}">${esc(r ? t('role_' + r) : t('all'))}</button>`).join('')}</div>
    </div>
    <div class="u-list" id="uList"></div>
    <div class="panel"><h2>${esc(t('add_user_how'))}</h2><p class="muted">${esc(t('add_user_steps'))}</p></div>`;
  const draw = () => {
    const rows = data.filter((u) => (!rf || u.role === rf) && (!q || `${u.full_name || ''} ${u.email} ${u.job_title || ''}`.toLowerCase().includes(q)));
    $('#uList').innerHTML = rows.length ? rows.map((u) => {
      const [k, cls] = userState(u); const pc = permsOf(u).length;
      const scope = u.role === 'super_admin' ? t('scope_everything')
        : [(u.sections?.length ? u.sections : SECTIONS).map(sectionLabel).join(' · '),
           u.branch_ids && u.role !== 'manager' ? u.branch_ids.map((id) => branchById(id)?.code || '?').join(' · ') : t('all_branches')].join(' — ');
      return `<article class="u-card ${k}">
        <div class="u-av r-${u.role}">${esc(initials(u))}</div>
        <div class="u-main">
          <div class="u-name"><b>${esc(u.full_name || '—')}</b><span class="role-pill r-${u.role}">${esc(t('role_' + u.role))}</span>${u.perms && u.role !== 'super_admin' ? `<span class="tag">${esc(t('perms_custom'))}</span>` : ''}</div>
          <div class="u-sub"><span dir="ltr">@${esc(showLogin(u.email))}</span>${u.job_title ? `<span>${esc(u.job_title)}</span>` : ''}<span>${esc(scope)}</span></div>
          <div class="u-perm"><i style="--w:${Math.round(pc / ALL_PERMS.length * 100)}%"></i><small>${esc(t('perms_count', { n: num(pc), m: num(ALL_PERMS.length) }))}</small></div>
        </div>
        <div class="u-side">
          <span class="u-state ${cls}">${esc(k === 'expiring' ? t('expires_on', { d: fmtDate(u.valid_until) }) : k === 'expired' ? t('u_expired') : k === 'pending' ? t('pending') : t('active'))}</span>
          ${canTouch(u) ? `<div class="row gap-s"><button class="btn sm primary" data-u="${u.id}">${ICON.shield}<span>${esc(t('permissions'))}</span></button>
            <button class="btn sm" data-pw="${u.id}" aria-label="${esc(t('password'))}" title="${esc(t('password'))}">${ICON.key || ICON.edit}<span>${esc(t('password'))}</span></button></div>` : ''}
        </div></article>`;
    }).join('') : `<div class="empty">${ICON.users}<p>${esc(t('no_results'))}</p></div>`;
    $$('[data-u]').forEach((b) => b.onclick = () => userModal(data.find((u) => u.id === b.dataset.u), again));
    $$('[data-pw]').forEach((b) => b.onclick = () => passwordModal(data.find((u) => u.id === b.dataset.pw)));
  };
  draw();
  $('#uq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  $$('#urf [data-r]').forEach((b) => b.onclick = () => { rf = b.dataset.r; $$('#urf [data-r]').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  $('#addUser').onclick = () => userModal(null, again);
}

function userModal(u, again) {
  const isNew = !u;
  const self = !isNew && u.id === state.profile.id;
  const roles = ROLES.filter((r) => isAdmin() || r !== 'super_admin');
  const mine = permsOf(state.profile);
  const grantable = (k) => isAdmin() || (mine.includes(k) && k !== 'users' && k !== 'settings');
  let perms = new Set(isNew ? rolePerms('technician', { can_add: true, can_change_status: true }) : permsOf(u));
  const m = modal(isNew ? t('add_user') : t('permissions') + ' · ' + (u.full_name || showLogin(u.email)), `
    <form id="uf" class="u-form">
      <div class="u-col">
        <h3 class="u-h">${esc(t('u_identity'))}</h3>
        <label class="field"><span>${esc(t('full_name'))} *</span><input name="full_name" required value="${esc(u?.full_name || '')}"></label>
        <label class="field"><span>${esc(t('job_title'))}</span><input name="job_title" value="${esc(u?.job_title || '')}" placeholder="${esc(t('job_title_ph'))}"></label>
        ${isNew ? `
        <label class="field"><span>${esc(t('username'))} *</span><input name="login" required dir="ltr" autocapitalize="none" spellcheck="false" placeholder="amr">
          <small class="muted">${esc(t('username_hint'))}</small></label>
        <label class="field"><span>${esc(t('password'))} *</span><input name="password" required minlength="6" dir="ltr" autocomplete="new-password"></label>` : ''}
        <h3 class="u-h">${esc(t('role'))}</h3>
        <div class="role-cards" role="radiogroup">${roles.map((r) => `<label class="role-card r-${r}"><input type="radio" name="role" value="${r}" ${(u?.role || 'technician') === r ? 'checked' : ''} ${self ? 'disabled' : ''}>
          <span><b>${esc(t('role_' + r))}</b><small>${esc(t('role_short_' + r))}</small></span></label>`).join('')}</div>
        <h3 class="u-h">${esc(t('u_scope'))}</h3>
        <fieldset class="field" id="secSet"><legend>${esc(t('works_in'))}</legend>
          <div class="row gap-s wrap">${SECTIONS.map((sx) => `<label class="check"><input type="checkbox" name="sec" value="${sx}" ${!u?.sections?.length || u.sections.includes(sx) ? 'checked' : ''}><span>${esc(sectionLabel(sx))}</span></label>`).join('')}</div>
        </fieldset>
        <fieldset class="field" id="brSet"><legend>${esc(t('allowed_branches'))}</legend>
          <label class="check"><input type="checkbox" name="all_br" ${!u?.branch_ids ? 'checked' : ''}><span>${esc(t('all_branches'))}</span></label>
          <div class="row gap-s wrap" id="brList">${state.branches.map((b) => `<label class="check"><input type="checkbox" name="br" value="${b.id}" ${u?.branch_ids?.includes(b.id) ? 'checked' : ''}><span>${esc(b.code)} · ${esc(nm(b))}</span></label>`).join('')}</div>
        </fieldset>
        <h3 class="u-h">${esc(t('u_account'))}</h3>
        <label class="field" id="vuSet"><span>${esc(t('valid_until'))}</span><input type="date" name="valid_until" value="${esc(u?.valid_until || '')}" ${self && !isAdmin() ? 'disabled' : ''}>
          <small class="muted">${esc(t('valid_until_hint'))}</small></label>
        <label class="check"><input type="checkbox" name="notify_faults"><span>${esc(t('perm_notify'))}</span></label>
        ${isNew ? '' : `<label class="check"><input type="checkbox" name="is_active" ${u.is_active ? 'checked' : ''} ${self ? 'disabled' : ''}><span>${esc(t('account_active'))}</span></label>`}
      </div>
      <div class="u-col perms-col">
        <div class="perm-head"><h3 class="u-h">${esc(t('perms_title'))} <small id="pmode" class="tag"></small></h3>
          <div class="row gap-s"><button type="button" class="btn sm" id="pReset">${ICON.refresh}<span>${esc(t('perms_reset'))}</span></button>
            <button type="button" class="btn sm" id="pAll">${esc(t('perms_all'))}</button><button type="button" class="btn sm" id="pNone">${esc(t('perms_none'))}</button></div></div>
        <p class="hint" id="pAdmin" hidden>${esc(t('perms_admin_all'))}</p>
        <div id="pGrid">${PERM_GROUPS.map(([g, keys]) => `<section class="perm-group">
          <label class="perm-gh"><input type="checkbox" data-g="${g}"><b>${esc(t(g))}</b><small data-gc="${g}"></small></label>
          ${keys.map((k) => `<label class="perm ${grantable(k) ? '' : 'locked'}" title="${grantable(k) ? '' : esc(t('perms_not_yours'))}">
            <input type="checkbox" data-p="${k}" ${grantable(k) ? '' : 'disabled'}><span><b>${esc(t('perm_' + k))}</b><small>${esc(t('perm_' + k + '_d'))}</small></span></label>`).join('')}
        </section>`).join('')}</div>
      </div>
      <div class="actions u-actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`, { wide: true });
  m.el.querySelector('.modal')?.classList.add('xwide');
  const f = m.el.querySelector('#uf');
  const role = () => (f.querySelector('[name=role]:checked') || {}).value || u?.role || 'technician';
  const flagsOf = (set) => ({ can_add: set.has('eq_add'), can_change_status: set.has('eq_status'), can_manage_users: set.has('users'), can_report_faults: set.has('fault_report') });
  const sameAsRole = () => { const d = rolePerms(role(), flagsOf(perms)); return d.length === perms.size && d.every((k) => perms.has(k)); };
  const paintPerms = () => {
    const admin = role() === 'super_admin';
    m.el.querySelector('#pAdmin').hidden = !admin;
    m.el.querySelector('#pGrid').classList.toggle('all', admin);
    $$('[data-p]', f).forEach((c) => { c.checked = admin || perms.has(c.dataset.p); c.disabled = admin || !grantable(c.dataset.p); });
    PERM_GROUPS.forEach(([g, keys]) => {
      const n = keys.filter((k) => admin || perms.has(k)).length;
      const gc = f.querySelector(`[data-g="${g}"]`); gc.checked = n === keys.length; gc.indeterminate = n > 0 && n < keys.length; gc.disabled = admin;
      f.querySelector(`[data-gc="${g}"]`).textContent = `${num(n)} / ${num(keys.length)}`;
    });
    const pm = m.el.querySelector('#pmode');
    pm.textContent = admin ? t('perms_full') : sameAsRole() ? t('perms_default') : t('perms_custom');
    pm.className = 'tag ' + (admin || sameAsRole() ? '' : 'warn');
  };
  const sync = () => {
    const r = role();
    m.el.querySelector('#brSet').hidden = r === 'super_admin' || r === 'manager';
    m.el.querySelector('#secSet').hidden = r === 'super_admin';
    m.el.querySelector('#vuSet').hidden = r === 'super_admin';
    m.el.querySelector('#brList').hidden = f.all_br.checked;
  };
  const teamRole = (r) => ['super_admin', 'manager', 'technician'].includes(r);
  let notifyTouched = u ? u.notify_faults != null : false;
  const paintNotify = () => { if (!notifyTouched) f.notify_faults.checked = u?.notify_faults ?? teamRole(role()); };
  f.notify_faults.checked = u?.notify_faults ?? teamRole(u?.role || 'technician');
  f.notify_faults.onchange = () => { notifyTouched = true; };
  $$('[name=role]', f).forEach((x) => x.onchange = () => { perms = new Set(rolePerms(role(), role() === 'technician' ? { can_add: true, can_change_status: true } : {}).filter(grantable)); sync(); paintNotify(); paintPerms(); });
  f.all_br.onchange = sync;
  $$('[data-p]', f).forEach((c) => c.onchange = () => { c.checked ? perms.add(c.dataset.p) : perms.delete(c.dataset.p);
    if (c.checked && c.dataset.p === 'eq_import') perms.add('eq_add'); paintPerms(); });
  $$('[data-g]', f).forEach((c) => c.onchange = () => { const keys = PERM_GROUPS.find((g) => g[0] === c.dataset.g)[1].filter(grantable);
    keys.forEach((k) => c.checked ? perms.add(k) : perms.delete(k)); paintPerms(); });
  m.el.querySelector('#pReset').onclick = () => { perms = new Set(rolePerms(role(), role() === 'technician' ? { can_add: true, can_change_status: true } : {}).filter(grantable)); paintPerms(); };
  m.el.querySelector('#pAll').onclick = () => { perms = new Set(ALL_PERMS.filter(grantable)); paintPerms(); };
  m.el.querySelector('#pNone').onclick = () => { perms = new Set(); paintPerms(); };
  sync(); paintPerms();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const r = role();
    const brs = [...f.querySelectorAll('[name=br]:checked')].map((x) => x.value);
    const branchIds = (r === 'super_admin' || r === 'manager' || f.all_br.checked) ? null : brs;
    if (branchIds && !branchIds.length) { toast(t('pick_branch'), 'err'); return; }
    const secs = [...f.querySelectorAll('[name=sec]:checked')].map((x) => x.value);
    if (r !== 'super_admin' && !secs.length) { toast(t('pick_section'), 'err'); return; }
    const sections = r === 'super_admin' || secs.length === SECTIONS.length ? null : secs;
    const flags = flagsOf(perms);
    const custom = r !== 'super_admin' && !sameAsRole();
    const btn = f.querySelector('.u-actions .primary'); btn.disabled = true;
    const common = { p_full_name: f.full_name.value.trim(), p_role: r, p_branch_ids: branchIds,
      p_can_add: flags.can_add, p_can_change_status: flags.can_change_status,
      p_can_manage_users: isAdmin() ? flags.can_manage_users : null,
      p_can_report_faults: flags.can_report_faults, p_sections: sections,
      p_notify_faults: f.notify_faults.checked === teamRole(r) && !notifyTouched ? null : f.notify_faults.checked,
      p_perms: custom ? [...perms].sort() : null,
      p_valid_until: r === 'super_admin' ? null : (f.valid_until.value || null),
      p_job_title: f.job_title.value.trim() || null };
    const res = isNew
      ? await sb.rpc('admin_create_user', { p_email: toLogin(f.login.value), p_password: f.password.value, ...common, p_can_manage_users: !!common.p_can_manage_users })
      : await sb.rpc('admin_update_user', { p_id: u.id, ...common, p_is_active: self ? true : f.is_active.checked });
    btn.disabled = false;
    if (res.error) return fail(res.error);
    track(isNew ? 'user_create' : 'user_update', { user: isNew ? showLogin(toLogin(f.login.value)) : showLogin(u.email), role: r, perms: custom ? perms.size : 'role', active: isNew ? true : f.is_active.checked });
    m.close();
    toast(isNew ? t('user_created', { u: showLogin(toLogin(f.login.value)) }) : t('saved'));
    if (self) location.reload(); else again();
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
    track(u.id === state.profile.id ? 'password_change' : 'user_password_reset', { user: showLogin(u.email) });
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
    $('#prev').innerHTML = state.branches.slice(0, 3).map((b) => `<span>${esc(p + sp + b.code + sp + '1'.padStart(d, '0'))}</span>`).join('')
      + state.branches.slice(0, 1).map((b) => `<span class="it">${esc(p + sp + 'IT' + sp + b.code + sp + '1'.padStart(d, '0'))} · ${esc(t('sec_it'))}</span>`).join('');
  };
  f.oninput = prev; prev();
  f.onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = await sb.from('ecn_settings').update({ prefix: f.prefix.value.toUpperCase(), separator: f.separator.value, digits: Number(f.digits.value) }).eq('id', 1);
    if (error) return fail(error);
    track('ecn_settings', { prefix: f.prefix.value.toUpperCase(), separator: f.separator.value, digits: Number(f.digits.value) });
    toast(t('saved')); again();
  };
}

// ---------------- Look of the app (system admin only) ----------------
const PALETTES = [
  ['workshop', '#B45309', '#1E2227'], ['teal', '#0E7C86', '#0B2545'], ['blue', '#1D4ED8', '#0F1E3D'], ['green', '#15803D', '#10291B'], ['purple', '#7C3AED', '#24124A'],
  ['burgundy', '#9F1239', '#36101C'], ['orange', '#C2410C', '#2E1A0E'], ['slate', '#475569', '#0F172A'], ['gold', '#A16207', '#2A2110'],
];
async function brandSettings(view, again) {
  const saved = brand();
  let b = { ...saved };
  const pal = (x) => PALETTES.find((p) => p[1].toLowerCase() === (x.primary || '').toLowerCase() && p[2].toLowerCase() === (x.accent || '').toLowerCase())?.[0];
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('nav_brand'))}</h1><p class="muted">${esc(t('brand_sub'))}</p></div></div>
    <div class="brand-grid">
      <form class="stack" id="bf" novalidate>
        <div class="panel stack"><h2>${esc(t('brand_identity'))}</h2>
          <div class="logo-pick"><div class="logo ${b.logo ? 'has-img' : ''}" id="bLogo">${logoInner()}</div>
            <label class="btn">${ICON.upload}<span>${esc(t('brand_upload_logo'))}</span><input type="file" id="bLogoFile" accept="image/*" hidden></label>
            <button type="button" class="btn ghost" id="bLogoDel" ${b.logo ? '' : 'hidden'}>${ICON.x}<span>${esc(t('brand_remove'))}</span></button></div>
          <small class="muted">${esc(t('brand_logo_hint'))}</small>
          <div class="form-grid">
            <label class="field"><span>${esc(t('brand_name'))}</span><input name="name" maxlength="40" value="${esc(b.name)}" placeholder="WEH-MEMS"></label>
            <label class="field"><span>${esc(t('brand_org_ar'))}</span><input name="org_ar" maxlength="80" value="${esc(b.org_ar)}" placeholder="مستشفى وطني للعيون"></label>
            <label class="field"><span>${esc(t('brand_org_en'))}</span><input name="org_en" dir="ltr" maxlength="80" value="${esc(b.org_en)}" placeholder="Watany Eye Hospital"></label>
            <label class="field"><span>${esc(t('brand_tag_ar'))}</span><input name="tagline_ar" maxlength="100" value="${esc(b.tagline_ar)}" placeholder="${esc(t('app_full'))}"></label>
            <label class="field"><span>${esc(t('brand_tag_en'))}</span><input name="tagline_en" dir="ltr" maxlength="100" value="${esc(b.tagline_en)}" placeholder="Medical Equipment Management System"></label>
          </div>
        </div>
        <div class="panel stack"><h2>${esc(t('brand_colors'))}</h2>
          <div class="swatches">${PALETTES.map(([k, p, a]) => `<button type="button" class="swatch ${pal(b) === k ? 'on' : ''}" data-pal="${k}"><i style="background:linear-gradient(135deg, ${p} 50%, ${a} 50%)"></i><span>${esc(t('pal_' + k))}</span></button>`).join('')}</div>
          <div class="color-row">
            <label><input type="color" name="primary" value="${esc(b.primary)}"><span>${esc(t('brand_primary'))}</span></label>
            <label><input type="color" name="accent" value="${esc(b.accent)}"><span>${esc(t('brand_accent'))}</span></label>
          </div>
        </div>
        <div class="panel stack"><h2>${esc(t('brand_look'))}</h2>
          <fieldset class="field"><legend>${esc(t('brand_theme'))}</legend><div class="seg three">${['light', 'dark', 'auto'].map((k) => `<label><input type="radio" name="theme" value="${k}" ${b.theme === k ? 'checked' : ''}><span>${esc(t('theme_' + k))}</span></label>`).join('')}</div></fieldset>
          <fieldset class="field"><legend>${esc(t('brand_bg'))}</legend><div class="seg four">${['plain', 'soft', 'pattern', 'image'].map((k) => `<label><input type="radio" name="bg" value="${k}" ${b.bg === k ? 'checked' : ''}><span>${esc(t('bg_' + k))}</span></label>`).join('')}</div></fieldset>
          <div id="bgImgBox" class="logo-pick" ${b.bg === 'image' ? '' : 'hidden'}>
            <label class="btn">${ICON.upload}<span>${esc(t('brand_upload_bg'))}</span><input type="file" id="bBgFile" accept="image/*" hidden></label>
            <small class="muted" id="bgState">${esc(b.bg_image ? t('brand_bg_set') : t('brand_bg_none'))}</small></div>
          <fieldset class="field"><legend>${esc(t('brand_font'))}</legend><div class="seg three">${['normal', 'large', 'xlarge'].map((k) => `<label><input type="radio" name="font" value="${k}" ${b.font === k ? 'checked' : ''}><span>${esc(t('font_' + k))}</span></label>`).join('')}</div></fieldset>
        </div>
        <div class="row gap-s wrap sticky-actions">
          <button class="btn primary" id="bSave">${ICON.check}<span>${esc(t('save_for_all'))}</span></button>
          <button type="button" class="btn" id="bUndo">${esc(t('cancel_changes'))}</button>
          <button type="button" class="btn ghost" id="bReset">${esc(t('brand_reset'))}</button>
        </div>
      </form>
      <aside class="brand-preview" aria-label="${esc(t('preview'))}">
        <div class="bp-side"><div class="logo ${b.logo ? 'has-img' : ''}">${logoInner()}</div><div><b data-brand="name">${esc(brandName())}</b><small data-brand="org">${esc(brandOrg())}</small></div></div>
        <div class="bp-body">
          <div class="bp-card"><b>${esc(t('preview'))}</b><p class="muted small" data-brand="tagline">${esc(brandTagline())}</p>
            <div class="row gap-s wrap"><span class="btn primary sm">${esc(t('save'))}</span><span class="btn sm">${esc(t('cancel'))}</span><span class="ecn">WEH-TH-0001</span></div></div>
          <div class="stats small" style="margin:0"><div class="stat total"><span>${esc(t('total_equipment'))}</span><b>75</b></div><div class="stat st-operational"><span>${esc(t('st_operational'))}</span><b>60</b></div></div>
        </div>
      </aside>
    </div>`;
  const F = $('#bf');
  const read = () => ({ ...b, name: F.name.value.trim(), org_ar: F.org_ar.value.trim(), org_en: F.org_en.value.trim(), tagline_ar: F.tagline_ar.value.trim(), tagline_en: F.tagline_en.value.trim(),
    primary: F.primary.value, accent: F.accent.value, theme: F.theme.value, bg: F.bg.value, font: F.font.value });
  const preview = () => { b = read(); applyBranding(b, { save: false }); $('#bgImgBox').hidden = b.bg !== 'image'; $('#bLogoDel').hidden = !b.logo;
    $$('[data-pal]').forEach((x) => x.classList.toggle('on', x.dataset.pal === pal(b))); };
  F.addEventListener('input', preview); F.addEventListener('change', preview);
  $$('[data-pal]').forEach((x) => x.onclick = () => { const p = PALETTES.find((q) => q[0] === x.dataset.pal); F.primary.value = p[1]; F.accent.value = p[2]; preview(); });
  const upload = async (file, kind) => {
    if (!file) return null;
    if (file.size > 8 * 1024 * 1024) throw new Error(t('file_too_big'));
    const isSvg = file.type === 'image/svg+xml', logo = kind === 'logo';
    // a logo keeps its transparent background (PNG); a background picture is made lighter (JPEG)
    const blob = isSvg ? file : logo ? await compressImage(file, 512, 'image/png') : await compressImage(file, 1920);
    const ext = isSvg ? 'svg' : logo ? 'png' : 'jpg';
    const path = `branding/${kind}-${Date.now().toString(36)}.${ext}`;
    const up = await sb.storage.from('equipment-images').upload(path, blob, { contentType: isSvg ? 'image/svg+xml' : logo ? 'image/png' : 'image/jpeg', upsert: true });
    if (up.error) throw up.error;
    return sb.storage.from('equipment-images').getPublicUrl(path).data.publicUrl;
  };
  $('#bLogoFile').onchange = async (e) => { try { const url = await upload(e.target.files[0], 'logo'); b.logo = url; applyBranding(b, { save: false }); $('#bLogoDel').hidden = false; } catch (err) { fail(err); } };
  $('#bLogoDel').onclick = () => { b.logo = ''; applyBranding(b, { save: false }); $('#bLogoDel').hidden = true; };
  $('#bBgFile').onchange = async (e) => { try { const url = await upload(e.target.files[0], 'background'); b.bg_image = url; $('#bgState').textContent = t('brand_bg_set'); applyBranding(b, { save: false }); } catch (err) { fail(err); } };
  $('#bUndo').onclick = () => { applyBranding(saved, { save: false }); again(); };
  $('#bReset').onclick = async () => { if (!await confirmBox(t('brand_reset_q'))) return; await save({}); };
  const save = async (val) => {
    const { error } = await sb.from('app_settings').upsert({ key: 'branding', value: val, updated_at: new Date().toISOString() });
    if (error) return fail(error);
    applyBranding(val); track('settings_brand', { theme: val.theme, bg: val.bg, palette: pal(val) || 'custom' });
    toast(t('brand_saved')); again();
  };
  F.onsubmit = async (ev) => { ev.preventDefault(); const v = read(); Object.keys(v).forEach((k) => { if (v[k] === BRAND_DEFAULT[k]) delete v[k]; }); await save(v); };
  // leaving the page without saving puts the saved look back
  const off = () => { if (location.hash !== '#/admin/brand') { applyBranding(brandSavedNow(), { save: false }); removeEventListener('hashchange', off); } };
  const brandSavedNow = () => { try { return JSON.parse(localStorage.getItem('weh.branding') || '{}'); } catch { return {}; } };
  addEventListener('hashchange', off);
}
