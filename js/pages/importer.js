import { sb, state, t, esc, $, nm, num, statusLabel, fetchAll, ICON, XLSX, toast, fail, loadRefs, STATUSES, floorsOf, track, curSection, sectionSwitch, bindSectionSwitch, catsOf } from '../lib.js';

const FLOOR_WORDS = { 'الارضي': 'G', 'الأرضي': 'G', 'ارضي': 'G', 'أرضي': 'G', 'ground': 'G', 'الاول': '1', 'الأول': '1', 'first': '1', 'الثاني': '2', 'التاني': '2', 'second': '2', 'الثالث': '3', 'التالت': '3', 'third': '3', 'الرابع': '4', 'fourth': '4', 'البدروم': 'B', 'basement': 'B' };
function floorCode(v) {
  const s = String(v ?? '').trim(); if (!s) return '';
  if (/^(UG|LG|G|B\d?|M|R|\d{1,2})$/i.test(s)) return s.toUpperCase();
  for (const [w, c] of Object.entries(FLOOR_WORDS)) if (s.toLowerCase().includes(w)) return c;
  const m = s.match(/\b(UG|LG|G|\d{1,2})\b/i); if (m) return m[1].toUpperCase();
  return s.slice(0, 6).toUpperCase();
}

// header aliases (lower-case, any language) → field
const ALIASES = {
  ecn: ['ecn', 'رقم التحكم', 'equipment control number'],
  legacy_code: ['old code', 'legacy code', 'الكود القديم', 'كود قديم', 'asset code', 'code'],
  name: ['equipment name', 'name', 'اسم الجهاز', 'الجهاز', 'device', 'device name'],
  category: ['category', 'التصنيف', 'الفئة', 'type'],
  manufacturer: ['manufacturer', 'الشركة المصنعة', 'الشركة', 'brand', 'make'],
  model: ['model', 'model number', 'الموديل', 'موديل'],
  serial_number: ['serial number', 'serial', 'sn', 's/n', 'الرقم التسلسلي', 'سيريال', 'السيريال'],
  branch_code: ['branch code', 'branch', 'كود الفرع', 'الفرع'],
  department: ['department', 'القسم', 'dept'],
  location: ['exact location', 'location', 'location details', 'المكان بالتحديد', 'تفاصيل المكان', 'الموقع'],
  floor: ['floor', 'floor code', 'level', 'الدور', 'دور'],
  room: ['room', 'place', 'room / place', 'room name', 'الغرفة', 'المكان', 'الغرفة / المكان', 'اسم المكان'],
  room_type: ['room type', 'place type', 'نوع المكان', 'نوع الغرفة', 'تصنيف المكان'],
  installation_date: ['installation date', 'تاريخ التركيب'],
  purchase_date: ['purchase date', 'تاريخ الشراء'],
  warranty_expiry: ['warranty expiry', 'warranty expiration date', 'warranty', 'انتهاء الضمان', 'الضمان'],
  supplier: ['supplier', 'vendor', 'المورد', 'الوكيل'],
  status: ['status', 'operational status', 'الحالة'],
  notes: ['notes', 'remarks', 'ملاحظات'],
  hostname: ['hostname', 'host name', 'computer name', 'pc name', 'اسم الجهاز على الشبكة', 'اسم الكمبيوتر'],
  ip_address: ['ip', 'ip address', 'عنوان ip', 'الاي بي', 'الآي بي'],
  mac_address: ['mac', 'mac address', 'عنوان mac', 'الماك'],
  os_version: ['os', 'operating system', 'os version', 'نظام التشغيل', 'الويندوز'],
  user_name: ['user', 'user name', 'assigned user', 'المستخدم', 'مستخدم الجهاز', 'اسم المستخدم'],
};
const STATUS_WORDS = {
  operational: ['operational', 'working', 'يعمل', 'شغال', 'سليم'],
  under_maintenance: ['under maintenance', 'maintenance', 'تحت الصيانة', 'صيانة'],
  out_of_service: ['out of service', 'out-of-service', 'خارج الخدمة', 'عطلان', 'معطل'],
  under_installation: ['under installation', 'installation', 'تحت التركيب'],
  decommissioned: ['decommissioned', 'مستبعد من الخدمة', 'مستبعد', 'كهنة'],
};
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

function mapHeader(h) {
  const parts = String(h).split(/[|\n]/).map(norm).filter(Boolean);
  for (const p of [norm(h), ...parts]) for (const [f, al] of Object.entries(ALIASES)) if (al.includes(p)) return f;
  return null;
}
function parseStatus(v) {
  const s = norm(v); if (!s) return 'operational';
  for (const [k, words] of Object.entries(STATUS_WORDS)) if (k === s.replace(/ /g, '_') || words.includes(s)) return k;
  return null;
}
function parseDate(v) {
  if (v === null || v === undefined || v === '') return { ok: true, v: null };
  if (v instanceof Date && !isNaN(v)) return { ok: true, v: new Date(v.getTime() - v.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) };
  if (typeof v === 'number') { const d = new Date(Math.round((v - 25569) * 864e5)); return { ok: true, v: d.toISOString().slice(0, 10) }; }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return { ok: true, v: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` };
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) return { ok: true, v: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` };
  if (/^\d{4}$/.test(s)) return { ok: true, v: `${s}-01-01` };
  return { ok: false, v: s };
}

export async function render(view, _a, ctx) {
  ctx.setTitle(t('nav_import'));
  const sec = curSection();
  view.innerHTML = `
    <div class="page-head"><div><h1>${esc(t(sec === 'it' ? 'import_title_it' : 'import_title'))}</h1><p class="muted">${esc(t('import_sub'))}</p></div>
      <a class="btn" href="./${sec === 'it' ? 'WEH-MEMS-IT-Import-Template.xlsx' : 'WEH-MEMS-Import-Template.xlsx'}" download>${ICON.download}<span>${esc(t('download_template'))}</span></a></div>
    ${sectionSwitch('impSec')}
    <div class="panel">
      <label class="drop" id="drop">
        <input type="file" id="file" accept=".xlsx,.xls,.csv" hidden>
        ${ICON.upload}<b>${esc(t('choose_file'))}</b><small class="muted">.xlsx · .xls · .csv</small>
      </label>
      <div class="row gap-s wrap" id="sheetPick"></div>
    </div>
    <div id="preview"></div>`;
  bindSectionSwitch(() => render(view, _a, ctx), 'impSec');
  const input = $('#file');
  $('#drop').addEventListener('dragover', (e) => { e.preventDefault(); $('#drop').classList.add('over'); });
  $('#drop').addEventListener('dragleave', () => $('#drop').classList.remove('over'));
  $('#drop').addEventListener('drop', (e) => { e.preventDefault(); $('#drop').classList.remove('over'); if (e.dataTransfer.files[0]) handle(e.dataTransfer.files[0]); });
  input.onchange = () => input.files[0] && handle(input.files[0]);

  async function handle(file) {
    $('#preview').innerHTML = `<div class="loading"><span class="spinner"></span></div>`;
    try {
      const X = await XLSX();
      const wb = X.read(await file.arrayBuffer(), { cellDates: true });
      const names = wb.SheetNames;
      const best = names.find((n) => /equipment|جرد|أجهزة|اجهزة/i.test(n)) || names.find((n) => n !== 'تعليمات' && n !== 'Lists') || names[0];
      $('#sheetPick').innerHTML = names.length > 1 ? `<span class="muted">${esc(t('sheets'))}:</span>` + names.map((n) => `<button class="btn sm ${n === best ? 'primary' : ''}" data-s="${esc(n)}">${esc(n)}</button>`).join('') : '';
      $('#sheetPick').querySelectorAll('[data-s]').forEach((b) => b.onclick = () => {
        $('#sheetPick').querySelectorAll('[data-s]').forEach((x) => x.classList.toggle('primary', x === b));
        analyse(X, wb.Sheets[b.dataset.s]).catch(fail);
      });
      await analyse(X, wb.Sheets[best]);
    } catch (e) { fail(e); $('#preview').innerHTML = ''; }
  }

  async function analyse(X, ws) {
    const aoa = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
    // find header row: first row (in first 10) that maps ≥2 known columns
    let hr = 0, best = -1;
    for (let i = 0; i < Math.min(10, aoa.length); i++) {
      const n = aoa[i].filter((h) => mapHeader(h)).length;
      if (n > best) { best = n; hr = i; }
    }
    const headers = aoa[hr] || [];
    const map = headers.map(mapHeader);
    const unmapped = headers.filter((h, i) => String(h).trim() && !map[i]);
    const rows = aoa.slice(hr + 1).filter((r) => r.some((c) => String(c).trim() !== ''))
      .filter((r) => !r.some((c) => String(c).includes('صف مثال'))); // skip the template's example row

    const existing = await fetchAll(() => sb.from('equipment').select('ecn,serial_number'));
    const dbSerials = new Set(existing.map((x) => norm(x.serial_number)).filter(Boolean));
    const dbEcns = new Set(existing.map((x) => x.ecn));
    const seenSerial = new Map(), seenEcn = new Map();
    const branchByCode = Object.fromEntries(state.branches.map((b) => [b.code, b]));
    const newDepts = new Map(), newFloors = new Map(), newRooms = new Map();

    const items = rows.map((r, idx) => {
      const o = { _row: hr + idx + 2, _errors: [], _warns: [] };
      map.forEach((f, i) => { if (f) o[f] = typeof r[i] === 'string' ? r[i].trim() : r[i]; });
      unmapped.length && (o._extra = Object.fromEntries(headers.map((h, i) => [h, r[i]]).filter(([h, v], i) => !map[i] && String(h).trim() && String(v).trim())));
      if (!o.name) o._errors.push(t('imp_no_name'));
      const bc = String(o.branch_code || '').toUpperCase().trim();
      const br = branchByCode[bc] || state.branches.find((b) => norm(b.name_ar) === norm(o.branch_code) || norm(b.name_en) === norm(o.branch_code));
      if (!br) o._errors.push(t('imp_bad_branch', { v: o.branch_code || '—' })); else o.branch = br;
      const st = parseStatus(o.status);
      if (!st) o._errors.push(t('imp_bad_status', { v: o.status })); else o.status_v = st;
      for (const df of ['installation_date', 'purchase_date', 'warranty_expiry']) {
        const p = parseDate(o[df]);
        if (!p.ok) o._errors.push(t('imp_bad_date', { f: t(df), v: p.v })); else o[df + '_v'] = p.v;
      }
      if (o.category) {
        const pool = [...catsOf(sec), ...state.categories];
        const c = pool.find((c) => norm(c.name_en) === norm(o.category) || norm(c.name_ar) === norm(o.category));
        if (c) o.category_id = c.id; else o._warns.push(t('imp_unknown_cat', { v: o.category }));
      }
      if (o.department && br) {
        const d = state.departments.find((d) => d.branch_id === br.id && (norm(d.name_en) === norm(o.department) || norm(d.name_ar) === norm(o.department)));
        if (d) o.department_id = d.id;
        else { o._warns.push(t('imp_new_dept', { v: o.department })); newDepts.set(br.id + '|' + norm(o.department), { branch_id: br.id, name: String(o.department).trim() }); }
      }
      if (o.floor !== undefined && String(o.floor).trim() && br) {
        const code = floorCode(o.floor);
        const fl = floorsOf(br.id).find((f) => f.code === code || norm(f.name_ar) === norm(o.floor) || norm(f.name_en) === norm(o.floor));
        o._floorKey = br.id + '|' + (fl ? fl.code : code);
        if (fl) o.floor_id = fl.id;
        else { o._warns.push(t('imp_new_floor', { v: o.floor })); newFloors.set(o._floorKey, { branch_id: br.id, code, name: String(o.floor).trim() }); }
      }
      if (o.room !== undefined && String(o.room).trim() && br) {
        if (!o._floorKey) o._errors.push(t('imp_room_no_floor'));
        else {
          const rn = String(o.room).trim();
          const rm = o.floor_id && state.rooms.find((r) => r.floor_id === o.floor_id && norm(r.name) === norm(rn));
          let rt = null;
          if (o.room_type) { rt = state.roomTypes.find((x) => norm(x.name_en) === norm(o.room_type) || norm(x.name_ar) === norm(o.room_type)); if (!rt) o._warns.push(t('imp_unknown_rtype', { v: o.room_type })); }
          o._roomKey = o._floorKey + '|' + norm(rn);
          if (rm) o.room_id = rm.id;
          else { o._warns.push(t('imp_new_room', { v: rn })); if (!newRooms.has(o._roomKey)) newRooms.set(o._roomKey, { floorKey: o._floorKey, branch_id: br.id, name: rn, room_type_id: rt?.id || null }); }
        }
      }
      const sn = norm(o.serial_number);
      if (sn) {
        if (dbSerials.has(sn)) o._errors.push(t('imp_serial_db', { v: o.serial_number }));
        if (seenSerial.has(sn)) o._errors.push(t('imp_serial_file', { r: seenSerial.get(sn) }));
        else seenSerial.set(sn, o._row);
      }
      if (o.ecn) {
        o.ecn = String(o.ecn).toUpperCase().trim();
        if (dbEcns.has(o.ecn)) o._errors.push(t('imp_ecn_db', { v: o.ecn }));
        if (seenEcn.has(o.ecn)) o._errors.push(t('imp_ecn_file', { r: seenEcn.get(o.ecn) }));
        else seenEcn.set(o.ecn, o._row);
        const s = state.ecn;
        if (br && !o.ecn.startsWith(`${s.prefix}${s.separator}${sec === 'it' ? 'IT' + s.separator : ''}${br.code}${s.separator}`)) o._errors.push(t('imp_ecn_format', { v: o.ecn }));
      }
      return o;
    });

    const ok = items.filter((x) => !x._errors.length);
    const bad = items.length - ok.length;
    const mappedList = headers.map((h, i) => map[i] ? `<span class="tag ok">${esc(h)} → ${esc(t(map[i]))}</span>` : '').join('');
    const required = ['name', 'branch_code'];
    const missingCols = required.filter((f) => !map.includes(f));

    $('#preview').innerHTML = `
      <div class="panel">
        <h2>${esc(t('imp_analysis'))}</h2>
        <div class="stats small">
          <div class="stat total"><span>${esc(t('imp_rows'))}</span><b>${num(items.length)}</b></div>
          <div class="stat st-operational"><span>${esc(t('imp_ready'))}</span><b>${num(ok.length)}</b></div>
          <div class="stat st-out_of_service"><span>${esc(t('imp_errors'))}</span><b>${num(bad)}</b></div>
          <div class="stat st-under_maintenance"><span>${esc(t('imp_new_ecn'))}</span><b>${num(ok.filter((x) => !x.ecn).length)}</b></div>
        </div>
        <p><b>${esc(t('imp_mapped'))}:</b></p><div class="tags">${mappedList || '—'}</div>
        ${unmapped.length ? `<p class="hint">${esc(t('imp_unmapped', { cols: unmapped.join('، ') }))}</p>` : ''}
        ${missingCols.length ? `<div class="notice err">${esc(t('imp_missing_cols', { cols: missingCols.map((c) => t(c)).join('، ') }))}</div>` : ''}
        ${newFloors.size || newRooms.size ? `<p class="hint">${esc(t('imp_new_places', { f: newFloors.size, r: newRooms.size }))}</p>` : ''}
        ${newDepts.size ? `<p class="hint">${esc(t('imp_new_depts', { n: newDepts.size }))}: ${esc([...newDepts.values()].map((d) => d.name).join('، '))}</p>` : ''}
        <div class="row gap-s wrap">
          <button class="btn primary" id="doImport" ${ok.length && !missingCols.length ? '' : 'disabled'}>${ICON.upload}<span>${esc(t('imp_save', { n: num(ok.length) }))}</span></button>
          ${bad ? `<label class="check"><input type="checkbox" id="onlyBad"><span>${esc(t('imp_only_errors'))}</span></label>` : ''}
        </div>
        <div id="impProgress"></div>
      </div>
      <div class="panel flush"><div class="table-wrap"><table class="table" id="impTable"><thead><tr>
        <th>#</th><th>${esc(t('result'))}</th><th>${esc(t('ecn'))}</th><th>${esc(t('equipment_name'))}</th><th>${esc(t('branch'))}</th><th>${esc(t('department'))}</th><th>${esc(t('place'))}</th>
        <th>${esc(t('serial_number'))}</th><th>${esc(t('status'))}</th><th>${esc(t('installation_date'))}</th></tr></thead><tbody></tbody></table></div></div>`;
    const draw = (onlyBad) => {
      const list = (onlyBad ? items.filter((x) => x._errors.length) : items).slice(0, 1000);
      $('#impTable tbody').innerHTML = list.map((x) => `<tr class="${x._errors.length ? 'row-err' : x._warns.length ? 'row-warn' : ''}">
        <td>${x._row}</td>
        <td>${x._errors.length ? `<b class="bad">${esc(x._errors.join(' · '))}</b>` : x._warns.length ? `<span class="warn">${esc(x._warns.join(' · '))}</span>` : `<span class="okc">✓</span>`}</td>
        <td class="mono">${esc(x.ecn || t('auto'))}</td><td>${esc(x.name || '')}</td><td>${esc(x.branch?.code || x.branch_code || '')}</td>
        <td>${esc(x.department || '')}</td><td>${esc([x.floor, x.room].filter((v) => v !== undefined && String(v).trim()).join(' · '))}</td><td class="mono">${esc(x.serial_number || '')}</td>
        <td>${x.status_v ? esc(statusLabel(x.status_v)) : esc(x.status || '')}</td><td>${esc(x.installation_date_v || '')}</td></tr>`).join('');
    };
    draw(false);
    $('#onlyBad') && ($('#onlyBad').onchange = (e) => draw(e.target.checked));

    $('#doImport').onclick = async () => {
      const btn = $('#doImport'); btn.disabled = true;
      const prog = $('#impProgress');
      try {
        // 1) create missing departments
        for (const d of newDepts.values()) {
          const { error } = await sb.from('departments').insert({ branch_id: d.branch_id, name_en: d.name, name_ar: d.name });
          if (error && !/duplicate/.test(error.message)) throw error;
        }
        if (newDepts.size) {
          await loadRefs();
          ok.forEach((o) => {
            if (o.department && !o.department_id && o.branch) {
              const d = state.departments.find((d) => d.branch_id === o.branch.id && (norm(d.name_en) === norm(o.department) || norm(d.name_ar) === norm(o.department)));
              if (d) o.department_id = d.id;
            }
          });
        }
        // 1b) create missing floors, then rooms
        for (const f of newFloors.values()) {
          const sort = Math.max(-1, ...floorsOf(f.branch_id).map((x) => x.sort_order)) + 1;
          const { error } = await sb.from('floors').insert({ branch_id: f.branch_id, code: f.code, name_ar: f.name, name_en: f.name, sort_order: sort });
          if (error && !/duplicate/.test(error.message)) throw error;
        }
        if (newFloors.size) await loadRefs();
        const floorIdOf = (key) => { const [b, code] = key.split('|'); return state.floors.find((f) => f.branch_id === b && f.code === code)?.id; };
        for (const r of newRooms.values()) {
          const fid = floorIdOf(r.floorKey); if (!fid) continue;
          const { error } = await sb.from('rooms').insert({ branch_id: r.branch_id, floor_id: fid, name: r.name, room_type_id: r.room_type_id });
          if (error && !/duplicate/.test(error.message)) throw error;
        }
        if (newRooms.size) await loadRefs();
        ok.forEach((o) => {
          if (o._floorKey && !o.floor_id) o.floor_id = floorIdOf(o._floorKey);
          if (o._roomKey && !o.room_id) { const [b, code, rn] = o._roomKey.split('|'); const fid = floorIdOf(b + '|' + code); o.room_id = state.rooms.find((r) => r.floor_id === fid && norm(r.name) === rn)?.id; }
        });
        // 2) insert in chunks (each chunk is all-or-nothing)
        let done = 0;
        for (let i = 0; i < ok.length; i += 200) {
          const chunk = ok.slice(i, i + 200).map((o) => ({
            ecn: o.ecn || '', legacy_code: o.legacy_code ? String(o.legacy_code) : '', name: String(o.name), category_id: o.category_id || '',
            manufacturer: o.manufacturer ? String(o.manufacturer) : '', model: o.model ? String(o.model) : '', serial_number: o.serial_number ? String(o.serial_number) : '',
            branch_id: o.branch.id, department_id: o.department_id || '', location: o.location ? String(o.location) : '',
            floor_id: o.floor_id || '', room_id: o.room_id || '',
            installation_date: o.installation_date_v || '', purchase_date: o.purchase_date_v || '', warranty_expiry: o.warranty_expiry_v || '',
            supplier: o.supplier ? String(o.supplier) : '', status: o.status_v, section: sec,
            hostname: o.hostname ? String(o.hostname) : '', ip_address: o.ip_address ? String(o.ip_address) : '', mac_address: o.mac_address ? String(o.mac_address).toUpperCase() : '',
            os_version: o.os_version ? String(o.os_version) : '', user_name: o.user_name ? String(o.user_name) : '',
            notes: [o.notes, o._extra && Object.keys(o._extra).length ? Object.entries(o._extra).map(([k, v]) => `${k}: ${v instanceof Date ? v.toISOString().slice(0, 10) : v}`).join(' | ') : ''].filter(Boolean).join('\n'),
          }));
          const { data, error } = await sb.rpc('import_equipment', { p_rows: chunk });
          if (error) throw new Error(t('imp_chunk_failed', { from: i + 1, to: i + chunk.length }) + ': ' + error.message);
          done += data;
          prog.innerHTML = `<div class="progress"><i style="width:${(done / ok.length) * 100}%"></i></div><p>${num(done)} / ${num(ok.length)}</p>`;
        }
        toast(t('imp_done', { n: num(done) }));
        track('import_excel', { rows: done, new_departments: newDepts.size, new_floors: newFloors.size, new_rooms: newRooms.size });
        prog.innerHTML += `<div class="notice ok">${esc(t('imp_done', { n: num(done) }))} <a href="#/equipment">${esc(t('open_inventory'))}</a></div>`;
      } catch (e) { fail(e); btn.disabled = false; }
    };
  }
}
