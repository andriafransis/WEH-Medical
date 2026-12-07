// Install gate (PWA) + biometric unlock (fingerprint / Face ID / Windows Hello)
import { t, esc, state, ICON, toast, modal, sb, HOSPITAL } from './lib.js';

// ---------------- install ----------------
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredPrompt = e; document.dispatchEvent(new Event('weh-installable')); });
window.addEventListener('appinstalled', () => { deferredPrompt = null; localStorage.setItem('weh.installed', '1'); });

const ua = navigator.userAgent;
export const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isAndroid = /Android/i.test(ua);
export const isMobile = isIOS || isAndroid;
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
const iosNotSafari = isIOS && /CriOS|FxiOS|EdgiOS|FBAN|FBAV|Instagram|Line|WhatsApp|Snapchat/i.test(ua);
const inAppBrowser = /FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|; wv\)/i.test(ua);

// Phones & tablets must use the installed app.
export const mustInstall = () => isMobile && !isStandalone() && new URLSearchParams(location.search).get('browser') !== '1';

export function renderInstallGate(app) {
  const shareIcon = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M5 11v9h14v-9"/></svg>`;
  const plusIcon = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8M8 12h8"/></svg>`;
  const steps = isIOS ? (iosNotSafari || inAppBrowser
      ? `<div class="notice warn">${esc(t('ios_open_safari'))}</div>
         <button class="btn block" id="copyLink">${esc(t('copy_link'))}</button>`
      : `<ol class="install-steps">
          <li><span class="si">${shareIcon}</span><span>${esc(t('ios_step1'))}</span></li>
          <li><span class="si">${plusIcon}</span><span>${esc(t('ios_step2'))}</span></li>
          <li><span class="si">✓</span><span>${esc(t('ios_step3'))}</span></li></ol>
         <div class="ios-arrow" aria-hidden="true">↓</div>`)
    : inAppBrowser
      ? `<div class="notice warn">${esc(t('android_open_chrome'))}</div><button class="btn block" id="copyLink">${esc(t('copy_link'))}</button>`
      : `<button class="btn primary block big" id="installBtn">${ICON.download}<span>${esc(t('install_app'))}</span></button>
         <ol class="install-steps" id="manualSteps" hidden>
          <li><span class="si">⋮</span><span>${esc(t('android_step1'))}</span></li>
          <li><span class="si">${plusIcon}</span><span>${esc(t('android_step2'))}</span></li>
          <li><span class="si">✓</span><span>${esc(t('android_step3'))}</span></li></ol>`;
  app.innerHTML = `<div class="auth"><div class="auth-card install">
    <img src="./icons/icon-192.png" alt="" class="install-icon">
    <h1>WEH-MEMS</h1><p class="muted">${esc(HOSPITAL.name_en)} · ${esc(t('app_full'))}</p>
    <div class="notice">${esc(t('install_required'))}</div>
    ${steps}
    <p class="muted small" id="afterInstall" hidden>${esc(t('after_install'))}</p>
    <button class="btn ghost sm lang-switch" id="langBtn">${ICON.globe}<span>${state.lang === 'ar' ? 'English' : 'العربية'}</span></button>
  </div></div>`;
  const copy = document.getElementById('copyLink');
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(location.href.split('#')[0]); toast(t('link_copied')); } catch { prompt('', location.href.split('#')[0]); } };
  const btn = document.getElementById('installBtn');
  if (btn) {
    const sync = () => { document.getElementById('manualSteps').hidden = !!deferredPrompt; };
    document.addEventListener('weh-installable', sync); setTimeout(sync, 2500);
    btn.onclick = async () => {
      if (!deferredPrompt) { document.getElementById('manualSteps').hidden = false; return; }
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (outcome === 'accepted') { document.getElementById('afterInstall').hidden = false; btn.hidden = true; }
    };
  }
}

// Desktop: optional install button in the top bar
export function desktopInstallButton(container) {
  if (isMobile || isStandalone() || !container) return;
  const show = () => {
    if (!deferredPrompt || container.querySelector('#dInstall')) return;
    const b = document.createElement('button');
    b.className = 'btn sm'; b.id = 'dInstall';
    b.innerHTML = `${ICON.download}<span>${esc(t('install_app'))}</span>`;
    b.onclick = async () => { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; b.remove(); };
    container.appendChild(b);
  };
  show(); document.addEventListener('weh-installable', show, { once: true });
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
  localStorage.setItem(BIO_KEY, JSON.stringify({ uid: profile.id, id: b64(cred.rawId) }));
  markUnlocked();
}
export function disableBio() { localStorage.removeItem(BIO_KEY); }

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
    try { await verifyBio(); onUnlock(); }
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
    try { await enableBio(profile); m.close(); toast(t('bio_enabled')); }
    catch (e) { if (e.name !== 'NotAllowedError') toast(e.message, 'err'); }
  };
}
