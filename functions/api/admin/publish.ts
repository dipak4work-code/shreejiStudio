/**
 * GET  /api/admin/publish   last publish + how many items changed since
 * POST /api/admin/publish   rebuild the website (Cloudflare Pages deploy hook)
 */
import { audit, HttpError } from '../../../server/content';
import type { AdminData, Env } from '../../../server/env';
import { json, nowIso } from '../../../server/http';

type Ctx = EventContext<Env, string, AdminData>;

async function status(env: Env) {
  const last = await env.DB.prepare('SELECT * FROM site_publish ORDER BY id DESC LIMIT 1')
    .first<{ requested_at: string; requested_by: string | null; hook_called: number; hook_status: number | null; message: string | null }>();
  const since = last?.requested_at ?? '1970-01-01T00:00:00.000Z';
  const pending = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_entry WHERE updated_at > ?').bind(since).first<{ n: number }>();
  return {
    hookConfigured: !!env.DEPLOY_HOOK_URL,
    pendingChanges: pending?.n ?? 0,
    lastPublish: last
      ? { at: last.requested_at, by: last.requested_by, ok: !!last.hook_called && (last.hook_status ?? 0) < 400, message: last.message }
      : null,
  };
}

export const onRequestGet = async ({ env }: Ctx) => json(await status(env));

export const onRequestPost = async ({ env, data }: Ctx) => {
  if (data.user.role !== 'owner') throw new HttpError(403, 'Only the site owner can publish the website.');
  let hookStatus: number | null = null;
  let message: string;
  if (env.DEPLOY_HOOK_URL) {
    try {
      const res = await fetch(env.DEPLOY_HOOK_URL, { method: 'POST' });
      hookStatus = res.status;
      message = res.ok ? 'Rebuild started. The website updates in about 1–2 minutes.' : `The hosting service answered ${res.status}. Please try again in a minute.`;
    } catch {
      message = 'Could not reach the hosting service. Please try again in a minute.';
    }
  } else {
    message = 'Saved. No deploy hook is set up yet, so rebuild the site manually (npm run build).';
  }
  await env.DB.prepare('INSERT INTO site_publish (requested_by, requested_at, hook_called, hook_status, message) VALUES (?, ?, ?, ?, ?)')
    .bind(data.user.email, nowIso(), env.DEPLOY_HOOK_URL ? 1 : 0, hookStatus, message).run();
  await audit(env, data.user, 'SITE_PUBLISHED', 'site', null, { hookStatus });
  return json({ ...(await status(env)), message });
};
