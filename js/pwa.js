// Install gate (PWA) + biometric unlock (fingerprint / Face ID / Windows Hello)
import { t, esc, state, ICON, toast, modal, sb, HOSPITAL, track } from './lib.js';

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
export async function offerBio(profile) {
  if (!profile || bioEnabledFor(profile.id) || localStorage.getItem('weh.bioAsked.' + profile.id)) return;
  if (!await bioAvailable()) return;
  localStorage.setItem('weh.bioAsked.' + profile.id, '1');
  const m = modal(t('bio_title'), `<p>${esc(t('bio_offer'))}</p>
    <div class="actions"><button class="btn" data-close>${esc(t('not_now'))}</button><button class="btn primary" id="bioYes">${esc(t('enable'))}</button></div>`);
  m.el.querySelector('#bioYes').onclick = async () => {
    try { await enableBio(profile); m.close(); toast(t('bio_enabled')); track('biometric_on'); }
    catch (e) { if (e.name !== 'NotAllowedError') toast(e.message, 'err'); }
  };
}
