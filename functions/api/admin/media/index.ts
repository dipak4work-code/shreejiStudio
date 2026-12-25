/**
 * GET  /api/admin/media?q=&offset=   media library (newest first)
 * POST /api/admin/media              multipart upload: file, alt?, width?, height?
 */
import { audit, HttpError, mediaView, type MediaRow } from '../../../../server/content';
import type { AdminData, Env } from '../../../../server/env';
import { json, nowIso } from '../../../../server/http';

type Ctx = EventContext<Env, string, AdminData>;

export const MAX_BYTES = 25 * 1024 * 1024;
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Real file type from the first bytes — never trusts the name or the browser's claim. */
export function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (o: number, n: number) => String.fromCharCode(...b.slice(o, o + n));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp';
  return null;
}

/** "Bride & Groom (final).JPG" → "bride-groom-final-1a2b3c.jpg" */
export function safeName(original: string, id: string, ext: string): string {
  let base = original.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
  base = base.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60).replace(/-$/, '');
  return `${base || 'photo'}-${id.slice(0, 6)}.${ext}`;
}

export const onRequestGet = async ({ env, request }: Ctx) => {
  const url = new URL(request.url);
  const q = url.searchParams.get('q')?.trim().toLowerCase() ?? '';
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const like = `%${q}%`;
  const { results } = await env.DB.prepare(
    `SELECT * FROM media_asset
     WHERE ? = '' OR lower(filename) LIKE ? OR lower(coalesce(original_name, '')) LIKE ? OR lower(coalesce(default_alt, '')) LIKE ?
     ORDER BY created_at DESC LIMIT 60 OFFSET ?`,
  ).bind(q, like, like, like, offset).all<MediaRow>();
  return json(results.map((m) => mediaView(m)));
};

export const onRequestPost = async ({ env, request, data }: Ctx) => {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new HttpError(400, 'The upload could not be read.');
  }
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) throw new HttpError(400, 'Please choose a photo to upload.');
  if (file.size > MAX_BYTES) {
    throw new HttpError(413, 'That file is over 25 MB. Please export a smaller JPEG (around 2500 px on the long side is plenty).');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniff(bytes);
  if (!type) throw new HttpError(415, 'Only JPEG, PNG or WebP photos can be uploaded.');

  const id = crypto.randomUUID();
  const ext = EXT[type];
  const key = `images/${id}.${ext}`;
  await env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' } });

  const num = (v: string | File | null) => (typeof v === 'string' && /^\d{1,5}$/.test(v) ? Number(v) : null);
  const alt = typeof form.get('alt') === 'string' ? String(form.get('alt')).trim() : '';
  const row: MediaRow = {
    id,
    storage_key: key,
    filename: safeName(file.name || 'photo', id, ext),
    original_name: file.name || null,
    content_type: type,
    size_bytes: bytes.length,
    width: num(form.get('width')),
    height: num(form.get('height')),
    default_alt: alt || null,
    uploaded_by: data.user.email,
    created_at: nowIso(),
  };
  await env.DB.prepare(
    `INSERT INTO media_asset (id, storage_key, filename, original_name, content_type, size_bytes, width, height, default_alt, uploaded_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(row.id, row.storage_key, row.filename, row.original_name, row.content_type, row.size_bytes, row.width, row.height,
    row.default_alt, row.uploaded_by, row.created_at).run();
  await audit(env, data.user, 'MEDIA_UPLOADED', 'media', id, { filename: row.filename });
  return json(mediaView(row), 201);
};
