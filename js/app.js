import { RELEASES, CURRENT } from './changelog.js';
import { sb, configured, state, t, setLang, applyDir, esc, $, $$, toast, fail, loadRefs, ICON, isManager, isAdmin, canAdd, canManageUsers, can, ALL_PERMS, getsFaultAlerts, track, toLogin, showLogin, modal, HOSPITAL, myFaultSections, brand, brandName, brandOrg, brandTagline, logoInner, loadBranding, num } from './lib.js';
import * as dashboard from './pages/dashboard.js';
import * as equipment from './pages/equipment.js';
import * as details from './pages/details.js';
import * as form from './pages/form.js';
import * as reports from './pages/reports.js';
import * as importer from './pages/importer.js';
import * as admin from './pages/admin.js';
import * as audit from './pages/audit.js';
import * as labels from './pages/labels.js';
import * as scan from './pages/scan.js';
import * as faults from './pages/faults.js';
import * as pm from './pages/pm.js';
import { installButton, offerInstall, keepForBio, bioLoginInfo, bioLogin, forgetBioLogin, bioAvailable, bioEnabledFor, bioUnlocked, markUnlocked, renderLock, enableBio, disableBio, offerBio, isStandalone, pushStatus, enablePush, disablePush, syncPush, offerPush, setIconBadge } from './pwa.js';

applyDir();
loadBranding();

const HAD_PROFILE = !!localStorage.getItem('neh.profile');   // read before this visit saves it
const app = document.getElementById('app');

// ---------------- routes ----------------
const routes = [
  { re: /^\/$/, page: dashboard, nav: 'dash' },
  { re: /^\/equipment$/, page: equipment, nav: 'equipment' },
  { re: /^\/equipment\/new$/, page: form, nav: 'new', args: () => ({}) },
  { re: /^\/e\/([^/]+)\/edit$/, page: form, nav: 'equipment', args: (m) => ({ ecn: decodeURIComponent(m[1]) }) },
  { re: /^\/e\/([^/]+)$/, page: details, nav: 'equipment', args: (m) => ({ ecn: decodeURIComponent(m[1]) }) },
  { re: /^\/reports$/, page: reports, nav: 'reports', guard: () => can('reports') },
  { re: /^\/import$/, page: importer, nav: 'import', guard: () => can('eq_import') },
  { re: /^\/labels$/, page: labels, nav: 'equipment', guard: () => can('labels') },
  { re: /^\/scan$/, page: scan, nav: 'scan' },
  { re: /^\/faults$/, page: { render: faults.renderList }, nav: 'faults' },
  { re: /^\/pm$/, page: pm, nav: 'pm' },
  { re: /^\/faults\/new$/, page: { render: faults.renderNew }, nav: 'faults' },
  { re: /^\/f\/(\d+)$/, page: { render: faults.renderOne }, nav: 'faults', args: (m) => ({ no: +m[1] }) },
  { re: /^\/admin\/branches$/, page: admin, nav: 'branches', args: () => ({ tab: 'branches' }), guard: () => can('settings') },
  { re: /^\/admin\/label$/, page: admin, nav: 'label', args: () => ({ tab: 'label' }), guard: isManager },
  { re: /^\/admin\/places$/, page: admin, nav: 'places', args: () => ({ tab: 'places' }), guard: () => can('places') },
  { re: /^\/admin\/lists$/, page: admin, nav: 'lists', args: () => ({ tab: 'lists' }), guard: () => can('places') || can('settings') },
  { re: /^\/admin\/users$/, page: admin, nav: 'users', args: () => ({ tab: 'users' }), guard: canManageUsers },
  { re: /^\/admin\/ecn$/, page: admin, nav: 'ecn', args: () => ({ tab: 'ecn' }), guard: () => can('settings') },
  { re: /^\/admin\/brand$/, page: admin, nav: 'brand', args: () => ({ tab: 'brand' }), guard: isAdmin },
  { re: /^\/audit$/, page: audit, nav: 'audit', guard: () => can('audit') },
];

function navItems() {
  const items = [
    { id: 'dash', href: '#/', icon: ICON.dash, label: t('nav_dashboard'), mobile: true },
    { id: 'equipment', href: '#/equipment', icon: ICON.list, label: t('nav_equipment'), mobile: true },
    { id: 'scan', href: '#/scan', icon: ICON.qr, label: t('nav_scan'), mobile: true },
    { id: 'faults', href: '#/faults', icon: ICON.alert, label: t('nav_faults'), mobile: true, badge: true },
    { id: 'pm', href: '#/pm', icon: ICON.calendar, label: t('nav_pm'), mobile: true },
  ];
  // items after the admin separator go into the "Admin" menu of the top bar
  if (canAdd()) items.push({ id: 'new', href: '#/equipment/new', icon: ICON.plus, label: t('nav_add') });
  if (can('reports')) items.push({ id: 'reports', href: '#/reports', icon: ICON.report, label: t('nav_reports') });
  if (can('eq_import')) items.push({ id: 'import', href: '#/import', icon: ICON.upload, label: t('nav_import') });
  const adm = [];
  if (can('places')) adm.push({ id: 'places', href: '#/admin/places', icon: ICON.building, label: t('nav_places') });
  if (isManager()) adm.push({ id: 'label', href: '#/admin/label', icon: ICON.qr, label: t('nav_label') });
  if (can('settings')) adm.push({ id: 'branches', href: '#/admin/branches', icon: ICON.building, label: t('nav_branches') });
  if (can('places') || can('settings')) adm.push({ id: 'lists', href: '#/admin/lists', icon: ICON.tag, label: t('nav_lists') });
  if (can('users')) adm.push({ id: 'users', href: '#/admin/users', icon: ICON.users, label: t('nav_users') });
  if (can('settings')) adm.push({ id: 'ecn', href: '#/admin/ecn', icon: ICON.hash, label: t('nav_ecn') });
  if (isAdmin()) adm.push({ id: 'brand', href: '#/admin/brand', icon: ICON.palette, label: t('nav_brand') });
  if (can('audit')) adm.push({ id: 'audit', href: '#/audit', icon: ICON.shield, label: t('nav_audit') });
  if (adm.length) items.push({ sep: t('nav_admin') }, ...adm);
  return items;
}

function shell(active) {
  const items = navItems();
  const sepAt = items.findIndex((i) => i.sep);
  const mainItems = (sepAt < 0 ? items : items.slice(0, sepAt)).filter((i) => !i.sep);
  const adminItems = sepAt < 0 ? [] : items.slice(sepAt + 1).filter((i) => !i.sep);
  const p = state.profile;
  app.innerHTML = `
  <div class="layout">
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="logo ${brand().logo ? 'has-img' : ''}" aria-hidden="true">${logoInner()}</div>
        <div><b data-brand="name">${esc(brandName())}</b><small data-brand="org">${esc(brandOrg())}</small></div>
      </div>
      <nav aria-label="${esc(t('nav_main'))}">
        ${items.map((i) => i.sep ? `<div class="nav-sep">${esc(i.sep)}</div>` :
          `<a href="${i.href}" class="nav-link ${i.id === active ? 'active' : ''}">${i.icon}<span>${esc(i.label)}</span>${i.badge ? '<b class="badge" data-badge hidden></b>' : ''}</a>`).join('')}
      </nav>
      <div class="side-foot">
        <div class="me"><span class="me-av">${esc((p.full_name || showLogin(p.email) || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join(''))}</span>
          <span><b>${esc(p.full_name || showLogin(p.email))}</b><small>${esc(p.job_title || t('role_' + p.role))}</small></span></div>
        <button class="btn ghost sm" id="wnBtn">${ICON.bell}<span>${esc(t('whats_new'))}</span><small class="wn-ver">${esc(CURRENT.id)}</small></button>
        <button class="btn ghost sm" id="pwBtn">${ICON.shield}<span>${esc(t('change_password'))}</span></button>
        <button class="btn ghost sm" id="bioToggle" hidden></button>
        <button class="btn ghost sm" id="pushToggle" hidden></button>
        <div class="row gap-s">
          <button class="btn ghost sm" id="langBtn">${ICON.globe}<span>${state.lang === 'ar' ? 'English' : 'العربية'}</span></button>
          <button class="btn ghost sm" id="logoutBtn">${ICON.logout}<span>${esc(t('logout'))}</span></button>
        </div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <button class="icon-btn only-mobile" id="menuBtn" aria-label="${esc(t('menu'))}">${ICON.menu}</button>
        <a class="bar-brand" href="#/"><span class="logo ${brand().logo ? 'has-img' : ''}" aria-hidden="true">${logoInner()}</span><b data-brand="name">${esc(brandName())}</b></a>
        <div class="top-title" id="topTitle"></div>
        <div class="net ${state.online ? '' : 'off'}" id="netBadge">${ICON.cloudoff}<span>${esc(t('offline'))}</span></div>
        <button class="acct-btn" id="acctBtn" aria-label="${esc(t('my_account'))}"><span class="acct-ini">${esc((p.full_name || showLogin(p.email) || '?').trim().slice(0, 1))}</span><span class="acct-nm">${esc(p.full_name || showLogin(p.email))}</span></button>
        <div class="status-rail" id="statusRail" aria-live="polite"></div>
      </header>
      <main id="view" class="view"></main>
    </div>
    <nav class="bottom-nav" aria-label="${esc(t('nav_main'))}">
      ${items.filter((i) => i.mobile).map((i) => `<a href="${i.href}" class="${i.id === active ? 'active' : ''}">${i.badge ? '<span class="bn-ico">' + i.icon + '<b class="badge" data-badge hidden></b></span>' : i.icon}<span>${esc(i.label)}</span></a>`).join('')}
    </nav>
    <div class="scrim" id="scrim"></div>
  </div>`;
  $('#langBtn').onclick = () => { setLang(state.lang === 'ar' ? 'en' : 'ar'); route(); };
  $('#logoutBtn').onclick = async () => {
    await track('logout');
    await disablePush({ keepChoice: true });   // a signed-out phone gets no fault notifications
    sessionStorage.removeItem('weh.unlocked');
    // fingerprint / Face ID on: sign out on this device only, so the next sign-in can be by fingerprint
    if (bioEnabledFor(p.id)) sb.auth.stopAutoRefresh?.();
    if (bioEnabledFor(p.id) && keepForBio(state.session)) {
      Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => localStorage.removeItem(k));
      location.hash = '#/'; location.reload(); return;
    }
    await sb.auth.signOut(); location.hash = '#/';
  };
  installButton($('.topbar'));
  paintBadge();
  bioAvailable().then((ok) => {
    const b = $('#bioToggle'); if (!ok || !b) return;
    const paint = () => { const on = bioEnabledFor(p.id); b.innerHTML = `${ICON.shield}<span>${esc(on ? t('bio_disable') : t('bio_enable'))}</span>`; };
    b.hidden = false; paint();
    b.onclick = async () => {
      if (bioEnabledFor(p.id)) { disableBio(); toast(t('bio_disabled')); track('biometric_off'); paint(); return; }
      try { await enableBio(p); toast(t('bio_enabled')); track('biometric_on'); paint(); } catch (e) { if (e.name !== 'NotAllowedError') fail(e); }
    };
  });
  { // phone notifications on / off
    const b = $('#pushToggle');
    const paint = () => { const st = pushStatus(); b.hidden = st === 'unsupported';
      b.innerHTML = `${ICON.bell}<span>${esc(st === 'on' ? t('push_disable') : t('push_enable'))}</span>`; };
    paint();
    b.onclick = async () => {
      const st = pushStatus();
      if (st === 'on') { await disablePush(); toast(t('push_off')); track('push_off'); return paint(); }
      if (st === 'denied') return modal(t('push_title'), `<p>${esc(t('push_blocked'))}</p><div class="actions"><button class="btn primary" data-close>${esc(t('ok'))}</button></div>`);
      try { await enablePush({ test: true }); toast(t('push_on')); track('push_on'); } catch (e) { toast(e.message, 'err'); }
      paint();
    };
  }
  $('#wnBtn').onclick = () => { toggle(false); whatsNew(); };
  $('#pwBtn').onclick = () => {
    toggle(false);
    const m = modal(t('change_password'), `<form class="stack" id="pwForm">
      <label class="field"><span>${esc(t('new_password'))}</span><input name="p1" type="password" minlength="6" required autocomplete="new-password" dir="ltr"></label>
      <label class="field"><span>${esc(t('confirm_password'))}</span><input name="p2" type="password" minlength="6" required autocomplete="new-password" dir="ltr"></label>
      <div class="actions"><button type="button" class="btn" data-close>${esc(t('cancel'))}</button><button class="btn primary">${esc(t('save'))}</button></div></form>`);
    m.el.querySelector('#pwForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target;
      if (f.p1.value !== f.p2.value) { toast(t('pw_mismatch'), 'err'); return; }
      const { error } = await sb.auth.updateUser({ password: f.p1.value });
      if (error) return fail(error);
      m.close(); toast(t('pw_changed')); track('password_change');
    };
  };
  const toggle = (on) => { $('#sidebar').classList.toggle('open', on); $('#scrim').classList.toggle('show', on); };
  $('#menuBtn').onclick = () => toggle(true);
  $('#acctBtn').onclick = () => toggle(true);
  document.addEventListener('click', (e) => { const d = document.querySelector('.top-more[open]'); if (d && !d.contains(e.target)) d.open = false; });
  paintRail();
  $('#scrim').onclick = () => toggle(false);
  $$('#sidebar a').forEach((a) => a.addEventListener('click', () => toggle(false)));
  return $('#view');
}

// ---- open-faults badge + live alert for the engineering team ----
let openFaults = null, liveChannel = null;
async function refreshBadge() {
  const { count, error } = await sb.from('faults').select('id', { count: 'exact', head: true }).eq('status', 'open').in('section', myFaultSections());
  if (!error) { openFaults = count || 0; paintBadge(); }
}
function paintBadge() { $$('[data-badge]').forEach((b) => { b.hidden = !openFaults; b.textContent = openFaults > 99 ? '99+' : openFaults || ''; }); if (openFaults != null) setIconBadge(openFaults); }
function startLive() {
  if (liveChannel || !sb.channel) return;
  liveChannel = sb.channel('weh-faults').on('postgres_changes', { event: '*', schema: 'public', table: 'faults' }, (p) => {
    refreshBadge(); railAt = 0; paintRail();
    const f = p.new || {};
    if (p.eventType === 'INSERT' && getsFaultAlerts() && f.reported_by !== state.profile?.id && myFaultSections().includes(f.section || 'medical')) {
      toast(`${t('new_fault')}: ${f.title || ''}`, 'alert');
      try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch {}
    }
  }).subscribe();
}

export function setTitle(s) { const el = $('#topTitle'); if (el) el.textContent = s; document.title = s + ' · ' + brandName(); }

let renderSeq = 0, lastViewed = null;
async function route() {
  const seq = ++renderSeq;
  const path = (location.hash || '#/').slice(1).split('?')[0] || '/';
  if (/[?&]whatsnew=1/.test(location.hash) && state.profile?.is_active) { history.replaceState(null, '', '#/'); setTimeout(() => whatsNew(), 300); }
  if (path !== '/scan') scan.stopScan();
  if (!configured) return renderSetup();
  if (!state.session) return renderLogin();
  if (!state.profile || !state.profile.is_active) return renderPending();
  if (bioEnabledFor(state.profile.id) && !bioUnlocked()) return renderLock(app, state.profile, () => route());

  const r = routes.find((x) => x.re.test(path)) || routes[0];
  if (r.guard && !r.guard()) { location.hash = '#/'; return; }
  const view = shell(r.nav);
  view.innerHTML = `<div class="loading"><span class="spinner"></span></div>`;
  try {
    const m = path.match(r.re);
    await r.page.render(view, r.args ? r.args(m) : {}, { isCurrent: () => seq === renderSeq, setTitle });
    if (lastViewed !== location.hash) { lastViewed = location.hash; track('view', { title: document.title.replace(' · ' + brandName(), '') }); }
    if (sessionStorage.getItem('weh.justLogged')) { sessionStorage.removeItem('weh.justLogged'); offerBio(state.profile, () => offerInstall(() => offerPush(state.profile))); }
  } catch (e) {
    fail(e);
    if (seq === renderSeq) view.innerHTML = `<div class="empty">${ICON.alert}<p>${esc(t('load_failed'))}</p><small>${esc(e.message || '')}</small></div>`;
  }
  window.scrollTo(0, 0);
}

// ---------------- auth screens ----------------
function authFrame(inner) {
  app.innerHTML = `<div class="auth">
    <aside class="auth-side">
      <div class="brand big"><div class="logo ${brand().logo ? 'has-img' : ''}" aria-hidden="true">${logoInner()}</div>
        <div><b data-brand="name">${esc(brandName())}</b><small data-brand="org">${esc(brandOrg())}</small></div></div>
      <div class="auth-pitch">
        <h2>${esc(t('auth_pitch'))}</h2>
        <ul>
          <li>${ICON.qr}<span>${esc(t('auth_f1'))}</span></li>
          <li>${ICON.alert}<span>${esc(t('auth_f2'))}</span></li>
          <li>${ICON.calendar}<span>${esc(t('auth_f3'))}</span></li>
        </ul>
      </div>
      <span class="auth-tag" aria-hidden="true">WEH-TH-0001</span>
    </aside>
    <div class="auth-main">
    <div class="auth-card">
      <div class="brand big auth-mobile-brand"><div class="logo ${brand().logo ? 'has-img' : ''}" aria-hidden="true">${logoInner()}</div>
        <div><b data-brand="name">${esc(brandName())}</b><small data-brand="org">${esc(brandOrg())}</small></div></div>
      <h1 class="auth-h">${esc(t('auth_title'))}</h1>
      <p class="muted" data-brand="tagline">${esc(brandTagline())}</p>
      ${inner}
      <button class="btn ghost sm lang-switch" id="langBtn">${ICON.globe}<span>${state.lang === 'ar' ? 'English' : 'العربية'}</span></button>
    </div></div></div>`;
  $('#langBtn').onclick = () => { setLang(state.lang === 'ar' ? 'en' : 'ar'); route(); };
  const slot = document.createElement('div'); slot.className = 'install-slot';
  $('.auth-card').insertBefore(slot, $('#langBtn')); installButton(slot, 'btn block');
}

function renderSetup() {
  authFrame(`<div class="notice">${esc(t('setup_needed'))}</div>`);
}

function renderLogin(mode = 'login') {
  const bio = mode === 'login' && bioLoginInfo();
  if (bio) {
    authFrame(`
      <p class="welcome">${esc(t('welcome_back', { n: bio.name || '' }))}</p>
      <button class="btn primary block big" id="bioLoginBtn"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 11v3M8.5 8.5A5 5 0 0 1 17 12v1.5M7 12a5 5 0 0 1 .4-2M7 15.5V12M10 20c1-1.5 1.5-3.5 1.5-6M14.5 19c.5-1.3.8-2.6.9-4M4.5 9A8.5 8.5 0 0 1 19.5 8"/></svg><span>${esc(t('unlock_bio'))}</span></button>
      <button class="btn link block" id="pwLogin">${esc(t('use_password'))}</button>`);
    const go = async () => {
      const btn = $('#bioLoginBtn'); if (!btn || btn.disabled) return; btn.disabled = true;
      try {
        const session = await bioLogin();
        track('login', { method: 'biometric' });
        markUnlocked(); state.session = session;
        await boot();
      } catch (e) {
        if (e.expired) { toast(e.message, 'err'); renderLogin('password'); return; }
        if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') toast(e.message || String(e), 'err');
      } finally { const b = $('#bioLoginBtn'); if (b) b.disabled = false; }
    };
    $('#bioLoginBtn').onclick = go;
    $('#pwLogin').onclick = () => renderLogin('password');
    setTimeout(go, 400); // asks for fingerprint / Face ID right away (iPhone may need the tap)
    return;
  }
  if (mode === 'password') mode = 'login';
  const signup = mode === 'signup';
  // the username is remembered on this phone, so next time only the password (or the fingerprint) is needed
  const lastUser = localStorage.getItem('weh.lastUser') || '';
  const eye = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  authFrame(`
    <form id="authForm" class="stack" novalidate>
      ${signup ? `<label class="field"><span>${esc(t('full_name'))}</span><input name="full_name" required autocomplete="name" maxlength="80"></label>` : ''}
      <label class="field"><span>${esc(t('username'))}</span><input name="email" type="text" required autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" dir="ltr"
        value="${signup ? '' : esc(lastUser)}" placeholder="${esc(t('username_ph'))}" ${signup ? 'pattern="[A-Za-z0-9._\\-]{3,30}" maxlength="30"' : ''}>
        ${signup ? `<small class="muted">${esc(t('username_hint'))}</small>` : ''}</label>
      <label class="field"><span>${esc(t('password'))}</span><span class="pw-wrap"><input name="password" type="password" required minlength="6" autocomplete="${signup ? 'new-password' : 'current-password'}" dir="ltr">
        <button type="button" class="pw-eye" id="pwEye" aria-label="${esc(t('show_password'))}" aria-pressed="false">${eye}</button></span></label>
      <button class="btn primary block" type="submit">${esc(signup ? t('create_account') : t('login'))}</button>
      <button class="btn link" type="button" id="switchMode">${esc(signup ? t('have_account') : t('no_account'))}</button>
    </form>`);
  $('#switchMode').onclick = () => renderLogin(signup ? 'login' : 'signup');
  $('#pwEye').onclick = () => { const i = $('#authForm [name=password]'), on = i.type === 'password'; i.type = on ? 'text' : 'password'; $('#pwEye').setAttribute('aria-pressed', String(on)); i.focus(); };
  if (!signup && lastUser) setTimeout(() => $('#authForm [name=password]')?.focus(), 50);
  $('#authForm').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target));
    const btn = ev.target.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const user = String(f.email || '').trim();
      if (!user || !f.password) throw new Error(t('fill_login'));
      if (signup) {
        // no e-mail needed: the username becomes the sign-in name; the account waits for the admin's approval
        if (!/^[A-Za-z0-9._-]{3,30}$/.test(user)) throw new Error(t('username_hint'));
        if (String(f.password).length < 6) throw new Error(t('pw_short'));
        if (!String(f.full_name || '').trim()) throw new Error(t('full_name') + ' *');
        const { data, error } = await sb.auth.signUp({ email: toLogin(user), password: f.password, options: { data: { full_name: f.full_name.trim() } } });
        if (error) throw /already|registered|exists/i.test(error.message) ? new Error(t('username_taken')) : error;
        localStorage.setItem('weh.lastUser', user.toLowerCase());
        if (!data.session) { toast(t('signup_wait'), 'ok'); renderLogin('login'); return; }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email: toLogin(user), password: f.password });
        if (error && /not confirmed/i.test(error.message)) throw new Error(t('not_confirmed'));
        if (error && /invalid login/i.test(error.message)) { sb.rpc('log_login_failed', { p_username: String(f.email || '').slice(0, 80) }).then(() => {}, () => {}); throw new Error(t('bad_login')); }
        if (!error) track('login', { method: 'password' });
        if (!error) { markUnlocked(); sessionStorage.setItem('weh.justLogged', '1'); localStorage.setItem('weh.lastUser', user.toLowerCase().replace(/@weh\.local$/, '')); }
        if (error) throw error;
      }
    } catch (e) { fail(e); } finally { btn.disabled = false; }
  };
}

function renderPending() {
  authFrame(`<div class="notice">${esc(t(state.profile?.expired ? 'account_expired' : 'pending_activation'))}</div>
    <button class="btn block" id="retry">${esc(t('refresh'))}</button>
    <button class="btn ghost block" id="out">${esc(t('logout'))}</button>`);
  $('#retry').onclick = () => boot();
  $('#out').onclick = () => sb.auth.signOut();
}

// ---------------- boot ----------------
async function loadProfile() {
  const uid = state.session?.user?.id;
  if (!uid) { state.profile = null; return; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error && !navigator.onLine) {
    state.profile = JSON.parse(localStorage.getItem('neh.profile') || 'null');
    return;
  }
  if (error) throw error;
  const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
  if (data && data.valid_until && data.valid_until < today) data.is_active = false, data.expired = true;
  state.profile = data;
  localStorage.setItem('neh.profile', JSON.stringify(data));
  paintPermClasses();
}
// body classes for permissions the user lacks (hides e.g. every Excel button without "export")
function paintPermClasses() {
  ALL_PERMS.forEach((k) => document.body.classList.toggle('no-' + k, !!state.profile && !can(k)));
}

async function boot() {
  if (!configured) return route();
  try {
    const { data } = await sb.auth.getSession();
    state.session = data.session;
    await loadProfile();
    if (state.profile?.is_active) { await loadRefs(); refreshBadge(); startLive(); syncPush(); checkRelease(); }
    else setIconBadge(0);
  } catch (e) { fail(e); }
  route();
}

if (configured) {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.profile?.is_active) refreshBadge(); });
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'open' && e.data.url) location.hash = e.data.url; });
  sb.auth.onAuthStateChange(async (ev, session) => {
    if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') {
      const changed = (state.session?.user?.id || null) !== (session?.user?.id || null);
      state.session = session;
      if (changed) { await boot(); }
    } else { state.session = session; }
  });
}

window.addEventListener('hashchange', route);
window.addEventListener('online', () => { state.online = true; $('#netBadge')?.classList.remove('off'); });
window.addEventListener('offline', () => { state.online = false; $('#netBadge')?.classList.add('off'); });
export const reroute = route;
export const refreshRefs = loadRefs;

boot();

// ---------------- updates install themselves ----------------
// The phone checks for a new version when the app opens, whenever it comes back to the screen, and every 30 minutes.
// When one is ready the app reloads by itself — at once if nothing is being typed, otherwise as soon as it is safe.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  const busy = () => !!document.querySelector('.modal-wrap, .modal') ||
    [...document.querySelectorAll('#view input, #view textarea, #view select')].some((el) => el.type !== 'search' && el.type !== 'checkbox' && el.type !== 'radio' && el.value && el.defaultValue !== el.value);
  const applyUpdate = () => {
    if (reloading) return;
    if (busy() && document.visibilityState === 'visible') {   // don't lose a half-filled form: show a button and wait
      if (!document.getElementById('updBar')) {
        const bar = document.createElement('button'); bar.id = 'updBar'; bar.className = 'upd-bar'; bar.type = 'button';
        bar.innerHTML = `${ICON.refresh || ''}<span>${esc(t('update_ready'))}</span>`;
        bar.onclick = () => { reloading = true; location.reload(); };
        document.body.appendChild(bar);
      }
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && !reloading) { reloading = true; location.reload(); } }, { once: true });
      return;
    }
    reloading = true; location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) applyUpdate(); });
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 30 * 60 * 1000);
      window.addEventListener('online', check);
    } catch {}
  });
}

// ---------------- status rail: the workshop's live lamps, on every page ----------------
let railCache = null, railAt = 0;
async function paintRail() {
  const el = document.getElementById('statusRail'); if (!el || !state.profile) return;
  const draw = (c) => {
    const lamp = (cls, n, label, href) => `<a class="lamp ${n ? cls : 'off'}" href="${href}"><i></i><b>${num(n)}</b><span>${esc(label)}</span></a>`;
    el.innerHTML = lamp('red', c.open, t('rail_open_faults'), '#/faults') + lamp('amber', c.pm, t('rail_pm_overdue'), '#/pm?tab=overdue')
      + lamp('red', c.oos, t('rail_out_of_service'), '#/equipment?status=out_of_service') + lamp('amber', c.maint, t('rail_in_maintenance'), '#/equipment?status=under_maintenance');
  };
  if (railCache) draw(railCache);
  if (railCache && Date.now() - railAt < 60000) return;
  try {
    const head = (q) => q.then((r) => r.count || 0, () => 0);
    const [open, pm, oos, maint] = await Promise.all([
      head(sb.from('faults').select('id', { count: 'exact', head: true }).in('status', ['open', 'in_progress', 'waiting_parts']).in('section', myFaultSections())),
      head(sb.from('v_pm').select('id', { count: 'exact', head: true }).eq('state', 'overdue').eq('is_archived', false)),
      head(sb.from('equipment').select('id', { count: 'exact', head: true }).eq('status', 'out_of_service').eq('is_archived', false)),
      head(sb.from('equipment').select('id', { count: 'exact', head: true }).eq('status', 'under_maintenance').eq('is_archived', false)),
    ]);
    railCache = { open, pm, oos, maint }; railAt = Date.now(); draw(railCache);
  } catch { /* the rail is a convenience; the pages show the same numbers */ }
}

// ---------------- releases: "what's new" after an update + one announcement to everybody ----------------
function checkRelease() {
  let seen = localStorage.getItem('weh.release');
  // phones that used the app before this feature existed count as "updated"
  if (!seen && HAD_PROFILE) seen = 'old';
  localStorage.setItem('weh.release', CURRENT.id);
  if (!seen || seen === CURRENT.id) return;
  setTimeout(() => whatsNew(seen), 900);
  // the first device that opens a new version tells everybody (the server does it only once)
  sb.rpc('announce_release', { p_version: CURRENT.id, p_title: CURRENT.title_ar }).then(() => {}, () => {});
}
export function whatsNew(since) {
  const list = RELEASES.filter((r) => !since || since === 'old' || r.id > since).slice(0, 3);
  const L = state.lang === 'ar' ? 'ar' : 'en';
  const m = modal(t('whats_new'), `<div class="wn">
    ${(list.length ? list : [CURRENT]).map((r) => `<section><div class="wn-h"><span class="wn-v">${esc(r.id)}</span><b>${esc(r['title_' + L])}</b></div>
      <ul>${r['items_' + L].map((x) => `<li>${ICON.check}<span>${esc(x)}</span></li>`).join('')}</ul></section>`).join('')}
    <div class="actions"><button class="btn primary" data-close>${esc(t('got_it'))}</button></div></div>`);
  track('whats_new', { version: CURRENT.id });
  return m;
}
