/**
 * Admin sign-in via Cloudflare Access (Zero Trust, free for up to 50 users).
 *
 * Access sits in front of /admin and /api/admin: it handles the login (email one-time code,
 * Google, etc. — with MFA options) and forwards a signed JWT in the Cf-Access-Jwt-Assertion
 * header. We verify that JWT ourselves (signature, audience, issuer, expiry) so the API stays
 * safe even if the Access policy were misconfigured, then map the email to a role.
 *
 * No passwords are stored, and hashing never runs inside the Worker's small CPU budget.
 */
import type { AdminUser, Env } from './env';

type Jwk = JsonWebKey & { kid: string };
const certCache = new Map<string, { keys: Jwk[]; fetchedAt: number }>();
const CERT_TTL_MS = 60 * 60 * 1000;

const b64url = (s: string) => {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64urlJson = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

async function accessKeys(team: string, forceRefresh = false): Promise<Jwk[]> {
  const cached = certCache.get(team);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CERT_TTL_MS) return cached.keys;
  const res = await fetch(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Could not load Access certificates (${res.status})`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  certCache.set(team, { keys, fetchedAt: Date.now() });
  return keys;
}

/** Verifies a Cloudflare Access JWT. Returns the email, or null if anything is off. */
export async function verifyAccessJwt(token: string, team: string, aud: string): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  let header: { alg?: string; kid?: string };
  let payload: { email?: string; aud?: string | string[]; iss?: string; exp?: number; nbf?: number };
  try {
    header = b64urlJson(h);
    payload = b64urlJson(p);
  } catch {
    return null;
  }
  if (header.alg !== 'RS256' || !header.kid) return null;

  let keys = await accessKeys(team);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await accessKeys(team, true); // keys rotate
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return null;

  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!valid) return null;

  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!audiences.includes(aud)) return null;
  if (payload.iss !== team) return null;
  if (!payload.exp || payload.exp < now) return null;
  if (payload.nbf && payload.nbf > now + 60) return null;
  return payload.email ? payload.email.toLowerCase() : null;
}

const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export type AuthResult = { user: AdminUser } | { status: 401 | 403 | 500; detail: string };

export async function authenticate(request: Request, env: Env): Promise<AuthResult> {
  const url = new URL(request.url);

  // Local development shortcut — only ever honoured for localhost requests.
  if (env.DEV_AUTH_EMAIL && LOCAL_HOSTS.has(url.hostname)) {
    return { user: { email: env.DEV_AUTH_EMAIL.toLowerCase(), role: 'owner' } };
  }

  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) {
    return { status: 500, detail: 'The admin is not configured yet (set ACCESS_TEAM_DOMAIN and ACCESS_AUD).' };
  }
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token) return { status: 401, detail: 'Please sign in.' };

  let email: string | null = null;
  try {
    email = await verifyAccessJwt(token, env.ACCESS_TEAM_DOMAIN.replace(/\/+$/, ''), env.ACCESS_AUD);
  } catch {
    return { status: 500, detail: 'Sign-in could not be checked right now. Please try again.' };
  }
  if (!email) return { status: 401, detail: 'Your sign-in has expired. Please reload the page to sign in again.' };

  if (list(env.ADMIN_EMAILS).includes(email)) return { user: { email, role: 'owner' } };
  if (list(env.EDITOR_EMAILS).includes(email)) return { user: { email, role: 'editor' } };
  return { status: 403, detail: `${email} is not allowed to edit this site.` };
}

/**
 * CSRF guard for state-changing requests: the browser must say the request came from this
 * same site (Origin header, or Sec-Fetch-Site as a fallback).
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get('sec-fetch-site') === 'same-origin';
}
