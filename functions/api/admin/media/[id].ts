/**
 * PATCH  /api/admin/media/:id   {defaultAlt}
 * DELETE /api/admin/media/:id   refused while the photo is used on the site
 */
import { audit, HttpError, mediaView, type MediaRow } from '../../../../server/content';
import type { AdminData, Env } from '../../../../server/env';
import { json, readJson } from '../../../../server/http';

type Ctx = EventContext<Env, 'id', AdminData>;

async function find(env: Env, id: string) {
  const m = await env.DB.prepare('SELECT * FROM media_asset WHERE id = ?').bind(id).first<MediaRow>();
  if (!m) throw new HttpError(404, 'Photo not found.');
  return m;
}

export const onRequestPatch = async ({ env, params, request }: Ctx) => {
  const m = await find(env, String(params.id));
  const body = await readJson<{ defaultAlt?: string }>(request);
  const alt = body?.defaultAlt?.trim() || null;
  await env.DB.prepare('UPDATE media_asset SET default_alt = ? WHERE id = ?').bind(alt, m.id).run();
  return json(mediaView({ ...m, default_alt: alt }));
};

export const onRequestDelete = async ({ env, params, data }: Ctx) => {
  const m = await find(env, String(params.id));
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM content_entry WHERE data LIKE ?').bind(`%${m.id}%`).first<{ n: number }>();
  if (used && used.n > 0) {
    throw new HttpError(409, `This photo is used on the website (${used.n} ${used.n === 1 ? 'place' : 'places'}). Remove it there first.`);
  }
  await env.DB.prepare('DELETE FROM media_asset WHERE id = ?').bind(m.id).run();
  await env.MEDIA.delete(m.storage_key);
  await audit(env, data.user, 'MEDIA_DELETED', 'media', m.id, { filename: m.filename });
  return new Response(null, { status: 204 });
};
