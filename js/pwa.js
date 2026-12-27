// Install gate (PWA) + biometric unlock (fingerprint / Face ID / Windows Hello)
import { t, esc, state, ICON, toast, modal, sb, HOSPITAL, track } from './lib.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

// ---------------- install ----------------
let deferredPrompt = window.__bip || null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; document.dispatchEvent(new Event('weh-installable')); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; localStorage.setItem('weh.installed', '1'); });

const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isMobile = isIOS || isAndroid;
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const iosNotSafari = isIOS && /CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram|Line|WhatsApp|Snapchat/i.test(ua);
const inAppBrowser = /FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|; wv\)/i.test(ua);

// One tap install where the browser allows it (Android Chrome/Edge/Samsung, Windows/Mac Chrome/Edge).
// iPhone/iPad: Apple allows no one-tap install for any web app, so there the button opens a 2-step sheet.
export const nativeInstall = () => !!deferredPrompt;
export const canInstall = () => !isStandalone() && (!!deferredPrompt || isIOS);

export async function installApp() {
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPrompt = null;
    document.querySelectorAll('[data-install]').forEach((b) => b.remove());
    if (outcome === 'accepted') { toast(t('installing')); track('install_app'); }
    return;
  }
  if (!isIOS) return;
  const shareIcon = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/></svg>`;
  const plusIcon = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
  modal(t('install_app'), `<ol class="install-steps">
      <li><span class="si">${shareIcon}</span><span>${esc(t('ios_step1'))}</span></li>
      <li><span class="si">${plusIcon}</span><span>${esc(t('ios_step2'))}</span></li></ol>
    <div class="actions"><button class="btn primary" data-close>${esc(t('ok'))}</button></div>`);
}

// "Install app" button: appears only when installing is possible on this device
export function installButton(container, cls = 'btn sm') {
  if (!container || isStandalone()) return;
  const add = () => {
    if (container.querySelector('[data-install]') || !canInstall()) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.dataset.install = '1';
    b.innerHTML = `${ICON.download}<span>${esc(t('install_app'))}</span>`;
    b.onclick = installApp;
    container.appendChild(b);
  };
  add(); document.addEventListener('weh-installable', add);
}

// After sign-in: offer to install (once a day) when this device can install
export function offerInstall(then) {
  const go = () => then && then();
  if (isStandalone()) return go();
  if (!canInstall()) { // the browser may grant install a few seconds later
    let done = false;
    const on = () => { if (done) return; done = true; offerInstall(then); };
    document.addEventListener('weh-installable', on, { once: true });
    setTimeout(() => { if (!done) { done = true; document.removeEventListener('weh-installable', on); go(); } }, 5000);
    return;
  }
  const key = 'weh.installAsked', today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(key) === today) return go();
  localStorage.setItem(key, today);
  const m = modal(t('install_title'), `<div class="install-offer"><img src="./icons/icon-192.png" alt="" class="install-icon"><p>${esc(t('install_offer'))}</p></div>
    <div class="actions"><button class="btn" data-close>${esc(t('not_now'))}</button><button class="btn primary" id="doInstall">${ICON.download}<span>${esc(t('install_app'))}</span></button></div>`);
  m.el.querySelector('#doInstall').onclick = async () => { m.close(); await installApp(); go(); };
  m.el.querySelector('[data-close]').addEventListener('click', go);
}

// ---------------- biometric unlock (WebAuthn platform authenticator) ----------------
const FP = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 11v3M8.5 8.5A5 5 0 0 1 17 12v1.5M7 12a5 5 0 0 1 .4-2M7 15.5V12M10 20c1-1.5 1.5-3.5 1.5-6M14.5 19c.5-1.3.8-2.6.9-4M4.5 9A8.5 8.5 0 0 1 19.5 8"/></svg>';
const BIO_KEY = 'weh.bio';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const rand = (n = 32) => crypto.getRandomValues(new Uint8Array(n));

export async function bioAvailable() {
  try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); }
  catch { return false; }
}
const bioRecord = () => { try { return JSON.parse(localStorage.getItem(BIO_KEY) || 'null'); } catch { return null; } };
export const bioEnabledFor = (uid) => { const r = bioRecord(); return !!(r && r.uid === uid); };
export const bioUnlocked = () => sessionStorage.getItem('weh.unlocked') === '1';
export const markUnlocked = () => sessionStorage.setItem('weh.unlocked', '1');

export async function enableBio(profile) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(), rp: { name: 'WEH-MEMS' },
    user: { id: new TextEncoder().encode(profile.id), name: (profile.email || '').replace('@weh.local', ''), displayName: profile.full_name || profile.email },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000, attestation: 'none',
  } });
  localStorage.setItem(BIO_KEY, JSON.stringify({ uid: profile.id, id: b64(cred.rawId), name: profile.full_name || (profile.email || '').replace('@weh.local', '') }));
  markUnlocked();
}
export function disableBio() { localStorage.removeItem(BIO_KEY); }

// ---- sign in with fingerprint / Face ID after signing out ----
// On sign-out the session's renewal key is kept on this device, locked behind the fingerprint / Face ID.
export function keepForBio(session) {
  const r = bioRecord();
  if (!r || !session || r.uid !== session.user?.id || !session.refresh_token) return false;
  r.rt = session.refresh_token; localStorage.setItem(BIO_KEY, JSON.stringify(r));
  return true;
}
export const bioLoginInfo = () => { const r = bioRecord(); return r && r.rt ? r : null; };
export function forgetBioLogin() { const r = bioRecord(); if (r) { delete r.rt; localStorage.setItem(BIO_KEY, JSON.stringify(r)); } }
export async function bioLogin() {
  const r = bioLoginInfo(); if (!r) throw new Error('no-bio');
  await verifyBio();
  const { data, error } = await sb.auth.refreshSession({ refresh_token: r.rt });
  if (error || !data?.session) { forgetBioLogin(); throw Object.assign(new Error(t('bio_expired')), { expired: true }); }
  return data.session;
}

export async function verifyBio() {
  const r = bioRecord(); if (!r) return false;
  await navigator.credentials.get({ publicKey: {
    challenge: rand(), allowCredentials: [{ type: 'public-key', id: unb64(r.id), transports: ['internal', 'hybrid'] }],
    userVerification: 'required', timeout: 60000,
  } });
  markUnlocked();
  return true;
}

// Lock screen shown when the app opens and biometric is on
export function renderLock(app, profile, onUnlock) {
  app.innerHTML = `<div class="auth"><div class="auth-card install">
    <img src="./icons/icon-192.png" alt="" class="install-icon">
    <h1>WEH-MEMS</h1>
    <p class="muted">${esc(t('welcome_back', { n: profile.full_name || '' }))}</p>
    <button class="btn primary block big" id="bioBtn"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 11v3M8.5 8.5A5 5 0 0 1 17 12v1.5M7 12a5 5 0 0 1 .4-2M7 15.5V12M10 20c1-1.5 1.5-3.5 1.5-6M14.5 19c.5-1.3.8-2.6.9-4M4.5 9A8.5 8.5 0 0 1 19.5 8"/></svg><span>${esc(t('unlock_bio'))}</span></button>
    <button class="btn link block" id="usePw">${esc(t('use_password'))}</button>
  </div></div>`;
  const go = async () => {
    try { await verifyBio(); track('unlock', { method: 'biometric' }); onUnlock(); }
    catch (e) { if (e && e.name !== 'NotAllowedError') toast(e.message, 'err'); }
  };
  document.getElementById('bioBtn').onclick = go;
  document.getElementById('usePw').onclick = async () => { sessionStorage.removeItem('weh.unlocked'); await sb.auth.signOut(); };
  setTimeout(go, 300); // try automatically (works on Android/desktop; iOS may need the tap)
}

// Offer once after a password sign-in
// Asked after every password sign-in on this phone until it is turned on, or the user says "don't ask again"
export async function offerBio(profile, then) {
  const go = () => { const f = then; then = null; f && f(); };
  if (!profile || bioEnabledFor(profile.id) || localStorage.getItem('weh.bioNever.' + profile.id)) return go();
  if (!await bioAvailable()) return go();
  const m = modal(t('bio_title'), `<div class="install-offer"><span class="push-ico">${FP}</span><p>${esc(t('bio_offer'))}</p></div>
    <div class="actions"><button class="btn ghost sm" id="bioNever">${esc(t('dont_ask_again'))}</button><button class="btn" data-close>${esc(t('not_now'))}</button><button class="btn primary" id="bioYes">${FP}<span>${esc(t('enable'))}</span></button></div>`);
  m.el.querySelector('[data-close]').addEventListener('click', go);
  m.el.querySelector('#bioNever').onclick = () => { localStorage.setItem('weh.bioNever.' + profile.id, '1'); m.close(); go(); };
  m.el.querySelector('#bioYes').onclick = async () => {
    try { await enableBio(profile); m.close(); toast(t('bio_enabled')); track('biometric_on'); go(); }
    catch (e) { if (e.name !== 'NotAllowedError') toast(e.message, 'err'); }
  };
}

// ---------------- phone notifications (Web Push) ----------------
// Android: Chrome / Samsung / Edge. iPhone: iOS 16.4+ and only after "Add to Home Screen".
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export function pushStatus() {
  if (!pushSupported()) return isIOS && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && localStorage.getItem('weh.push') === state.profile?.id ? 'on' : 'off';
}
async function pushFn(body) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/push`, { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${data?.session?.access_token || SUPABASE_ANON_KEY}` } });
  if (!res.ok) { const txt = await res.text().catch(() => ''); throw Object.assign(new Error('push function ' + res.status), { status: res.status, detail: txt.slice(0, 200) }); }
  return res.json();
}
const sameKey = (sub, key) => { const a = sub?.options?.applicationServerKey; if (!a) return true; const x = new Uint8Array(a); return x.length === key.length && x.every((v, i) => v === key[i]); };
export async function enablePush({ ask = true, test = false } = {}) {
  const st = pushStatus();
  if (st === 'ios-install') throw new Error(t('push_ios_install'));
  if (st === 'unsupported') throw new Error(t('push_unsupported'));
  const perm = ask ? await Notification.requestPermission() : Notification.permission;
  if (perm !== 'granted') throw new Error(t('push_denied'));
  let key = null, why = null;
  try { key = (await pushFn({ action: 'key' })).key; } catch (e) { why = e; key = (await sb.rpc('push_public_key')).data; }
  if (!key) {
    // tell the admin exactly what is missing on the server
    const st = why?.status, d = why?.detail || '';
    const reason = !st ? 'push_why_net' : st === 404 ? 'push_why_404' : st === 401 || st === 403 ? 'push_why_jwt' : /push_config|relation|does not exist|schema cache/i.test(d) ? 'push_why_schema' : 'push_why_500';
    throw new Error(t('push_not_setup') + (state.profile?.role === 'super_admin' ? ' — ' + t(reason) + (st ? ` (${st})` : '') : ''));
  }
  const k = unb64(key);
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, k)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: navigator.userAgent });
  if (error) throw error;
  localStorage.setItem('weh.push', state.profile.id);
  if (test) pushFn({ action: 'test', text: t('push_test_msg') }).catch(() => {});
}
// this phone stops getting notifications (sign-out or switched off)
export async function disablePush({ keepChoice = false } = {}) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await sb.rpc('push_unsubscribe', { p_endpoint: sub.endpoint });
  } catch {}
  if (!keepChoice) localStorage.setItem('weh.push', 'off');
}
// after sign-in: a phone that already allowed notifications is tied to the user who signed in
export function syncPush() {
  if (!pushSupported() || Notification.permission !== 'granted' || localStorage.getItem('weh.push') === 'off') return;
  enablePush({ ask: false }).catch(() => {});
}
export function offerPush(profile) {
  if (!profile || !pushSupported() || Notification.permission !== 'default' || localStorage.getItem('weh.push') === 'off') return;
  const key = 'weh.pushAsked', today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(key) === today) return;
  localStorage.setItem(key, today);
  const m = modal(t('push_title'), `<div class="install-offer"><span class="push-ico">${ICON.bell}</span><p>${esc(t('push_offer'))}</p></div>
    <div class="actions"><button class="btn" data-close>${esc(t('not_now'))}</button><button class="btn primary" id="pushYes">${ICON.bell}<span>${esc(t('push_enable'))}</span></button></div>`);
  m.el.querySelector('#pushYes').onclick = async () => {
    try { await enablePush({ test: true }); m.close(); toast(t('push_on')); track('push_on'); }
    catch (e) { m.close(); toast(e.message, 'err'); }
  };
}
// the number on the app icon (Android / iPhone home screen, Windows / Mac taskbar)
export function setIconBadge(n) {
  try { if (n > 0) navigator.setAppBadge?.(n)?.catch?.(() => {}); else navigator.clearAppBadge?.()?.catch?.(() => {}); } catch {}
}
