/** Data access for the admin: content entries, media and the audit log (D1). */
import { collections, entryTitle, getCollection, slugify, SLUG_RE, type CollectionDef } from '../src/lib/cms/schema';
import { mediaIdsIn, validateEntry } from '../src/lib/cms/validate';
import type { AdminUser, Env } from './env';
import { nowIso } from './http';

export interface EntryRow {
  id: string;
  collection: string;
  slug: string;
  data: string;
  body: string | null;
  status: 'DRAFT' | 'PUBLISHED';
  sort_order: number;
  published_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}

export interface MediaRow {
  id: string;
  storage_key: string;
  filename: string;
  original_name: string | null;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  default_alt: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export const SINGLE_SLUG = 'main';

export class HttpError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export function collectionOr404(name: string): CollectionDef {
  const c = getCollection(name);
  if (!c) throw new HttpError(404, `Unknown section: ${name}`);
  return c;
}

export function assertCanEdit(c: CollectionDef, user: AdminUser) {
  if (c.ownerOnly && user.role !== 'owner') throw new HttpError(403, 'Only the site owner can change this section.');
}

export const mediaUrl = (m: Pick<MediaRow, 'id' | 'filename'>, origin = '') => `${origin}/media/${m.id}/${m.filename}`;

export function mediaView(m: MediaRow, origin = '') {
  return {
    id: m.id,
    url: mediaUrl(m, origin),
    filename: m.filename,
    originalName: m.original_name,
    contentType: m.content_type,
    sizeBytes: m.size_bytes,
    width: m.width,
    height: m.height,
    defaultAlt: m.default_alt,
    createdAt: m.created_at,
  };
}

export async function mediaByIds(env: Env, ids: Iterable<string>): Promise<Map<string, MediaRow>> {
  const list = [...new Set(ids)];
  const out = new Map<string, MediaRow>();
  // D1 limits bound parameters per statement; query in chunks.
  for (let i = 0; i < list.length; i += 50) {
    const chunk = list.slice(i, i + 50);
    const { results } = await env.DB.prepare(`SELECT * FROM media_asset WHERE id IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<MediaRow>();
    results.forEach((m) => out.set(m.id, m));
  }
  return out;
}

export function entryView(row: EntryRow, c: CollectionDef, media: Map<string, MediaRow>) {
  const data = JSON.parse(row.data) as Record<string, unknown>;
  const used: Record<string, ReturnType<typeof mediaView>> = {};
  mediaIdsIn(data).forEach((id) => {
    const m = media.get(id);
    if (m) used[id] = mediaView(m);
  });
  return {
    id: row.id,
    collection: row.collection,
    slug: row.slug,
    title: entryTitle(c, data),
    status: row.status,
    sortOrder: row.sort_order,
    data,
    body: row.body,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    publishedAt: row.published_at,
    media: used,
  };
}

export async function listEntries(env: Env, c: CollectionDef) {
  const { results } = await env.DB.prepare(
    'SELECT * FROM content_entry WHERE collection = ? ORDER BY sort_order, created_at',
  ).bind(c.name).all<EntryRow>();
  const imageIds = results
    .map((r) => (c.imageField ? (JSON.parse(r.data)[c.imageField] as { mediaId?: string } | undefined)?.mediaId : undefined))
    .filter((x): x is string => !!x);
  const media = await mediaByIds(env, imageIds);
  return results.map((r) => {
    const data = JSON.parse(r.data) as Record<string, unknown>;
    const imgId = c.imageField ? (data[c.imageField] as { mediaId?: string } | undefined)?.mediaId : undefined;
    const m = imgId ? media.get(imgId) : undefined;
    return {
      id: r.id,
      slug: r.slug,
      title: entryTitle(c, data),
      status: r.status,
      sortOrder: r.sort_order,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
      thumbnailUrl: m ? mediaUrl(m) : null,
    };
  });
}

export async function getEntry(env: Env, c: CollectionDef, id: string): Promise<EntryRow | null> {
  if (id === '_single') {
    return env.DB.prepare('SELECT * FROM content_entry WHERE collection = ? AND slug = ?').bind(c.name, SINGLE_SLUG).first<EntryRow>();
  }
  return env.DB.prepare('SELECT * FROM content_entry WHERE collection = ? AND id = ?').bind(c.name, id).first<EntryRow>();
}

/** Validates against the schema, with existence checks for photos and linked entries. */
async function validateAgainstDb(env: Env, c: CollectionDef, data: unknown, body: unknown) {
  const ids = [...mediaIdsIn(data)];
  const media = await mediaByIds(env, ids);
  const relationTargets = new Set<string>();
  const walk = (fields: CollectionDef['fields']) =>
    fields.forEach((f) => {
      if (f.type === 'relation' && f.collection) relationTargets.add(f.collection);
      if (f.fields) walk(f.fields);
      if (f.item?.fields) walk(f.item.fields);
    });
  walk(c.fields);
  const slugs = new Set<string>();
  for (const target of relationTargets) {
    const { results } = await env.DB.prepare('SELECT slug FROM content_entry WHERE collection = ?').bind(target).all<{ slug: string }>();
    results.forEach((r) => slugs.add(`${target}/${r.slug}`));
  }
  return validateEntry(c, data, body, {
    mediaExists: (id) => media.has(id),
    entryExists: (col, slug) => slugs.has(`${col}/${slug}`),
  });
}

async function uniqueSlug(env: Env, collection: string, wanted: string, exceptId?: string): Promise<string> {
  let slug = wanted;
  for (let n = 2; ; n++) {
    const hit = await env.DB.prepare('SELECT id FROM content_entry WHERE collection = ? AND slug = ?').bind(collection, slug).first<{ id: string }>();
    if (!hit || hit.id === exceptId) return slug;
    slug = `${wanted}-${n}`.slice(0, 80);
  }
}

export interface SaveInput {
  slug?: string;
  data?: unknown;
  body?: unknown;
  status?: 'DRAFT' | 'PUBLISHED';
  version?: number;
}

export async function saveEntry(env: Env, c: CollectionDef, user: AdminUser, id: string | null, input: SaveInput) {
  assertCanEdit(c, user);
  const result = await validateAgainstDb(env, c, input.data, input.body);
  if (Object.keys(result.errors).length) {
    throw new HttpError(422, 'Some fields need attention.', { fields: result.errors });
  }
  const status = input.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
  const now = nowIso();
  const existing = id ? await getEntry(env, c, id) : null;
  if (id && id !== '_single' && !existing) throw new HttpError(404, 'This item no longer exists.');

  let slug = SINGLE_SLUG;
  if (c.kind === 'list') {
    const requested = typeof input.slug === 'string' && input.slug.trim() ? input.slug.trim().toLowerCase() : '';
    if (requested && !SLUG_RE.test(requested)) {
      throw new HttpError(422, 'Some fields need attention.', { fields: { slug: 'Use lowercase letters, numbers and single hyphens, e.g. “rosewood-wedding”.' } });
    }
    const base = requested || existing?.slug || slugify(entryTitle(c, result.data));
    slug = await uniqueSlug(env, c.name, base, existing?.id);
  }

  const dataJson = JSON.stringify(result.data);
  if (existing) {
    if (typeof input.version === 'number' && input.version !== existing.version) {
      throw new HttpError(409, 'Someone else changed this item while you were editing. Copy your changes, reload, and try again.');
    }
    const publishedAt = status === 'PUBLISHED' ? existing.published_at ?? now : existing.published_at;
    const res = await env.DB.prepare(
      `UPDATE content_entry SET slug = ?, data = ?, body = ?, status = ?, published_at = ?, updated_by = ?, updated_at = ?, version = version + 1
       WHERE id = ? AND version = ?`,
    ).bind(slug, dataJson, result.body, status, publishedAt, user.email, now, existing.id, existing.version).run();
    if (!res.meta.changes) throw new HttpError(409, 'Someone else changed this item while you were editing. Copy your changes, reload, and try again.');
    await audit(env, user, 'CONTENT_UPDATED', c.name, existing.id, { slug, status });
    return existing.id;
  }

  const newId = crypto.randomUUID();
  const max = await env.DB.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM content_entry WHERE collection = ?').bind(c.name).first<{ m: number }>();
  await env.DB.prepare(
    `INSERT INTO content_entry (id, collection, slug, data, body, status, sort_order, published_at, created_by, updated_by, created_at, updated_at, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
  ).bind(newId, c.name, slug, dataJson, result.body, status, (max?.m ?? 0) + 10, status === 'PUBLISHED' ? now : null,
    user.email, user.email, now, now).run();
  await audit(env, user, 'CONTENT_CREATED', c.name, newId, { slug, status });
  return newId;
}

/** Collections whose entries can point at `c` through a relation field. */
function referencingFields(c: CollectionDef) {
  const refs: { collection: string; field: string }[] = [];
  for (const other of collections) {
    for (const f of other.fields) if (f.type === 'relation' && f.collection === c.name) refs.push({ collection: other.name, field: f.name });
  }
  return refs;
}

export async function deleteEntry(env: Env, c: CollectionDef, user: AdminUser, id: string) {
  assertCanEdit(c, user);
  if (c.kind === 'single') throw new HttpError(400, 'Single pages can be edited but not deleted.');
  const row = await getEntry(env, c, id);
  if (!row) throw new HttpError(404, 'This item no longer exists.');
  for (const ref of referencingFields(c)) {
    const hit = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM content_entry WHERE collection = ? AND json_extract(data, '$.' || ?) = ?`,
    ).bind(ref.collection, ref.field, row.slug).first<{ n: number }>();
    if (hit && hit.n > 0) {
      throw new HttpError(409, `This is linked from ${hit.n} ${getCollection(ref.collection)?.label.toLowerCase() ?? ref.collection}. Remove those links first.`);
    }
  }
  await env.DB.prepare('DELETE FROM content_entry WHERE id = ?').bind(row.id).run();
  await audit(env, user, 'CONTENT_DELETED', c.name, row.id, { slug: row.slug });
}

export async function reorder(env: Env, c: CollectionDef, user: AdminUser, ids: unknown) {
  assertCanEdit(c, user);
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string')) throw new HttpError(400, 'Expected a list of ids.');
  const stmts = ids.map((id, i) =>
    env.DB.prepare('UPDATE content_entry SET sort_order = ?, updated_at = ?, updated_by = ? WHERE collection = ? AND id = ?')
      .bind((i + 1) * 10, nowIso(), user.email, c.name, id),
  );
  if (stmts.length) await env.DB.batch(stmts);
  await audit(env, user, 'CONTENT_REORDERED', c.name, null, { count: ids.length });
}

export async function audit(env: Env, user: AdminUser | null, action: string, targetType: string | null, targetId: string | null, details?: Record<string, unknown>) {
  await env.DB.prepare('INSERT INTO audit_log (occurred_at, actor, action, target_type, target_id, details) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(nowIso(), user?.email ?? null, action, targetType, targetId, details ? JSON.stringify(details) : null).run();
}
