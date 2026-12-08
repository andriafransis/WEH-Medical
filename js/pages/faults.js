import { sb, state, t, esc, $, $$, nm, num, options, fmtDate, fmtDateTime, fetchAll, visibleBranches, branchById, floorsOf, roomsOf, roomTypeById,
  isManager, canEditBranch, canReport, modal, track, toast, fail, compressImage, ICON, XLSX, HOSPITAL, hasSection, mySections, myFaultSections, sectionLabel } from '../lib.js';

export const KINDS = ['breakdown', 'malfunction', 'maintenance', 'safety', 'supplies', 'building', 'other'];
export const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
export const FSTATUS = ['open', 'in_progress', 'waiting_parts', 'resolved', 'closed', 'cancelled'];
const ACTIVE = ['open', 'in_progress', 'waiting_parts'];
// open longer than this (hours) = late: urgent 4h, high 24h, normal 3 days, low 7 days
const LATE_H = { urgent: 4, high: 24, normal: 72, low: 168 };
export const isLate = (x) => ACTIVE.includes(x.status) && (x.hours_open ?? (Date.now() - new Date(x.reported_at)) / 36e5) > (LATE_H[x.priority] || 72);
export const fChip = (s) => `<span class="chip fs-${s}"><i></i>${esc(t('fs_' + s))}</span>`;
export const pChip = (p) => `<span class="pri pri-${p}">${esc(t('pr_' + p))}</span>`;
const canHandle = (branchId, sec = 'medical') => hasSection(sec) && (isManager() || (state.profile?.role === 'technician' && canEditBranch(branchId)));
export const secTag = (x) => `<span class="sec-tag ${x}">${esc(sectionLabel(x))}</span>`;
export const hours = (h) => h == null ? '—' : h < 1 ? t('mins', { n: num(Math.max(1, Math.round(h * 60))) }) : h < 48 ? t('hrs', { n: num(Math.round(h * 10) / 10) }) : t('days', { n: num(Math.round(h / 24 * 10) / 10) });
const placeOf = (f) => [f.branch_code, f.floor_code ? nm({ name_ar: f.floor_name_ar, name_en: f.floor_name_en }) : '', f.room_name, f.location].filter(Boolean).join(' · ');

// ---------- list ----------
export async function renderList(view, _a, ctx) {
  ctx.setTitle(t('nav_faults'));
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  const f = { tab: qs.get('tab') || 'active', branch: '', kind: '', q: '', sec: qs.get('sec') || '', month: qs.get('m') || '' };
  const nowYm = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 7);
  const months = Array.from({ length: 36 }, (_, i) => { const d = new Date(Date.UTC(+nowYm.slice(0, 4), +nowYm.slice(5) - 1 - i, 1)); return d.toISOString().slice(0, 7); });
  const mLabel = (ym) => `${t('m_' + +ym.slice(5))} ${ym.slice(0, 4)}`;
  const secs = myFaultSections();
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t('faults_title'))}</h1><p class="muted" id="fCount"></p></div>
      <div class="row gap-s wrap"><button class="btn" id="fXls">${ICON.download}<span>${esc(t('export_log'))}</span></button>
      ${isManager() || state.profile.role === 'technician' ? `<a class="btn" href="#/reports?r=monthly">${ICON.report}<span>${esc(t('monthly_report'))}</span></a>` : ''}
      ${canReport() ? `<a class="btn primary" href="#/faults/new">${ICON.plus}<span>${esc(t('report_fault'))}</span></a>` : ''}</div></div>
    <div class="panel filters">
      <div class="tabs" role="tablist">${[['active', 'ft_active'], ['late', 'ft_late'], ...(isManager() ? [['review', 'ft_review']] : []), ['mine', 'ft_mine'], ['done', 'ft_done'], ['all', 'ft_all']].map(([k, l]) =>
        `<button class="tab ${f.tab === k ? 'on' : ''}" data-tab="${k}" role="tab">${esc(t(l))}<span class="tab-n" data-n="${k}"></span></button>`).join('')}</div>
      ${secs.length > 1 ? `<div class="chips-row" role="group" aria-label="${esc(t('section'))}">${[['', t('all_sections')], ...secs.map((x) => [x, sectionLabel(x)])].map(([k, l]) =>
        `<button type="button" class="tag-btn ${f.sec === k ? 'on' : ''}" data-sec="${k}">${esc(l)}<span class="tab-n" data-sn="${k}"></span></button>`).join('')}</div>` : ''}
      <div class="filter-grid">
        <label class="field sm"><span>${esc(t('log_month'))}</span><select id="fm"><option value="">${esc(t('recent_months'))}</option>${months.map((m) => `<option value="${m}" ${m === f.month ? 'selected' : ''}>${esc(mLabel(m))}</option>`).join('')}</select></label>
        <label class="field sm"><span>${esc(t('search'))}</span><input id="fq" type="search" placeholder="${esc(t('fault_search_ph'))}"></label>
        <label class="field sm"><span>${esc(t('branch'))}</span><select id="fb">${options(visibleBranches(), '', { empty: t('all') })}</select></label>
        <label class="field sm"><span>${esc(t('fault_kind'))}</span><select id="fk">${options(KINDS.map((k) => ({ id: k })), '', { empty: t('all'), label: (x) => t('fk_' + x.id) })}</select></label>
      </div>
    </div>
    <div id="fList" class="fault-list"><div class="loading"><span class="spinner"></span></div></div>`;
  const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const recent = await fetchAll(() => sb.from('v_faults').select('*').or(`status.in.(open,in_progress,waiting_parts),reported_at.gte.${since}`).order('reported_at', { ascending: false }));
  if (!ctx.isCurrent()) return;
  let all = recent;
  // a month's log: every report of that month (older months are fetched when picked; nothing is ever deleted)
  async function loadMonth() {
    if (!f.month) { all = recent; return; }
    const [y, m] = f.month.split('-').map(Number);
    const from = new Date(`${f.month}-01T00:00:00+02:00`).toISOString(), to = new Date(`${new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)}-01T00:00:00+02:00`).toISOString();
    $('#fList').innerHTML = '<div class="loading"><span class="spinner"></span></div>';
    all = await fetchAll(() => sb.from('v_faults').select('*').gte('reported_at', from).lt('reported_at', to).order('reported_at', { ascending: false }));
  }
  if (f.month) { await loadMonth(); if (f.tab === 'active' && !qs.get('tab')) f.tab = 'all'; }
  const me = state.profile.id;
  const inTab = (x, tab) => tab === 'late' ? isLate(x) : tab === 'review' ? x.status === 'resolved' : tab === 'active' ? ACTIVE.includes(x.status) : tab === 'mine' ? (x.reported_by === me || x.assigned_to === me) : tab === 'done' ? !ACTIVE.includes(x.status) : true;
  const draw = () => {
    const s = f.q.toLowerCase();
    const inSec = all.filter((x) => secs.includes(x.section || 'medical'));
    $$('[data-sn]').forEach((el) => { const n = inSec.filter((x) => (!el.dataset.sn || x.section === el.dataset.sn) && ACTIVE.includes(x.status)).length; el.textContent = n ? ` ${num(n)}` : ''; });
    const base = inSec.filter((x) => (!f.sec || x.section === f.sec) && (!f.branch || x.branch_id === f.branch) && (!f.kind || x.kind === f.kind) &&
      (!s || [x.ref, x.title, x.description, x.ecn, x.equipment_name, x.room_name, x.reporter_name, x.assignee_name].some((v) => v && String(v).toLowerCase().includes(s))));
    $$('[data-n]').forEach((el) => { const n = base.filter((x) => inTab(x, el.dataset.n)).length; el.textContent = n ? ` ${num(n)}` : ''; });
    const rows = base.filter((x) => inTab(x, f.tab)).sort((a, b) => (ACTIVE.includes(b.status) - ACTIVE.includes(a.status)) || (PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority)) * (ACTIVE.includes(a.status) ? 1 : 0) || b.reported_at.localeCompare(a.reported_at));
    $('#fCount').textContent = f.month ? t('month_log_count', { m: mLabel(f.month), n: num(base.length) }) : t('faults_count', { n: num(inSec.filter((x) => ACTIVE.includes(x.status)).length) });
    shown = rows;
    $('#fList').innerHTML = rows.length ? rows.slice(0, 200).map((x) => `
      <a class="fault-card ${x.priority === 'urgent' && ACTIVE.includes(x.status) ? 'urgent' : ''}" href="#/f/${x.no}">
        <div class="fc-top"><span class="ref">${esc(x.ref)}</span>${secs.length > 1 ? secTag(x.section || 'medical') : ''}${pChip(x.priority)}${fChip(x.status)}${isLate(x) ? `<span class="late">${esc(t('late'))} · ${esc(hours(x.hours_open))}</span>` : ''}</div>
        <b class="fc-title">${esc(x.title)}</b>
        <div class="fc-meta">${x.ecn ? `<span class="ecn">${esc(x.ecn)}</span> ${esc(x.equipment_name || '')} · ` : `<span class="tag">${esc(t('fk_' + x.kind))}</span> `}${esc(placeOf(x))}</div>
        <div class="fc-foot muted"><span>${esc(x.reporter_name || '—')} · ${fmtDateTime(x.reported_at)}</span>
          ${x.assignee_name ? `<span>→ ${esc(x.assignee_name)}</span>` : ''}${x.device_down && ACTIVE.includes(x.status) ? `<span class="bad">${esc(t('device_down'))}</span>` : ''}</div>
        ${x.resolution ? `<div class="fc-fix"><b>${esc(t('corrective_action'))}:</b> ${esc(x.resolution)}</div>` : ''}
      </a>`).join('') : `<div class="panel empty">${ICON.shield}<p>${esc(f.tab === 'active' ? t('no_active_faults') : t('no_data'))}</p></div>`;
  };
  $$('[data-tab]').forEach((b) => b.onclick = () => { f.tab = b.dataset.tab; $$('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  let deb; $('#fq').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => { f.q = e.target.value.trim(); draw(); }, 150); };
  $('#fb').onchange = (e) => { f.branch = e.target.value; draw(); };
  $$('[data-sec]').forEach((b) => b.onclick = () => { f.sec = b.dataset.sec; $$('[data-sec]').forEach((x) => x.classList.toggle('on', x === b)); draw(); });
  $('#fk').onchange = (e) => { f.kind = e.target.value; draw(); };
  $('#fm').onchange = async (e) => {
    f.month = e.target.value; await loadMonth(); if (!ctx.isCurrent()) return;
    f.tab = f.month ? 'all' : 'active'; $$('[data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === f.tab));
    draw();
  };
  let shown = [];
  $('#fXls').onclick = () => exportLog(shown, f.month ? mLabel(f.month) : t('recent_months'));
  draw();
}

// the breakdown log as Excel: one row per report with the columns the engineering team asked for
export async function exportLog(rows, label) {
  try {
    const X = await XLSX();
    const head = [t('fault_no'), t('reported_at'), t('equipment_name'), t('ecn'), t('branch'), t('section'), t('fault_desc'), t('corrective_action'),
      t('technician'), t('response_time'), t('repair_time'), t('fixed_on'), t('status'), t('priority'), t('reported_by')];
    const data = rows.map((x) => [x.ref, fmtDateTime(x.reported_at), x.equipment_name || t('fk_' + x.kind), x.ecn || '', x.branch_code, sectionLabel(x.section || 'medical'),
      [x.title, x.description].filter(Boolean).join(' — '), x.resolution || '', x.resolver_name || x.assignee_name || '',
      hours(x.response_hours), hours(x.repair_hours), x.resolved_at ? fmtDateTime(x.resolved_at) : '', t('fs_' + x.status), t('pr_' + x.priority), x.reporter_name || '']);
    const ws = X.utils.aoa_to_sheet([[`${HOSPITAL.name_en} — ${t('breakdown_log')} — ${label}`], [], head, ...data]);
    ws['!cols'] = head.map((_, i) => ({ wch: [10, 17, 24, 15, 7, 12, 40, 36, 18, 10, 10, 17, 12, 9, 16][i] }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Breakdown Log');
    X.writeFile(wb, `WEH-Breakdown-Log-${label.replace(/\s+/g, '-')}.xlsx`);
    track('export_faults', { n: rows.length, label });
  } catch (e) { fail(e); }
}

// ---------- new report ----------
export async function renderNew(view, _a, ctx) {
  ctx.setTitle(t('report_fault'));
  if (!canReport()) { location.hash = '#/faults'; return; }
  const qs = new URLSearchParams(location.hash.split('?')[1] || '');
  let eq = null;
  if (qs.get('ecn')) {
    const { data } = await sb.from('v_equipment').select('id,ecn,name,section,branch_id,floor_id,room_id,branch_code,floor_code,room_name,location').eq('ecn', qs.get('ecn')).maybeSingle();
    eq = data;
  }
  if (!ctx.isCurrent()) return;
  const branches = visibleBranches().filter((b) => b.is_active);
  const br0 = eq?.branch_id || sessionStorage.getItem('weh.lastBranch') || branches[0]?.id;
  // what is the report about: a medical device, an IT device, or general maintenance (building, AC, plumbing …)
  const abouts = [...mySections(), 'general'];
  const about0 = eq ? (eq.section || 'medical') : qs.get('general') ? 'general' : abouts.includes(qs.get('sec')) ? qs.get('sec') : abouts[0];
  const aboutLbl = { medical: 'about_medical', it: 'about_it', general: 'about_general' };
  view.innerHTML = `
    <a class="back" href="${eq ? '#/e/' + encodeURIComponent(eq.ecn) : '#/faults'}">${ICON.back}<span>${esc(t('back'))}</span></a>
    <div class="page-head"><div><h1>${esc(t('report_fault'))}</h1><p class="muted">${esc(t('report_fault_sub'))}</p></div></div>
    <form id="ff" class="stack" novalidate>
      <div class="panel stack">
        <div class="seg ${abouts.length > 2 ? 'three' : ''}" role="radiogroup" aria-label="${esc(t('fault_about'))}">
          ${abouts.map((a) => `<label><input type="radio" name="about" value="${a}" ${a === about0 ? 'checked' : ''} ${eq && a !== about0 ? 'disabled' : ''}><span>${esc(t(aboutLbl[a]))}</span></label>`).join('')}
        </div>
        <div id="devBox" class="stack">
          ${eq ? `<div class="picked"><span class="ecn">${esc(eq.ecn)}</span> <b>${esc(eq.name)}</b><small class="muted">${esc([eq.branch_code, eq.floor_code, eq.room_name].filter(Boolean).join(' · '))}</small>
              <a class="btn sm" href="#/faults/new">${esc(t('change'))}</a></div>`
            : `<label class="field"><span>${esc(t('find_device'))}</span><input id="devQ" type="search" placeholder="${esc(t('find_device_ph'))}" autocomplete="off"></label>
               <div id="devRes" class="dev-results"></div>
               <a class="btn sm" href="#/scan">${ICON.qr}<span>${esc(t('scan_device'))}</span></a>`}
        </div>
        <fieldset class="field place-set" id="placeBox"><legend>${esc(t('fault_place'))}</legend>
          <div class="form-grid three">
            <label class="field"><span>${esc(t('branch'))} *</span><select name="branch_id" ${eq ? 'disabled' : ''}>${options(eq ? state.branches : branches, br0)}</select></label>
            <label class="field"><span>${esc(t('floor'))}</span><select name="floor_id"></select></label>
            <label class="field"><span>${esc(t('room'))}</span><select name="room_id"></select></label>
          </div>
          <label class="field"><span>${esc(t('fault_place_detail'))}</span><input name="location" maxlength="120" placeholder="${esc(t('fault_place_ph'))}" value="${esc(eq?.location || '')}"></label>
          ${eq ? `<small class="muted">${esc(t('fault_place_dev_hint'))}</small>` : ''}
        </fieldset>
      </div>
      <div class="panel stack">
        <label class="field"><span>${esc(t('fault_title'))} *</span><input name="title" required maxlength="160" placeholder="${esc(t('fault_title_ph'))}"></label>
        <div class="form-grid">
          <label class="field"><span>${esc(t('fault_kind'))}</span><select name="kind">${options(KINDS.map((k) => ({ id: k })), 'breakdown', { label: (x) => t('fk_' + x.id) })}</select></label>
          <label class="field"><span>${esc(t('priority'))}</span><select name="priority">${options(PRIORITIES.map((k) => ({ id: k })), 'normal', { label: (x) => t('pr_' + x.id) })}</select></label>
        </div>
        <label class="check" id="downBox"><input type="checkbox" name="device_down"><span>${esc(t('device_down_q'))}</span></label>
        <label class="field"><span>${esc(t('details'))}</span><textarea name="description" rows="4" maxlength="3000" placeholder="${esc(t('fault_desc_ph'))}"></textarea></label>
        <div class="img-field"><div class="img-prev" id="imgPrev">${ICON.camera}</div>
          <label class="btn"><input type="file" accept="image/*" capture="environment" id="imgIn" hidden>${ICON.camera}<span>${esc(t('add_photo'))}</span></label></div>
      </div>
      <div class="sticky-actions"><a class="btn" href="#/faults">${esc(t('cancel'))}</a><button class="btn primary" type="submit">${esc(t('send_report'))}</button></div>
    </form>`;
  const form = $('#ff');
  let picked = eq, list = null;
  let lastAbout = about0;
  const syncAbout = () => {
    const dev = form.about.value !== 'general';
    if (!eq && form.about.value !== lastAbout) { list = null; if ($('#devQ')) { $('#devQ').value = ''; $('#devRes').innerHTML = ''; } }
    lastAbout = form.about.value;
    $('#devBox').hidden = !dev; $('#downBox').hidden = !dev;
    $('#placeBox').hidden = dev && !picked;   // device: the place shows after the device is chosen (prefilled, can be changed)
    if (!dev && form.kind.value === 'breakdown') { form.kind.value = 'building'; }
  };
  const fillFloor = (sel) => { form.floor_id.innerHTML = options(floorsOf(form.branch_id.value).filter((x) => x.is_active || x.id === sel), sel || '', { empty: '—', label: (x) => `${x.code} · ${nm(x)}` }); fillRoom(eq?.room_id); };
  const fillRoom = (sel) => { const fl = form.floor_id.value; form.room_id.innerHTML = options(fl ? roomsOf(fl).filter((r) => r.is_active || r.id === sel) : [], sel || '', { empty: fl ? '—' : t('pick_floor_first'), label: (r) => { const ty = roomTypeById(r.room_type_id); return ty ? `${r.name} — ${nm(ty)}` : r.name; } }); };
  form.branch_id.onchange = () => fillFloor(); form.floor_id.onchange = () => fillRoom(); fillFloor(eq?.floor_id);
  form.querySelectorAll('[name=about]').forEach((r) => r.onchange = syncAbout); syncAbout();
  if (!eq) {
    let deb;
    $('#devQ').oninput = (e) => { clearTimeout(deb); deb = setTimeout(async () => {
      const q = e.target.value.trim().toLowerCase(); if (q.length < 2) { $('#devRes').innerHTML = ''; return; }
      if (!list) list = await fetchAll(() => sb.from('v_equipment').select('id,ecn,name,serial_number,model,branch_id,branch_code,floor_code,room_name,hostname,ip_address').eq('is_archived', false).eq('section', form.about.value));
      const hits = list.filter((x) => [x.ecn, x.name, x.serial_number, x.model, x.room_name, x.hostname, x.ip_address].some((v) => v && String(v).toLowerCase().includes(q))).slice(0, 8);
      $('#devRes').innerHTML = hits.map((x) => `<button type="button" class="dev-hit" data-id="${x.id}"><span class="ecn">${esc(x.ecn)}</span> <b>${esc(x.name)}</b><small class="muted">${esc([x.branch_code, x.floor_code, x.room_name].filter(Boolean).join(' · '))}</small></button>`).join('') || `<p class="muted">${esc(t('no_results'))}</p>`;
      $$('.dev-hit').forEach((b) => b.onclick = () => { location.hash = '#/faults/new?ecn=' + encodeURIComponent(list.find((x) => x.id === b.dataset.id).ecn); });
    }, 200); };
  }
  let img = null;
  $('#imgIn').onchange = async (e) => { const fl = e.target.files[0]; if (!fl) return; try { img = await compressImage(fl); $('#imgPrev').innerHTML = `<img src="${URL.createObjectURL(img)}" alt="">`; } catch (er) { fail(er); } };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    if (!form.title.value.trim()) { form.title.focus(); toast(t('fault_title_req'), 'err'); return; }
    const dev = form.about.value !== 'general';
    if (dev && !picked) { toast(t('pick_device'), 'err'); return; }
    const btn = form.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const rec = { title: form.title.value.trim(), description: form.description.value.trim() || null, kind: form.kind.value, priority: form.priority.value,
        device_down: dev && form.device_down.checked };
      Object.assign(rec, { floor_id: form.floor_id.value || null, room_id: form.room_id.value || null, location: form.location.value.trim() || null });
      if (dev) Object.assign(rec, { equipment_id: picked.id, branch_id: picked.branch_id });
      else Object.assign(rec, { branch_id: form.branch_id.value, section: 'general' });
      sessionStorage.setItem('weh.lastBranch', rec.branch_id);
      const { data, error } = await sb.from('faults').insert(rec).select('id,no').single();
      if (error) throw error;
      if (img) {
        const path = `faults/F-${data.no}-${Date.now()}.jpg`;
        const up = await sb.storage.from('equipment-images').upload(path, img, { contentType: 'image/jpeg' });
        if (!up.error) await sb.from('faults').update({ image_url: sb.storage.from('equipment-images').getPublicUrl(path).data.publicUrl }).eq('id', data.id);
      }
      toast(t('fault_sent', { ref: 'F-' + String(data.no).padStart(6, '0') }));
      track('fault_report', { ref: 'F-' + String(data.no).padStart(6, '0'), title: rec.title, ecn: picked?.ecn || null, priority: rec.priority });
      location.hash = '#/f/' + data.no;
    } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
}

// ---------- one report ----------
export async function renderOne(view, { no }, ctx) {
  const { data: f, error } = await sb.from('v_faults').select('*').eq('no', no).maybeSingle();
  if (error) throw error;
  if (!ctx.isCurrent()) return;
  if (!f) { view.innerHTML = `<div class="empty"><p>${esc(t('no_data'))}</p><a class="btn" href="#/faults">${esc(t('back'))}</a></div>`; return; }
  ctx.setTitle(`${f.ref} · ${f.title}`);
  const { data: ups } = await sb.from('fault_updates').select('*').eq('fault_id', f.id).order('created_at');
  if (!ctx.isCurrent()) return;
  const team = canHandle(f.branch_id, f.section || 'medical');
  const mgr = isManager() && hasSection(f.section || 'medical');
  const locked = !mgr && ['resolved', 'closed', 'cancelled'].includes(f.status);
  const mineOpen = f.reported_by === state.profile.id && f.status === 'open';
  const active = ACTIVE.includes(f.status);
  view.innerHTML = `
    <a class="back" href="#/faults">${ICON.back}<span>${esc(t('nav_faults'))}</span></a>
    <div class="panel fault-head">
      <div class="fc-top"><span class="ref big">${esc(f.ref)}</span>${secTag(f.section || 'medical')}${pChip(f.priority)}${fChip(f.status)}${isLate(f) ? `<span class="late">${esc(t('late'))}</span>` : ''}${f.device_down && active ? `<span class="chip st-out_of_service"><i></i>${esc(t('device_down'))}</span>` : ''}</div>
      <h1>${esc(f.title)}</h1>
      ${f.ecn ? `<a class="picked" href="#/e/${encodeURIComponent(f.ecn)}"><span class="ecn">${esc(f.ecn)}</span> <b>${esc(f.equipment_name)}</b><small class="muted">${esc(placeOf(f))}</small></a>`
              : `<p><span class="tag">${esc(t('fk_' + f.kind))}</span> ${esc(placeOf(f))}</p>`}
      ${f.description ? `<p class="pre">${esc(f.description)}</p>` : ''}
      ${f.image_url ? `<img class="fault-img" src="${esc(f.image_url)}" alt="">` : ''}
      <div class="kv"><span>${esc(t('reported_by'))}</span><b>${esc(f.reporter_name || '—')} · ${fmtDateTime(f.reported_at)}</b></div>
      <div class="kv"><span>${esc(t('assigned_to'))}</span><b>${esc(f.assignee_name || t('not_assigned'))}</b></div>
      <div class="kv"><span>${esc(active ? t('open_for') : t('took'))}</span><b>${esc(hours(f.hours_open))}</b></div>
      ${f.response_hours != null ? `<div class="kv"><span>${esc(t('response_time'))}</span><b>${esc(hours(f.response_hours))}</b></div>` : ''}
      ${f.repair_hours != null ? `<div class="kv"><span>${esc(t('repair_time'))}</span><b>${esc(hours(f.repair_hours))}</b></div>` : ''}
      ${f.resolution ? `<div class="kv"><span>${esc(t('resolution'))}</span><b>${esc(f.resolution)}</b></div>` : ''}
      ${f.resolver_name ? `<div class="kv"><span>${esc(t('fixed_by'))}</span><b>${esc(f.resolver_name)} · ${fmtDateTime(f.resolved_at)}</b></div>` : ''}
      ${f.closer_name ? `<div class="kv"><span>${esc(t('approved_by'))}</span><b>${esc(f.closer_name)} · ${fmtDateTime(f.closed_at)}</b></div>` : ''}
      ${f.status === 'resolved' ? `<div class="notice ${mgr ? 'warn' : ''}">${esc(mgr ? t('needs_approval') : t('waiting_approval'))}</div>` : ''}
      ${locked && team ? `<p class="muted small">${ICON.shield} ${esc(t('locked_note'))}</p>` : ''}
      <div class="row gap-s wrap actions-bar">
        ${mgr && f.status === 'resolved' ? `<button class="btn primary" id="approveBtn">${ICON.shield}<span>${esc(t('approve_close'))}</span></button>
          <button class="btn" id="reopenBtn">${ICON.back}<span>${esc(t('reopen'))}</span></button>` : ''}
        ${team && active && f.assigned_to !== state.profile.id ? `<button class="btn primary" id="takeBtn">${ICON.users}<span>${esc(t('take_it'))}</span></button>` : ''}
        ${team && !locked && (active || mgr) && f.status !== 'resolved' ? `<button class="btn ${active ? '' : 'primary'}" id="stBtn">${ICON.pulse}<span>${esc(t('update_status'))}</span></button>` : ''}
        ${team && active ? `<button class="btn" id="doneBtn">${ICON.shield}<span>${esc(t('mark_resolved'))}</span></button>` : ''}
        ${!team && !mineOpen ? `<p class="muted small">${esc(t('view_only_fault'))}</p>` : ''}
        ${mineOpen && !team ? `<button class="btn" id="cancelBtn">${ICON.x}<span>${esc(t('cancel_report'))}</span></button>` : ''}
      </div>
    </div>
    <div class="panel"><h2>${esc(t('fault_timeline'))}</h2>
      <ol class="timeline">${(ups || []).map((u) => `<li>
        <div class="tl-top">${u.new_status ? (u.old_status ? fChip(u.old_status) + ' <span class="arrow">→</span> ' : '') + fChip(u.new_status) : `<span class="tag">${esc(t('comment'))}</span>`}</div>
        ${u.note ? `<div class="pre">${esc(u.note)}</div>` : ''}
        <small class="muted">${esc(u.user_name || '—')} · ${fmtDateTime(u.created_at)}</small></li>`).join('')}</ol>
      ${(team && !locked) || (!team && canReport() && active) ? `<form class="row gap-s" id="cm"><input class="input" name="note" maxlength="1000" placeholder="${esc(t('add_comment'))}" aria-label="${esc(t('add_comment'))}"><button class="btn">${esc(t('send'))}</button></form>` : ''}
    </div>`;
  const again = () => renderOne(view, { no }, ctx);
  const run = async (args) => { const { error } = await sb.rpc('update_fault', { p_id: f.id, p_status: null, p_note: null, p_assigned_to: null, p_resolution: null, p_assign: false, ...args }); if (error) return fail(error), false; track('fault_update', { ref: f.ref, status: args.p_status || null, note: args.p_note || null, assigned: args.p_assign ? args.p_assigned_to : undefined }); toast(t('saved')); again(); return true; };
  $('#cm') && ($('#cm').onsubmit = (e) => { e.preventDefault(); const v = e.target.note.value.trim(); if (v) run({ p_note: v }); });
  $('#takeBtn') && ($('#takeBtn').onclick = () => run({ p_status: f.status === 'open' ? 'in_progress' : null, p_assigned_to: state.profile.id, p_assign: true, p_note: t('took_note') }));
  $('#cancelBtn') && ($('#cancelBtn').onclick = () => run({ p_status: 'cancelled', p_note: t('cancelled_by_reporter') }));
  const statusModal = async (preset) => {
    const { data: tm } = await sb.rpc('fault_team', { p_branch: f.branch_id, p_section: f.section || 'medical' });
    const m = modal(t('update_status'), `<form class="stack" id="sf">
      <label class="field"><span>${esc(t('status'))}</span><select name="status">${options(FSTATUS.filter((s) => mgr || s !== 'closed').map((s) => ({ id: s })), preset || f.status, { label: (x) => t('fs_' + x.id) })}</select></label>
      ${!mgr ? `<p class="hint">${esc(t('resolve_lock_hint'))}</p>` : ''}
      <label class="field"><span>${esc(t('assigned_to'))}</span><select name="assign">${options(tm || [], f.assigned_to, { empty: t('not_assigned'), label: (x) => x.full_name })}</select></label>
      <label class="field" id="resBox"><span>${esc(t('resolution'))}</span><textarea name="resolution" rows="3" maxlength="2000" placeholder="${esc(t('resolution_ph'))}">${esc(f.resolution || '')}</textarea></label>
      <label class="field"><span>${esc(t('note'))}</span><input name="note" maxlength="1000"></label>
      ${f.ecn ? `<p class="hint">${esc(t('fault_device_hint'))} <a href="#/e/${encodeURIComponent(f.ecn)}">${esc(f.ecn)}</a></p>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div></form>`);
    const sf = m.el.querySelector('#sf');
    const sync = () => { m.el.querySelector('#resBox').hidden = !['resolved', 'closed'].includes(sf.status.value); };
    sf.status.onchange = sync; sync();
    sf.onsubmit = async (e) => {
      e.preventDefault();
      if (['resolved', 'closed'].includes(sf.status.value) && !sf.resolution.value.trim()) { toast(t('resolution_req'), 'err'); sf.resolution.focus(); return; }
      if (await run({ p_status: sf.status.value, p_note: sf.note.value.trim() || null, p_assigned_to: sf.assign.value || null, p_assign: (sf.assign.value || null) !== (f.assigned_to || null), p_resolution: sf.resolution.value })) m.close();
    };
  };
  $('#stBtn') && ($('#stBtn').onclick = () => statusModal());
  $('#doneBtn') && ($('#doneBtn').onclick = () => statusModal('resolved'));
  const noteModal = (title, status, required) => {
    const m = modal(title, `<form class="stack" id="nf"><label class="field"><span>${esc(t('note'))}${required ? ' *' : ''}</span><textarea name="note" rows="3" maxlength="1000" ${required ? 'required' : ''}></textarea></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div></form>`);
    m.el.querySelector('#nf').onsubmit = async (e) => { e.preventDefault(); const n = e.target.note.value.trim(); if (required && !n) return; if (await run({ p_status: status, p_note: n || null })) m.close(); };
  };
  $('#approveBtn') && ($('#approveBtn').onclick = () => noteModal(t('approve_close'), 'closed', false));
  $('#reopenBtn') && ($('#reopenBtn').onclick = () => noteModal(t('reopen'), 'in_progress', true));
}

// ---------- weekly / monthly report (used by Reports page) ----------
export async function faultReport(fr) {
  let rows = await fetchAll(() => {
    let q = sb.from('v_faults').select('*').order('reported_at', { ascending: false });
    if (fr.from) q = q.gte('reported_at', fr.from);
    if (fr.to) q = q.lte('reported_at', fr.to + 'T23:59:59');
    return q;
  });
  if (fr.branch) rows = rows.filter((x) => x.branch_id === fr.branch);
  rows = rows.filter((x) => fr.section ? x.section === fr.section : myFaultSections().includes(x.section || 'medical'));
  if (fr.q) { const s = fr.q.toLowerCase(); rows = rows.filter((x) => [x.ref, x.title, x.ecn, x.equipment_name].some((v) => v && v.toLowerCase().includes(s))); }
  const done = rows.filter((x) => x.resolved_at && x.status !== 'cancelled');
  const avg = done.length ? done.reduce((s, x) => s + x.hours_open, 0) / done.length : null;
  const count = (key) => { const g = {}; rows.forEach((x) => { const k = key(x); g[k] = (g[k] || 0) + 1; }); return Object.entries(g).sort((a, b) => b[1] - a[1]); };
  const bySection = count((x) => sectionLabel(x.section || 'medical'));
  const byStatus = count((x) => t('fs_' + x.status)), byKind = count((x) => t('fk_' + x.kind)), byBranch = count((x) => x.branch_code);
  const byDevice = count((x) => x.ecn ? `${x.ecn} · ${x.equipment_name}` : '').filter(([k, n]) => k && n > 1).slice(0, 10);
  const byDay = count((x) => x.reported_at.slice(0, 10)).sort((a, b) => a[0].localeCompare(b[0]));
  const byPerson = count((x) => x.resolver_name || '').filter(([k]) => k);
  return { rows, bySection, late: rows.filter(isLate).length, byPerson, avg, open: rows.filter((x) => ACTIVE.includes(x.status)).length, done: done.length, byStatus, byKind, byBranch, byDevice, byDay, hours };
}
