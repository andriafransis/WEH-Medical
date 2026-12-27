import { sb, state, t, esc, $, nm, options, statusOptions, visibleBranches, canEditBranch, canEditData, canAdd, isManager, floorsOf, roomsOf, roomTypeById,
  toast, fail, compressImage, ICON, modal, track, curSection, mySections, sectionLabel, catsOf } from '../lib.js';

export async function render(view, { ecn }, ctx) {
  const editing = !!ecn;
  let e = {};
  if (editing) {
    const { data, error } = await sb.from('equipment').select('*').eq('ecn', ecn).maybeSingle();
    if (error) throw error;
    if (!data) { view.innerHTML = `<div class="empty"><p>${esc(t('not_found', { ecn }))}</p></div>`; return; }
    e = data;
    if (!canEditData(e.branch_id)) { location.hash = '#/e/' + encodeURIComponent(ecn); return; }
  } else if (!canAdd()) { location.hash = '#/equipment'; return; }
  if (!ctx.isCurrent()) return;
  ctx.setTitle(editing ? `${t('edit')} ${ecn}` : t('add_equipment'));

  const branches = visibleBranches().filter((b) => b.is_active && canEditBranch(b.id));
  const branchId = e.branch_id || sessionStorage.getItem('neh.lastBranch') || branches[0]?.id || '';
  const extra = Object.entries(e.extra || {});
  // section: an existing device keeps its own; a new one follows the switch (or ?sec=it)
  const qsec = new URLSearchParams(location.hash.split('?')[1] || '').get('sec');
  const sec = editing ? (e.section || 'medical') : (mySections().includes(qsec) ? qsec : curSection());
  const isIT = sec === 'it';
  const fld = (name, label, type = 'text', attrs = '') =>
    `<label class="field"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(e[name] ?? '')}" ${attrs}></label>`;

  view.innerHTML = `
    <a class="back" href="${editing ? '#/e/' + encodeURIComponent(ecn) : '#/equipment'}">${ICON.back}<span>${esc(t('back'))}</span></a>
    <div class="page-head"><div><h1>${esc(editing ? t(isIT ? 'edit_it' : 'edit_equipment') : t(isIT ? 'add_it' : 'add_equipment'))}</h1>
      <p class="muted">${editing ? `<span class="ecn">${esc(e.ecn)}</span> · ${esc(t('ecn_locked'))}` : esc(t('ecn_auto_hint'))}</p></div>
      ${!editing ? `<button type="button" class="btn primary" id="scanFirst">${ICON.qr}<span>${esc(t('scan_device_btn'))}</span></button>` : ''}</div>
    ${!editing ? `<p class="hint">${esc(t('scan_first_hint'))}</p>` : ''}
    ${!editing && mySections().length > 1 ? `<div class="sec-switch" id="formSec">${mySections().map((x) => `<a class="sec-b sec-${x} ${x === sec ? 'on' : ''}" href="#/equipment/new?sec=${x}">${x === 'it' ? ICON.pc : ICON.box}<span>${esc(sectionLabel(x))}</span></a>`).join('')}</div>` : ''}
    <form id="eqForm" class="stack" novalidate>
      <div class="panel"><h2>${esc(t('identification'))}</h2><div class="form-grid">
        ${fld('name', t('equipment_name') + ' *', 'text', 'required maxlength="200"')}
        <label class="field"><span>${esc(t('category'))}</span><select name="category_id">${options(catsOf(sec).filter((c) => c.is_active || c.id === e.category_id), e.category_id, { empty: '—' })}</select></label>
        ${fld('manufacturer', t('manufacturer'), 'text', 'list="manuList"')}
        ${fld('model', t('model'))}
        <label class="field"><span>${esc(t('serial_number'))}</span><div class="input-btn"><input name="serial_number" value="${esc(e.serial_number ?? new URLSearchParams(location.hash.split('?')[1] || '').get('serial') ?? '')}" dir="ltr">
          <button type="button" class="icon-btn" id="scanSerial" aria-label="${esc(t('scan_serial'))}" title="${esc(t('scan_serial'))}">${ICON.qr}</button></div></label>
        ${fld('legacy_code', t('legacy_code'), 'text', 'dir="ltr"')}
        ${fld('supplier', t('supplier'))}
        ${!editing ? `<label class="field"><span>${esc(t('status'))} *</span><select name="status" required>${statusOptions('operational')}</select></label>` : ''}
      </div><datalist id="manuList"></datalist></div>
      ${isIT ? `<div class="panel it-fields"><h2>${ICON.pc} ${esc(t('it_data'))}</h2><div class="form-grid">
        ${fld('hostname', t('hostname'), 'text', 'dir="ltr" maxlength="100" placeholder="REC-PC-01"')}
        ${fld('ip_address', t('ip_address'), 'text', 'dir="ltr" maxlength="45" inputmode="decimal" placeholder="192.168.1.20"')}
        ${fld('mac_address', t('mac_address'), 'text', 'dir="ltr" maxlength="30" placeholder="AA:BB:CC:DD:EE:FF"')}
        ${fld('os_version', t('os_version'), 'text', 'list="osList" maxlength="80"')}
        ${fld('user_name', t('device_user'), 'text', `maxlength="120" placeholder="${esc(t('device_user_ph'))}"`)}
      </div><datalist id="osList">${['Windows 11 Pro', 'Windows 10 Pro', 'Windows Server 2022', 'Windows Server 2019', 'Ubuntu', 'macOS', 'Android', 'iOS', 'Firmware'].map((x) => `<option value="${x}">`).join('')}</datalist></div>` : ''}

      <div class="panel"><h2>${esc(t('location_dates'))}</h2><div class="form-grid">
        <label class="field"><span>${esc(t('branch'))} *</span>
          <select name="branch_id" required ${editing ? 'disabled' : ''}>${options(editing ? state.branches : branches, branchId)}</select>
          ${editing ? `<small class="muted">${esc(t('branch_change_hint'))}</small>` : ''}</label>
        <label class="field"><span>${esc(t('floor'))}</span><select name="floor_id"></select></label>
        <label class="field"><span>${esc(t('room'))}</span><select name="room_id"></select></label>
        <label class="field"><span>${esc(t('department'))}</span><select name="department_id"></select></label>
        ${fld('location', t('location_detail'), 'text', `placeholder="${esc(t('location_detail_ph'))}"`)}
        ${fld('installation_date', t('installation_date'), 'date')}
        ${fld('purchase_date', t('purchase_date'), 'date')}
        ${fld('warranty_expiry', t('warranty_expiry'), 'date')}
      </div></div>

      <div class="panel"><h2>${esc(t('image'))} & ${esc(t('notes'))}</h2>
        <div class="img-field">
          <div class="img-prev" id="imgPrev">${e.image_url ? `<img src="${esc(e.image_url)}" alt="">` : ICON.camera}</div>
          <label class="btn"><input type="file" accept="image/*" capture="environment" id="imgInput" hidden>${ICON.camera}<span>${esc(t('choose_image'))}</span></label>
        </div>
        <label class="field"><span>${esc(t('notes'))}</span><textarea name="notes" rows="4" maxlength="4000">${esc(e.notes || '')}</textarea></label>
      </div>

      <div class="panel"><h2>${esc(t('extra_fields'))}</h2><p class="muted">${esc(t('extra_hint'))}</p>
        <div id="extraList" class="stack">${extra.map(([k, v]) => extraRow(k, v)).join('')}</div>
        <button type="button" class="btn sm" id="addExtra">${ICON.plus}<span>${esc(t('add_field'))}</span></button>
      </div>

      <div class="sticky-actions"><a class="btn" href="${editing ? '#/e/' + encodeURIComponent(ecn) : '#/equipment'}">${esc(t('cancel'))}</a>
        <button class="btn primary" type="submit">${esc(editing ? t('save_changes') : t('register_equipment'))}</button></div>
    </form>`;

  const form = $('#eqForm');
  const fillDept = () => {
    const b = form.branch_id.value;
    form.department_id.innerHTML = options(state.departments.filter((d) => d.branch_id === b && (d.is_active || d.id === e.department_id)), e.department_id, { empty: '—' });
  };
  const roomText = (r) => { const ty = roomTypeById(r.room_type_id); return ty ? `${r.name} — ${nm(ty)}` : r.name; };
  const fillFloor = () => {
    const b = form.branch_id.value;
    form.floor_id.innerHTML = options(floorsOf(b).filter((f) => f.is_active || f.id === e.floor_id), e.floor_id, { empty: '—', label: (f) => `${f.code} · ${nm(f)}` });
    fillRoom();
  };
  const fillRoom = () => {
    const f = form.floor_id.value;
    form.room_id.innerHTML = options(f ? roomsOf(f).filter((r) => r.is_active || r.id === e.room_id) : [], e.room_id, { empty: f ? '—' : t('pick_floor_first'), label: roomText });
    form.room_id.disabled = !f;
  };
  form.floor_id.onchange = () => { e.room_id = null; fillRoom(); };
  form.room_id.onchange = () => { // a room's department fills the department if empty
    const r = state.rooms.find((x) => x.id === form.room_id.value);
    if (r?.department_id && !form.department_id.value) form.department_id.value = r.department_id;
  };
  form.branch_id.onchange = () => { e.floor_id = null; e.room_id = null; fillDept(); fillFloor(); };
  fillDept(); fillFloor();
  sb.from('equipment').select('manufacturer').not('manufacturer', 'is', null).limit(1000).then(({ data }) => {
    const set = [...new Set((data || []).map((x) => x.manufacturer))].sort();
    $('#manuList').innerHTML = set.map((m) => `<option value="${esc(m)}">`).join('');
  });
  $('#addExtra').onclick = () => $('#extraList').insertAdjacentHTML('beforeend', extraRow('', ''));
  $('#extraList').onclick = (ev) => { if (ev.target.closest('[data-rm]')) ev.target.closest('.extra-row').remove(); };

  $('#scanFirst') && ($('#scanFirst').onclick = async () => (await import('./scan.js')).scanModal());
  $('#scanSerial').onclick = async () => {
    const { startScanner } = await import('../scanner.js');
    const m = modal(t('scan_serial'), `<div class="scan-box"><video playsinline muted></video><div class="scan-frame" aria-hidden="true"></div></div><p class="muted">${esc(t('scan_serial_hint'))}</p>`);
    let stop = null;
    const close = () => { try { stop && stop(); } catch {} m.close(); };
    m.el.addEventListener('click', (ev) => { if (ev.target === m.el || ev.target.closest('[data-close]')) { try { stop && stop(); } catch {} } }, true);
    try {
      stop = await startScanner(m.el.querySelector('video'), (txt) => { form.serial_number.value = txt.trim(); if (navigator.vibrate) navigator.vibrate(60); close(); toast(t('serial_scanned')); return true; });
    } catch (err) { m.el.querySelector('p').textContent = t('camera_failed'); }
  };
  let imageBlob = null;
  $('#imgInput').onchange = async (ev) => {
    const file = ev.target.files[0]; if (!file) return;
    try {
      imageBlob = await compressImage(file);
      $('#imgPrev').innerHTML = `<img src="${URL.createObjectURL(imageBlob)}" alt="">`;
    } catch (err) { fail(err); }
  };

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!form.name.value.trim()) { form.name.focus(); toast(t('name_required'), 'err'); return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const v = Object.fromEntries(new FormData(form));
      const rec = {
        name: v.name.trim(), category_id: v.category_id || null, manufacturer: v.manufacturer?.trim() || null, model: v.model?.trim() || null,
        serial_number: v.serial_number?.trim() || null, legacy_code: v.legacy_code?.trim() || null, supplier: v.supplier?.trim() || null,
        department_id: v.department_id || null, location: v.location?.trim() || null,
        floor_id: form.floor_id.value || null, room_id: form.room_id.value || null,
        installation_date: v.installation_date || null, purchase_date: v.purchase_date || null, warranty_expiry: v.warranty_expiry || null,
        notes: v.notes?.trim() || null, extra: collectExtra(),
      };
      if (isIT) Object.assign(rec, { hostname: v.hostname?.trim() || null, ip_address: v.ip_address?.trim() || null,
        mac_address: v.mac_address?.trim().toUpperCase() || null, os_version: v.os_version?.trim() || null, user_name: v.user_name?.trim() || null });
      let saved;
      if (editing) {
        const { data, error } = await sb.from('equipment').update(rec).eq('id', e.id).select('id,ecn').single();
        if (error) throw error; saved = data;
      } else {
        rec.branch_id = v.branch_id; rec.status = v.status; rec.section = sec;
        sessionStorage.setItem('neh.lastBranch', v.branch_id);
        const { data, error } = await sb.from('equipment').insert(rec).select('id,ecn').single();
        if (error) throw error; saved = data;
      }
      if (imageBlob) {
        const path = `${saved.ecn}/${Date.now()}.jpg`;
        const up = await sb.storage.from('equipment-images').upload(path, imageBlob, { contentType: 'image/jpeg', upsert: false });
        if (up.error) { toast(t('image_failed') + ': ' + up.error.message, 'err'); }
        else {
          const url = sb.storage.from('equipment-images').getPublicUrl(path).data.publicUrl;
          const { error } = await sb.from('equipment').update({ image_url: url }).eq('id', saved.id);
          if (error) toast(t('image_failed'), 'err');
        }
      }
      track(editing ? 'equipment_edit' : 'equipment_create', { ecn: saved.ecn, name: rec.name, section: sec });
      toast(editing ? t('saved') : t('registered_as', { ecn: saved.ecn }));
      location.hash = '#/e/' + encodeURIComponent(saved.ecn);
    } catch (err) { fail(err); } finally { btn.disabled = false; }
  };
}

function extraRow(k, v) {
  return `<div class="extra-row row gap-s"><input class="input" placeholder="${esc(t('field_name'))}" value="${esc(k)}" data-k aria-label="${esc(t('field_name'))}">
    <input class="input" placeholder="${esc(t('field_value'))}" value="${esc(v)}" data-v aria-label="${esc(t('field_value'))}">
    <button type="button" class="icon-btn" data-rm aria-label="${esc(t('remove'))}">${ICON.x}</button></div>`;
}
function collectExtra() {
  const o = {};
  document.querySelectorAll('#extraList .extra-row').forEach((r) => {
    const k = r.querySelector('[data-k]').value.trim(), v = r.querySelector('[data-v]').value.trim();
    if (k) o[k] = v;
  });
  return o;
}
