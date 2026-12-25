/**
 * GET /media/:id/:filename — serves an uploaded photo from R2. Used by the admin previews
 * and by the site build (the public site serves its own optimised copies).
 */
import type { Env } from '../../server/env';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const onRequestGet: PagesFunction<Env, 'path'> = async ({ env, params, request }) => {
  const parts = Array.isArray(params.path) ? params.path : [params.path];
  const [id, filename] = parts;
  const ext = filename?.split('.').pop()?.toLowerCase() ?? '';
  if (parts.length !== 2 || !UUID_RE.test(id ?? '') || !TYPES[ext]) return new Response('Not found', { status: 404 });

  const obj = await env.MEDIA.get(`images/${id}.${ext}`, { onlyIf: request.headers });
  if (!obj) return new Response('Not found', { status: 404 });

  const headers = new Headers({
    'content-type': TYPES[ext],
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    etag: obj.httpEtag,
  });
  if (!('body' in obj) || !obj.body) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
};
