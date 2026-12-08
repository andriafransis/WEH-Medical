// WEH-MEMS — Edge Function "push": sends phone notifications (Web Push) for faults.
// One file, no outside libraries (Web Crypto only), so it can be pasted in the Supabase dashboard as is.
// Deploy with "Verify JWT" OFF. It creates its own keys on the first call and saves them in push_config.
//
// Calls it accepts (POST, JSON):
//   {action:"key"}                       → {key}            the app asks for the public key (also sets things up)
//   {action:"test"} + the user's token   → sends "notifications work" to that user's phones
//   {fault_id, event, by} + x-push-secret → from the database trigger: notify the people concerned
//   {event:"pm_month"|"pm_today"|"pm_overdue"} + x-push-secret → daily PM reminders (pg_cron)

const enc = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) => {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

// ---------- VAPID keys + signed token (RFC 8292) ----------
export async function makeVapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { publicKey: b64u(pub), privateKey: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }) };
}
export async function vapidHeader(endpoint: string, publicKey: string, privateJwk: string, subject: string) {
  const key = await crypto.subtle.importKey('jwk', JSON.parse(privateJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

// ---------- message encryption (RFC 8291, aes128gcm) ----------
const hkdf = async (salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) =>
  new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info },
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bytes * 8));
export async function encrypt(p256dh: string, authSecret: string, payload: string, rs = 4096) {
  const uaPublic = unb64u(p256dh), auth = unb64u(authSecret);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, concat(enc.encode(payload), new Uint8Array([2]))));
  const head = new Uint8Array(21); head.set(salt); new DataView(head.buffer).setUint32(16, rs); head[20] = asPublic.length;
  return concat(head, asPublic, data);
}

export async function sendPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: object, cfg: { vapid_public: string; vapid_private: string; vapid_subject: string }) {
  const body = await encrypt(sub.p256dh, sub.auth, JSON.stringify(payload));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, cfg.vapid_public, cfg.vapid_private, cfg.vapid_subject),
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high',
    },
    body,
  });
  return res.status;
}

// ---------- the function itself ----------
const env = (k: string) => (globalThis as any).Deno?.env.get(k) || '';
function serverKey() {
  if (env('SUPABASE_SERVICE_ROLE_KEY')) return env('SUPABASE_SERVICE_ROLE_KEY');
  try { const s = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); return s.default || Object.values(s)[0] || ''; } catch { return ''; }
}
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

async function db(path: string, init: RequestInit = {}) {
  const key = serverKey();
  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json', Prefer: 'return=representation', ...(init.headers as any || {}) };
  if (key.startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/${path}`, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function config() {
  const [c] = await db('push_config?id=eq.1&select=*');
  const url = `${env('SUPABASE_URL')}/functions/v1/push`;
  if (c.vapid_public && c.vapid_private && c.function_url === url) return c;
  const keys = c.vapid_public && c.vapid_private ? { publicKey: c.vapid_public, privateKey: c.vapid_private } : await makeVapidKeys();
  const upd = { vapid_public: keys.publicKey, vapid_private: keys.privateKey, function_url: url, updated_at: new Date().toISOString() };
  await db('push_config?id=eq.1', { method: 'PATCH', body: JSON.stringify(upd) });
  return { ...c, ...upd };
}

async function deliver(cfg: any, targets: { user_id: string; title: string; body: string; url: string; tag: string; badge: number }[]) {
  if (!targets.length) return { sent: 0 };
  const ids = [...new Set(targets.map((x) => x.user_id))];
  const subs = await db(`push_subscriptions?select=id,user_id,endpoint,p256dh,auth&user_id=in.(${ids.join(',')})`);
  let sent = 0, gone = 0;
  await Promise.all(subs.map(async (s: any) => {
    const t = targets.find((x) => x.user_id === s.user_id); if (!t) return;
    try {
      const st = await sendPush(s, { title: t.title, body: t.body, url: t.url, tag: t.tag, badge: t.badge }, cfg);
      if (st === 404 || st === 410) { gone++; await db(`push_subscriptions?id=eq.${s.id}`, { method: 'DELETE' }); }
      else if (st < 300) { sent++; await db(`push_subscriptions?id=eq.${s.id}`, { method: 'PATCH', body: JSON.stringify({ last_ok: new Date().toISOString() }) }); }
      else console.warn('push failed', st, s.endpoint.slice(0, 40));
    } catch (e) { console.warn('push error', String(e)); }
  }));
  return { sent, gone };
}

async function handle(req: Request) {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const cfg = await config();
    const body = await req.json().catch(() => ({}));
    if (body.action === 'key') return json({ key: cfg.vapid_public });
    if (body.action === 'test') {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const u = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') || serverKey(), Authorization: `Bearer ${token}` } });
      if (!u.ok) return json({ error: 'not signed in' }, 401);
      const me = await u.json();
      return json(await deliver(cfg, [{ user_id: me.id, title: 'WEH-MEMS', body: body.text || 'الإشعارات شغالة على الموبايل ده ✓', url: '#/', tag: 'test', badge: Number(body.badge) || 0 }]));
    }
    if (req.headers.get('x-push-secret') !== cfg.secret) return json({ error: 'forbidden' }, 403);
    const pm = /^pm_(month|today|overdue|report)$/.exec(body.event || '');
    const targets = pm
      ? await db('rpc/push_pm_targets', { method: 'POST', body: JSON.stringify({ p_kind: pm[1] }) })   // preventive-maintenance reminders
      : await db('rpc/push_targets', { method: 'POST', body: JSON.stringify({ p_fault: body.fault_id, p_event: body.event, p_by: body.by || null }) });
    return json(await deliver(cfg, targets || []));
  } catch (e) {
    console.error(e); return json({ error: String(e) }, 500);
  }
}

if ((globalThis as any).Deno?.serve) (globalThis as any).Deno.serve(handle);
