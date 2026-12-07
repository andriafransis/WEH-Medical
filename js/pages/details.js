import { fChip } from './faults.js';
import { track } from '../lib.js';
import { sb, state, t, esc, $, nm, options, statusOptions, statusChip, statusLabel, fmtDate, fmtDateTime, branchById, deptById, floorsOf, roomsOf, roomById, roomTypeById, placeText as placeOf,
  canEditBranch, canChangeStatus, isManager, canReport, modal, toast, fail, qrDataUrl, equipUrl, ICON, STATUSES, HOSPITAL } from '../lib.js';

export async function render(view, { ecn }, ctx) {
  ctx.setTitle(ecn);
  const { data: e, error } = await sb.from('v_equipment').select('*').eq('ecn', ecn).maybeSingle();
  if (error) throw error;
  if (!ctx.isCurrent()) return;
  if (!e) {
    view.innerHTML = `<div class="empty">${ICON.search}<p>${esc(t('not_found', { ecn }))}</p><a class="btn" href="#/equipment">${esc(t('back_to_list'))}</a></div>`;
    return;
  }
  ctx.setTitle(`${e.ecn} · ${e.name}`);
  const canEdit = canEditBranch(e.branch_id);

  const [sh, th, au, qr, fl] = await Promise.all([
    sb.from('status_history').select('*').eq('equipment_id', e.id).order('changed_at', { ascending: false }),
    sb.from('transfer_history').select('*').eq('equipment_id', e.id).order('transferred_at', { ascending: false }),
    isManager() ? sb.from('audit_log').select('*').eq('equipment_id', e.id).order('created_at', { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    qrDataUrl(equipUrl(e.ecn)).catch(() => ''),
    sb.from('v_faults').select('no,ref,title,status,priority,reported_at,resolved_at,hours_open,resolution').eq('equipment_id', e.id).order('reported_at', { ascending: false }).limit(30),
  ]);
  for (const r of [sh, th, au]) if (r.error) throw r.error;
  if (!ctx.isCurrent()) return;

  const users = await userNames([...sh.data.map((x) => x.changed_by), ...th.data.map((x) => x.transferred_by)]);
  const who = (id) => users[id] || '—';
  const warrantyLeft = e.warranty_expiry ? Math.ceil((new Date(e.warranty_expiry) - new Date()) / 864e5) : null;
  const row = (label, value, cls = '') => `<div class="kv ${cls}"><span>${esc(label)}</span><b>${value}</b></div>`;
  const deptName = nm({ name_ar: e.department_name_ar, name_en: e.department_name_en });

  view.innerHTML = `
    <a class="back" href="#/equipment">${ICON.back}<span>${esc(t('back_to_list'))}</span></a>
    <div class="sheet-head"><b>${esc(HOSPITAL.name_en)}</b><span>${esc(t('device_sheet'))} · ${esc(t('generated_at'))}: ${fmtDateTime(new Date())}</span></div>
    <div class="detail-head panel">
      <div class="dh-img">${e.image_url ? `<img src="${esc(e.image_url)}" alt="${esc(e.name)}">` : `<div class="img-ph">${ICON.camera}<small>${esc(t('no_image'))}</small></div>`}</div>
      <div class="dh-main">
        <div class="ecn-big">${esc(e.ecn)}</div>
        <h1>${esc(e.name)}</h1>
        <p class="muted">${esc(e.manufacturer || '')} ${e.model ? '· ' + esc(e.model) : ''}</p>
        <div class="row gap-s wrap">${e.section === 'it' ? `<span class="sec-tag it">${esc(t('sec_it'))}</span>` : ''}${statusChip(e.status)}${e.is_archived ? `<span class="tag">${esc(t('archived'))}</span>` : ''}
          <span class="code">${esc(e.branch_code)}</span><span class="muted">${esc(nm({ name_ar: e.branch_name_ar, name_en: e.branch_name_en }))} · ${esc(placeOf(e))}</span></div>
        <div class="row gap-s wrap actions-bar no-print">
          ${canEdit ? `<a class="btn" href="#/e/${encodeURIComponent(e.ecn)}/edit">${ICON.edit}<span>${esc(t('edit'))}</span></a>` : ''}
          ${canChangeStatus(e.branch_id) ? `<button class="btn primary" id="stBtn">${ICON.pulse}<span>${esc(t('change_status'))}</span></button>` : ''}
          ${isManager() ? `<button class="btn" id="trBtn">${ICON.move}<span>${esc(t('transfer'))}</span></button>` : ''}
          ${isManager() ? `<button class="btn" id="arBtn">${ICON.archive}<span>${esc(e.is_archived ? t('unarchive') : t('archive'))}</span></button>` : ''}
          ${canReport() ? `<a class="btn" href="#/faults/new?ecn=${encodeURIComponent(e.ecn)}">${ICON.alert}<span>${esc(t('report_fault'))}</span></a>` : ''}
          <button class="btn" id="lblBtn">${ICON.print}<span>${esc(t('print_label'))}</span></button>
          <button class="btn" id="sheetBtn">${ICON.report}<span>${esc(t('print_sheet'))}</span></button>
        </div>
      </div>
      <div class="dh-qr hide-sm">${qr ? `<img src="${qr}" alt="${esc(t('qr_for', { ecn: e.ecn }))}">` : ''}<small>${esc(t('scan_to_open'))}</small></div>
    </div>

    <div class="grid-2">
      <div class="panel"><h2>${esc(t('identification'))}</h2>
        ${row(t('ecn'), `<span class="mono">${esc(e.ecn)}</span>`)}
        ${row(t('equipment_name'), esc(e.name))}
        ${row(t('category'), esc(nm({ name_ar: e.category_name_ar, name_en: e.category_name_en })))}
        ${row(t('manufacturer'), esc(e.manufacturer || '—'))}
        ${row(t('model'), esc(e.model || '—'))}
        ${row(t('serial_number'), `<span class="mono">${esc(e.serial_number || '—')}</span>`)}
        ${row(t('legacy_code'), esc(e.legacy_code || '—'))}
        ${row(t('supplier'), esc(e.supplier || '—'))}
      </div>
      <div class="panel"><h2>${esc(t('location_dates'))}</h2>
        ${row(t('branch'), esc(nm({ name_ar: e.branch_name_ar, name_en: e.branch_name_en })))}
        ${row(t('floor'), esc(e.floor_code ? nm({ name_ar: e.floor_name_ar, name_en: e.floor_name_en }) : '—'))}
        ${row(t('room'), esc(e.room_name ? e.room_name + (e.room_type_name_ar ? ' — ' + nm({ name_ar: e.room_type_name_ar, name_en: e.room_type_name_en }) : '') : '—'))}
        ${row(t('department'), esc(deptName))}
        ${row(t('location_detail'), esc(e.location || '—'))}
        ${row(t('installation_date'), fmtDate(e.installation_date))}
        ${row(t('purchase_date'), fmtDate(e.purchase_date))}
        ${row(t('warranty_expiry'), fmtDate(e.warranty_expiry) + (warrantyLeft !== null ? ` <small class="${warrantyLeft < 0 ? 'bad' : warrantyLeft < 90 ? 'warn' : 'muted'}">(${esc(warrantyLeft < 0 ? t('expired') : t('days_left', { n: warrantyLeft }))})</small>` : ''))}
        ${row(t('created_at'), fmtDateTime(e.created_at))}
        ${row(t('updated_at'), fmtDateTime(e.updated_at))}
      </div>
    </div>
    ${e.section === 'it' ? `<div class="panel it-fields"><h2>${esc(t('it_data'))}</h2><div class="kv-grid">
        ${row(t('hostname'), `<span class="mono">${esc(e.hostname || '—')}</span>`)}
        ${row(t('ip_address'), `<span class="mono">${esc(e.ip_address || '—')}</span>`)}
        ${row(t('mac_address'), `<span class="mono">${esc(e.mac_address || '—')}</span>`)}
        ${row(t('os_version'), esc(e.os_version || '—'))}
        ${row(t('device_user'), esc(e.user_name || '—'))}</div></div>` : ''}
    ${e.notes ? `<div class="panel"><h2>${esc(t('notes'))}</h2><p class="pre">${esc(e.notes)}</p></div>` : ''}

    <div class="panel"><h2>${esc(t('device_faults'))}${fl.data?.length ? ` <span class="tag">${fl.data.length}</span>` : ''}</h2>
      ${fl.data?.length ? `<ul class="mini-list">${fl.data.map((x) => `<li><a href="#/f/${x.no}"><span class="ecn">${esc(x.ref)}</span><span class="nm">${esc(x.title)}</span>${fChip(x.status)}<small class="muted">${fmtDate(x.reported_at)}${x.resolution ? ' · ' + esc(x.resolution) : ''}</small></a></li>`).join('')}</ul>` : `<p class="muted">${esc(t('no_faults_device'))}</p>`}
    </div>

    <div class="panel"><h2>${esc(t('status_history'))}</h2>
      ${sh.data.length ? `<ol class="timeline">${sh.data.map((x) => `<li>
        <div class="tl-top">${x.old_status ? statusChip(x.old_status) + ' <span class="arrow">→</span> ' : ''}${statusChip(x.new_status)}</div>
        <div>${esc(x.reason === 'Registered' ? t('registered') : (x.reason || '—'))}${x.remarks ? ` · <span class="muted">${esc(x.remarks)}</span>` : ''}</div>
        <small class="muted">${fmtDateTime(x.changed_at)} · ${esc(who(x.changed_by))}</small></li>`).join('')}</ol>` : `<p class="muted">${esc(t('no_data'))}</p>`}
    </div>

    <div class="panel"><h2>${esc(t('transfer_history'))}</h2>
      ${th.data.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('from'))}</th><th>${esc(t('to'))}</th><th>${esc(t('reason'))}</th><th>${esc(t('by'))}</th></tr></thead><tbody>
        ${th.data.map((x) => `<tr><td>${fmtDateTime(x.transferred_at)}</td>
          <td>${esc(placeText(x.from_branch_id, x.from_department_id, x.from_location, x.from_room_id))}</td>
          <td>${esc(placeText(x.to_branch_id, x.to_department_id, x.to_location, x.to_room_id))}</td>
          <td>${esc(x.reason || '—')}</td><td>${esc(who(x.transferred_by))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${esc(t('no_data'))}</p>`}
    </div>

    ${isManager() ? `<div class="panel"><h2>${esc(t('modification_history'))}</h2>
      ${au.data.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>${esc(t('date'))}</th><th>${esc(t('action'))}</th><th>${esc(t('changes'))}</th><th>${esc(t('by'))}</th></tr></thead><tbody>
        ${au.data.map((x) => `<tr><td>${fmtDateTime(x.created_at)}</td><td>${esc(t('act_' + x.action))}</td>
          <td class="changes">${diffHtml(x)}</td><td>${esc(x.user_email || '—')}</td></tr>`).join('')}</tbody></table></div>` : `<p class="muted">${esc(t('no_data'))}</p>`}
    </div>` : ''}`;

  const reload = () => render(view, { ecn }, ctx);
  $('#stBtn') && ($('#stBtn').onclick = () => statusModal(e, reload));
  $('#trBtn') && ($('#trBtn').onclick = () => transferModal(e, reload));
  $('#arBtn') && ($('#arBtn').onclick = () => archiveModal(e, reload));
  $('#sheetBtn').onclick = () => { track('print_sheet', { ecn: e.ecn }); document.body.classList.add('print-sheet'); window.print(); setTimeout(() => document.body.classList.remove('print-sheet'), 800); };
  $('#lblBtn').onclick = () => { sessionStorage.setItem('neh.labels', JSON.stringify([e.ecn])); location.hash = '#/labels'; };
}

function placeText(b, d, loc, room) {
  const br = branchById(b), de = deptById(d), r = roomById(room);
  return [br ? br.code : '', r ? r.name : '', de ? nm(de) : '', loc || ''].filter(Boolean).join(' · ') || '—';
}

const HIDE = new Set(['id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'extra', 'ecn_branch_id']);
function fieldLabel(k) {
  const map = { floor_id: 'floor', room_id: 'room', location: 'location_detail', branch_id: 'branch', department_id: 'department', category_id: 'category', warranty_expiry: 'warranty_expiry', is_archived: 'archived', name: 'equipment_name', image_url: 'image' };
  return t(map[k] || k);
}
function fieldValue(k, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (k === 'branch_id') return branchById(v)?.code || v;
  if (k === 'department_id') return nm(deptById(v));
  if (k === 'room_id') return roomById(v)?.name || v;
  if (k === 'floor_id') { const f = state.floors.find((x) => x.id === v); return f ? f.code : v; }
  if (k === 'category_id') return nm(state.categories.find((c) => c.id === v));
  if (k === 'status') return statusLabel(v);
  if (k === 'is_archived') return v ? t('yes') : t('no');
  if (k === 'image_url') return t('image');
  return String(v);
}
export function diffHtml(x) {
  const nw = x.new_data || {}, old = x.old_data || {};
  if (x.action === 'create') return `<span class="muted">${esc(t('record_created'))}</span>`;
  const keys = Object.keys(nw).filter((k) => !HIDE.has(k));
  if (!keys.length) return '—';
  return keys.map((k) => `<div><b>${esc(fieldLabel(k))}:</b> <s>${esc(fieldValue(k, old[k]))}</s> → ${esc(fieldValue(k, nw[k]))}</div>`).join('');
}

async function userNames(ids) {
  const u = [...new Set(ids.filter(Boolean))];
  const out = {};
  if (state.profile && u.includes(state.profile.id)) out[state.profile.id] = state.profile.full_name || state.profile.email;
  if (!u.length || !isManager()) return out;
  const { data } = await sb.from('profiles').select('id,full_name,email').in('id', u);
  (data || []).forEach((p) => out[p.id] = p.full_name || p.email);
  return out;
}

function statusModal(e, done) {
  const allowed = STATUSES.filter((s) => s !== e.status && (isManager() || s !== 'decommissioned'));
  const m = modal(t('change_status'), `
    <form class="stack" id="stForm">
      <div class="kv"><span>${esc(t('current_status'))}</span><b>${statusChip(e.status)}</b></div>
      <label class="field"><span>${esc(t('new_status'))} *</span><select name="status" required>${options(allowed.map((s) => ({ id: s })), '', { empty: '—', label: (x) => statusLabel(x.id) })}</select></label>
      <label class="field"><span>${esc(t('reason'))} *</span><input name="reason" required maxlength="300"></label>
      <label class="field"><span>${esc(t('remarks'))}</span><textarea name="remarks" rows="3" maxlength="1000"></textarea></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#stForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const btn = ev.target.querySelector('.primary'); btn.disabled = true;
    const { error } = await sb.rpc('change_status', { p_id: e.id, p_status: f.status, p_reason: f.reason, p_remarks: f.remarks || null });
    btn.disabled = false;
    if (error) return fail(error);
    track('status_change', { ecn: e.ecn, from: e.status, to: f.status, reason: f.reason });
    m.close(); toast(t('saved')); done();
  };
}

function transferModal(e, done) {
  const m = modal(t('transfer'), `
    <form class="stack" id="trForm">
      <p class="hint">${esc(t('transfer_hint'))}</p>
      <label class="field"><span>${esc(t('branch'))} *</span><select name="branch" required>${options(state.branches.filter((b) => b.is_active), e.branch_id)}</select></label>
      <label class="field"><span>${esc(t('floor'))}</span><select name="floor"></select></label>
      <label class="field"><span>${esc(t('room'))}</span><select name="room"></select></label>
      <label class="field"><span>${esc(t('department'))}</span><select name="department"></select></label>
      <label class="field"><span>${esc(t('location_detail'))}</span><input name="location" value="${esc(e.location || '')}"></label>
      <label class="field"><span>${esc(t('reason'))} *</span><input name="reason" required maxlength="300"></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  const form = m.el.querySelector('#trForm');
  const fill = () => {
    const b = form.branch.value;
    form.department.innerHTML = options(state.departments.filter((d) => d.branch_id === b && d.is_active), b === e.branch_id ? e.department_id : '', { empty: '—' });
  };
  const fillFloor = () => {
    const b = form.branch.value;
    form.floor.innerHTML = options(floorsOf(b).filter((f) => f.is_active), b === e.branch_id ? e.floor_id : '', { empty: '—', label: (f) => `${f.code} · ${nm(f)}` });
    fillRoom();
  };
  const fillRoom = () => {
    const f = form.floor.value;
    form.room.innerHTML = options(f ? roomsOf(f).filter((r) => r.is_active) : [], f === e.floor_id ? e.room_id : '', { empty: '—',
      label: (r) => { const ty = roomTypeById(r.room_type_id); return ty ? `${r.name} — ${nm(ty)}` : r.name; } });
  };
  form.floor.onchange = fillRoom;
  form.branch.onchange = () => { fill(); fillFloor(); }; fill(); fillFloor();
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('.primary'); btn.disabled = true;
    const { error } = await sb.rpc('transfer_equipment', { p_id: e.id, p_branch: form.branch.value, p_department: form.department.value || null, p_location: form.location.value || null, p_reason: form.reason.value,
      p_floor: form.floor.value || null, p_room: form.room.value || null });
    btn.disabled = false;
    if (error) return fail(error);
    track('transfer', { ecn: e.ecn, to_branch: form.branch.value, room: form.room.value || null, reason: form.reason.value });
    m.close(); toast(t('saved')); done();
  };
}

function archiveModal(e, done) {
  const m = modal(e.is_archived ? t('unarchive') : t('archive'), `
    <form class="stack" id="arForm">
      <p>${esc(e.is_archived ? t('unarchive_hint') : t('archive_hint'))}</p>
      <label class="field"><span>${esc(t('reason'))} *</span><input name="reason" required maxlength="300"></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div>
    </form>`);
  m.el.querySelector('#arForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const { error } = await sb.rpc('set_archived', { p_id: e.id, p_archived: !e.is_archived, p_reason: ev.target.reason.value });
    if (error) return fail(error);
    track(e.is_archived ? 'unarchive' : 'archive', { ecn: e.ecn, reason: ev.target.reason.value });
    m.close(); toast(t('saved')); done();
  };
}
