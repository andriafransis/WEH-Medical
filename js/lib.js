import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, HOSPITAL } from './config.js';
import { DICT } from './i18n.js';

export const configured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.includes('YOUR-ANON');
export const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;
export { HOSPITAL };

// ---------------- app state ----------------
export const state = {
  lang: localStorage.getItem('neh.lang') || 'ar',
  session: null,
  profile: null,
  branches: [],
  departments: [],
  categories: [],
  floors: [],
  rooms: [],
  roomTypes: [],
  ecn: { prefix: 'WEH', separator: '-', digits: 4 },
  online: navigator.onLine,
};

// ---------------- i18n ----------------
export function t(key, vars) {
  let s = (DICT[state.lang] && DICT[state.lang][key]) ?? DICT.en[key] ?? key;
  if (vars) for (const k in vars) s = s.replaceAll(`{${k}}`, vars[k]);
  return s;
}
export function setLang(l) {
  state.lang = l;
  localStorage.setItem('neh.lang', l);
  applyDir();
}
export function applyDir() {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
}
export const nm = (o, base = 'name') => !o ? '—' : (state.lang === 'ar' ? (o[base + '_ar'] || o[base + '_en']) : (o[base + '_en'] || o[base + '_ar'])) || '—';

export const STATUSES = ['operational', 'under_maintenance', 'out_of_service', 'under_installation', 'decommissioned'];
export const ROLES = ['super_admin', 'manager', 'technician', 'viewer'];
export const statusLabel = (s) => t('st_' + s);
export const statusChip = (s) => `<span class="chip st-${s}"><i></i>${esc(statusLabel(s))}</span>`;

// ---------------- helpers ----------------
export function esc(v) {
  if (v === null || v === undefined) return '';
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function fmtDate(d) {
  if (!d) return '—';
  const x = new Date(d);
  if (isNaN(x)) return esc(d);
  return x.toLocaleDateString(state.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric' });
}
export function fmtDateTime(d) {
  if (!d) return '—';
  const x = new Date(d);
  return x.toLocaleString(state.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export const isoDate = (d) => d ? new Date(d).toISOString().slice(0, 10) : '';
// Latin digits everywhere: they match ECN codes, dates and printed labels, and Arabic zero (٠) reads like a dot
export const num = (n) => Number(n || 0).toLocaleString('en-US');

// ---- activity log: who did what, when, from which device (kept on the server, cannot be edited) ----
export function track(action, details = {}, page) {
  if (!sb) return Promise.resolve();
  return sb.rpc('log_activity', { p_action: action, p_details: details || {}, p_page: page || location.hash || '#/' }).then(() => {}, () => {});
}

export function toast(msg, type = 'ok') {
  document.querySelectorAll('.toast').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, type === 'err' ? 6000 : 3000);
}
export function errMsg(e) {
  const m = (e && (e.message || e.error_description || e.details)) || String(e);
  if (/equipment_serial_unique/.test(m)) return t('err_dup_serial');
  if (/ecn.*unique|equipment_ecn_key/i.test(m)) return t('err_dup_ecn');
  if (/already registered/i.test(m)) return t('err_dup_user');
  if (/can only give permissions/i.test(m)) return t('err_give_own');
  if (/give user or settings permissions/i.test(m)) return t('err_admin_only_perms');
  if (/change your own permissions/i.test(m)) return t('err_own_perms');
  if (/You are not allowed to|Account not active/i.test(m)) return t('err_not_allowed');
  if (/row-level security|permission denied/i.test(m)) return t('err_permission');
  if (/Failed to fetch|NetworkError/i.test(m)) return t('err_network');
  return m;
}
export function fail(e) { console.error(e); toast(errMsg(e), 'err'); }

// modal: returns {el, close}
export function modal(title, bodyHtml, { wide = false } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="${esc(t('close'))}">${ICON.x}</button></div>
    <div class="modal-body">${bodyHtml}</div></div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
  setTimeout(() => { const f = wrap.querySelector('input,select,textarea'); f && f.focus(); }, 30);
  return { el: wrap, close };
}
export function confirmBox(message) {
  return new Promise((res) => {
    const m = modal(t('confirm'), `<p>${esc(message)}</p><div class="actions"><button class="btn" data-no>${t('cancel')}</button><button class="btn primary" data-yes>${t('yes')}</button></div>`);
    m.el.querySelector('[data-yes]').onclick = () => { m.close(); res(true); };
    m.el.querySelector('[data-no]').onclick = () => { m.close(); res(false); };
  });
}

// fetch every row (Supabase returns max 1000 per request)
export async function fetchAll(build, pageSize = 1000) {
  let from = 0, out = [];
  for (;;) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) throw error;
    out = out.concat(data || []);
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return out;
}

// ---------------- permissions (UI only; the database enforces) ----------------
export const role = () => state.profile?.role;
export const isAdmin = () => role() === 'super_admin';
export const isManager = () => ['super_admin', 'manager'].includes(role());
// fine-grained permissions: the same rules as public.perms_of() in the database
export const PERM_GROUPS = [
  ['pg_equipment', ['eq_add', 'eq_edit', 'eq_status', 'eq_transfer', 'eq_archive', 'eq_import', 'labels']],
  ['pg_faults', ['fault_report', 'fault_work', 'fault_approve']],
  ['pg_pm', ['pm_record', 'pm_plan']],
  ['pg_reports', ['reports', 'export', 'audit']],
  ['pg_admin', ['places', 'users', 'settings']],
];
export const ALL_PERMS = PERM_GROUPS.flatMap((g) => g[1]);
export function rolePerms(r, { can_add = false, can_change_status = false, can_manage_users = false, can_report_faults = true } = {}) {
  if (r === 'super_admin') return ALL_PERMS.slice();
  const rep = can_report_faults !== false ? ['fault_report'] : [];
  if (r === 'manager') return ['eq_add', 'eq_edit', 'eq_status', 'eq_transfer', 'eq_archive', 'eq_import', 'labels', 'fault_work', 'fault_approve',
    'pm_record', 'pm_plan', 'reports', 'export', 'audit', 'places', ...(can_manage_users ? ['users'] : []), ...rep];
  if (r === 'technician') return ['eq_edit', 'fault_work', 'pm_record', 'pm_plan', 'reports', 'export',
    ...(can_add ? ['eq_add', 'labels'] : []), ...(can_change_status ? ['eq_status'] : []), ...rep];
  return ['reports', ...rep];
}
export const permsOf = (p) => !p ? [] : p.role === 'super_admin' ? ALL_PERMS.slice() : (p.perms || rolePerms(p.role, p));
export const can = (k) => permsOf(state.profile).includes(k);
export const inScope = (branchId) => { const p = state.profile; return !!p && (isManager() || !p.branch_ids || p.branch_ids.includes(branchId)); };
export function canEditBranch(branchId) {
  return inScope(branchId) && ['eq_add', 'eq_edit', 'eq_status', 'eq_transfer', 'eq_archive'].some(can);
}
export const canEditData = (b) => inScope(b) && can('eq_edit');
export const canApprove = (sec) => can('fault_approve') && hasSection(sec || 'medical');
export const canManageUsers = () => can('users');
export const USER_DOMAIN = 'weh.local';
export const toLogin = (v) => { v = String(v || '').trim().toLowerCase(); return v.includes('@') ? v : `${v}@${USER_DOMAIN}`; };
export const showLogin = (email) => String(email || '').replace('@' + USER_DOMAIN, '');
export const canReport = () => can('fault_report');
export const getsFaultAlerts = () => state.profile?.notify_faults ?? ['super_admin', 'manager', 'technician'].includes(state.profile?.role);
// ---------------- sections (medical equipment / IT / general maintenance) ----------------
export const SECTIONS = ['medical', 'it'];                    // sections that keep an inventory
export const FAULT_SECTIONS = ['medical', 'it', 'general'];   // general maintenance = faults only
export const mySections = () => (!state.profile || isAdmin() || !state.profile.sections?.length) ? SECTIONS.slice() : SECTIONS.filter((x) => state.profile.sections.includes(x));
export const hasSection = (x) => x === 'general' || mySections().includes(x);
export const myFaultSections = () => FAULT_SECTIONS.filter(hasSection);
export const sectionLabel = (x) => t('sec_' + x);
export function curSection() {
  const all = mySections(); const v = localStorage.getItem('weh.section');
  return all.includes(v) ? v : all[0];
}
export function setSection(x) { localStorage.setItem('weh.section', x); }
export const catsOf = (sec) => state.categories.filter((c) => (c.section || 'medical') === sec);
// a small switch between the sections the user works in (hidden when there is only one)
export function sectionSwitch(id = 'secSwitch') {
  const all = mySections(); if (all.length < 2) return '';
  const cur = curSection();
  return `<div class="sec-switch" id="${id}" role="radiogroup" aria-label="${esc(t('section'))}">${all.map((x) =>
    `<button type="button" role="radio" class="sec-b sec-${x} ${x === cur ? 'on' : ''}" aria-checked="${x === cur}" data-sec="${x}">${x === 'it' ? ICON.pc : ICON.box}<span>${esc(sectionLabel(x))}</span></button>`).join('')}</div>`;
}
export function bindSectionSwitch(onChange, id = 'secSwitch') {
  document.getElementById(id)?.querySelectorAll('[data-sec]').forEach((b) => b.onclick = () => { setSection(b.dataset.sec); track('switch_section', { section: b.dataset.sec }); onChange(b.dataset.sec); });
}
export const canAdd = () => can('eq_add');
export const canChangeStatus = (b) => inScope(b) && can('eq_status');

// ---------------- reference data ----------------
export async function loadRefs() {
  const cacheKey = 'neh.refs';
  try {
    const [b, d, c, e, f, r, rt, st] = await Promise.all([
      sb.from('branches').select('*').order('code'),
      sb.from('departments').select('*').order('name_en'),
      sb.from('categories').select('*').order('name_en'),
      sb.from('ecn_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('floors').select('*').order('sort_order'),
      sb.from('rooms').select('*').order('name'),
      sb.from('room_types').select('*').order('name_en'),
      sb.from('app_settings').select('*'),
    ]);
    for (const x of [b, d, c, e, f, r, rt]) if (x.error) throw x.error;
    state.settings = Object.fromEntries((st.data || []).map((x) => [x.key, x.value]));
    state.labelCfg = state.settings.label || null;
    state.branches = b.data; state.departments = d.data; state.categories = c.data;
    state.floors = f.data; state.rooms = r.data; state.roomTypes = rt.data;
    if (e.data) state.ecn = e.data;
    localStorage.setItem(cacheKey, JSON.stringify({ b: b.data, d: d.data, c: c.data, e: e.data, f: f.data, r: r.data, rt: rt.data, s: state.settings }));
  } catch (err) {
    const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
    if (!cached) throw err;
    state.branches = cached.b; state.departments = cached.d; state.categories = cached.c;
    state.floors = cached.f || []; state.rooms = cached.r || []; state.roomTypes = cached.rt || [];
    state.settings = cached.s || {}; state.labelCfg = state.settings.label || null;
    if (cached.e) state.ecn = cached.e;
  }
}
export const branchById = (id) => state.branches.find((b) => b.id === id);
export const deptById = (id) => state.departments.find((d) => d.id === id);
export const catById = (id) => state.categories.find((c) => c.id === id);
export const floorById = (id) => state.floors.find((f) => f.id === id);
export const roomById = (id) => state.rooms.find((r) => r.id === id);
export const roomTypeById = (id) => state.roomTypes.find((r) => r.id === id);
export const floorsOf = (branchId) => state.floors.filter((f) => f.branch_id === branchId).sort((a, b) => a.sort_order - b.sort_order || a.code.localeCompare(b.code));
export const roomsOf = (floorId) => state.rooms.filter((r) => r.floor_id === floorId).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
export const roomLabel = (r) => { if (!r) return '—'; const ty = roomTypeById(r.room_type_id); return ty ? `${r.name} (${nm(ty)})` : r.name; };
// "Floor 1 · Clinic 4" from a v_equipment row
export const placeText = (x) => [x.floor_code ? (state.lang === 'ar' ? (x.floor_name_ar || x.floor_code) : (x.floor_name_en || x.floor_code)) : '', x.room_name || ''].filter(Boolean).join(' · ') || '—';
export const visibleBranches = () => state.branches.filter((b) => isManager() || !state.profile?.branch_ids || state.profile.branch_ids.includes(b.id));

export function options(list, selected, { empty, label = nm, value = (x) => x.id } = {}) {
  let html = empty !== undefined ? `<option value="">${esc(empty)}</option>` : '';
  for (const x of list) html += `<option value="${esc(value(x))}" ${String(value(x)) === String(selected ?? '') ? 'selected' : ''}>${esc(label(x))}</option>`;
  return html;
}
export const statusOptions = (sel, empty) => options(STATUSES.map((s) => ({ id: s })), sel, { empty, label: (x) => statusLabel(x.id) });

export function equipUrl(ecn) {
  return `${location.origin}${location.pathname}#/e/${encodeURIComponent(ecn)}`;
}

// lazy CDN libs
let _xlsx, _qr;
export async function XLSX() { return _xlsx || (_xlsx = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs')); }
export async function QR() { return _qr || (_qr = (await import('https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm')).default); }
export async function qrDataUrl(text, size = 220) {
  const q = await QR();
  return q.toDataURL(text, { width: size, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0B2545', light: '#ffffff' } });
}

// compress an image File to JPEG blob (max side 1280)
export function compressImage(file, max = 1280, type = 'image/jpeg') {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => b ? res(b) : rej(new Error('image')), type, 0.82);
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

// ---------------- icons (inline stroke SVG) ----------------
const sv = (p) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
// ---------------- look of the app (set by the admin, shown to everyone) ----------------
export const BRAND_DEFAULT = { name: 'WEH-MEMS', org_ar: '', org_en: '', tagline_ar: '', tagline_en: '', logo: '', primary: '#B45309', accent: '#1E2227',
  theme: 'light', bg: 'plain', bg_image: '', font: 'normal' };
export const brand = () => ({ ...BRAND_DEFAULT, ...(state.branding || {}) });
export const brandName = () => brand().name || 'WEH-MEMS';
export const brandOrg = () => { const b = brand(); return (state.lang === 'ar' ? (b.org_ar || b.org_en) : (b.org_en || b.org_ar)) || HOSPITAL.name_en; };
export const brandTagline = () => { const b = brand(); return (state.lang === 'ar' ? (b.tagline_ar || b.tagline_en) : (b.tagline_en || b.tagline_ar)) || t('app_full'); };
export const logoInner = () => brand().logo ? `<img src="${esc(brand().logo)}" alt="">` : ICON.pulse;
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (h, w, k) => { const a = hexRgb(h), b = hexRgb(w); if (!a) return null; return '#' + a.map((v, i) => Math.round(v * (1 - k) + b[i] * k).toString(16).padStart(2, '0')).join(''); };
let darkMq = null;
export function applyBranding(b, { save = true } = {}) {
  state.branding = b && typeof b === 'object' ? b : {};
  if (save) { try { localStorage.setItem('weh.branding', JSON.stringify(state.branding)); } catch {} }
  const x = brand(), root = document.documentElement.style;
  const p = hexRgb(x.primary) ? x.primary : BRAND_DEFAULT.primary, a = hexRgb(x.accent) ? x.accent : BRAND_DEFAULT.accent;
  root.setProperty('--teal', p); root.setProperty('--teal-d', mix(p, '#000000', 0.22)); root.setProperty('--teal-l', mix(p, '#ffffff', 0.88));
  root.setProperty('--navy', a); root.setProperty('--navy-2', mix(a, '#ffffff', 0.1));
  // text on the main colour: dark on a light colour, white on a dark one
  const lum = (h) => hexRgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((t, v, i) => t + v * [0.2126, 0.7152, 0.0722][i], 0);
  root.setProperty('--on-primary', lum(p) > 0.4 ? '#1E2227' : '#ffffff');
  const setTheme = () => document.documentElement.dataset.theme = x.theme === 'dark' || (x.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  setTheme();
  if (!darkMq) { darkMq = matchMedia('(prefers-color-scheme: dark)'); darkMq.addEventListener?.('change', () => brand().theme === 'auto' && setTheme()); }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', a);
  const body = document.body;
  if (body) {
    body.classList.remove('bg-soft', 'bg-pattern', 'bg-image');
    if (x.bg === 'soft' || x.bg === 'pattern') body.classList.add('bg-' + x.bg);
    if (x.bg === 'image' && x.bg_image) { body.classList.add('bg-image'); root.setProperty('--bg-image', `url("${x.bg_image.replace(/"/g, '')}")`); }
    body.style.zoom = x.font === 'large' ? '1.08' : x.font === 'xlarge' ? '1.16' : '';
  }
  if (x.logo) { let l = document.querySelector('link[rel=icon]'); if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); } l.href = x.logo; }
  document.querySelectorAll('.logo').forEach((el) => { el.innerHTML = logoInner(); el.classList.toggle('has-img', !!x.logo); });
  document.querySelectorAll('[data-brand=name]').forEach((el) => el.textContent = brandName());
  document.querySelectorAll('[data-brand=org]').forEach((el) => el.textContent = brandOrg());
  document.querySelectorAll('[data-brand=tagline]').forEach((el) => el.textContent = brandTagline());
}
export function loadBranding() {
  try { applyBranding(JSON.parse(localStorage.getItem('weh.branding') || '{}'), { save: false }); } catch { applyBranding({}, { save: false }); }
  if (!sb) return Promise.resolve();
  return sb.rpc('public_branding').then(({ data, error }) => { if (!error && data && JSON.stringify(data) !== JSON.stringify(state.branding)) applyBranding(data); }, () => {});
}

export const ICON = {
  dash: sv('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  list: sv('<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>'),
  plus: sv('<path d="M12 5v14M5 12h14"/>'),
  report: sv('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 17v-3M12 17v-6M16 17v-4"/>'),
  upload: sv('<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  download: sv('<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>'),
  users: sv('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.5 3.5 5.2"/>'),
  building: sv('<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20"/><path d="M8 7h4M8 11h4M8 15h4"/>'),
  tag: sv('<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
  hash: sv('<path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18"/>'),
  shield: sv('<path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  logout: sv('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h11"/>'),
  clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  key: sv('<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 8.7-8.7M17 6l2.5 2.5M14.5 8.5 16.5 10.5"/>'),
  search: sv('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  x: sv('<path d="M6 6l12 12M18 6 6 18"/>'),
  edit: sv('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>'),
  qr: sv('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
  move: sv('<path d="M5 9l-3 3 3 3M19 9l3 3-3 3M2 12h20"/>'),
  pulse: sv('<path d="M3 12h4l3-8 4 16 3-8h4"/>'),
  archive: sv('<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>'),
  print: sv('<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/>'),
  globe: sv('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>'),
  menu: sv('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  back: sv('<path d="M15 6l-6 6 6 6"/>'),
  alert: sv('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17v.01"/>'),
  camera: sv('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'),
  gear: sv('<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'),
  refresh: sv('<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>'),
  palette: sv('<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.4-2l-.3-.8c-.4-1.1.4-2.2 1.6-2.2H17a4 4 0 0 0 4-4c0-5-4-9-9-9z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>'),
  check: sv('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  calendar: sv('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  file: sv('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'),
  bell: sv('<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  pc: sv('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>'),
  box: sv('<path d="M12 3v18M3 12h18"/><rect x="3" y="3" width="18" height="18" rx="4"/>'),
  wrench: sv('<path d="M14.5 5.5a4 4 0 0 0 4.9 4.9L21 12l-9 9-3-3 9-9-1.6-1.6a4 4 0 0 1-4.9-4.9l2.5 2.5 2-2z"/>'),
  cloudoff: sv('<path d="m3 3 18 18M9 6.5A6 6 0 0 1 18 10a4 4 0 0 1 2.6 7M17 18H7a5 5 0 0 1-1.6-9.7"/>'),
};
