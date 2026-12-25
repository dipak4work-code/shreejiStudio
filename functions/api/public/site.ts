/**
 * GET /api/public/site — all PUBLISHED content, for the website build
 * (scripts/sync-content.mjs). Drafts are never included. Links to unpublished
 * entries are dropped so the static build can't break on them.
 */
import { collections } from '../../../src/lib/cms/schema';
import { mediaIdsIn } from '../../../src/lib/cms/validate';
import { mediaByIds, mediaUrl, type EntryRow } from '../../../server/content';
import type { Env } from '../../../server/env';
import { json } from '../../../server/http';

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const origin = new URL(request.url).origin;
  const { results } = await env.DB.prepare(
    "SELECT * FROM content_entry WHERE status = 'PUBLISHED' ORDER BY collection, sort_order, created_at",
  ).all<EntryRow>();

  const published = new Set(results.map((r) => `${r.collection}/${r.slug}`));
  const usedMedia = new Set<string>();
  const out = collections.map((c) => {
    const relationFields = c.fields.filter((f) => f.type === 'relation');
    const entries = results
      .filter((r) => r.collection === c.name)
      .map((r) => {
        const data = JSON.parse(r.data) as Record<string, unknown>;
        for (const f of relationFields) {
          if (typeof data[f.name] === 'string' && !published.has(`${f.collection}/${data[f.name]}`)) delete data[f.name];
        }
        mediaIdsIn(data, usedMedia);
        return { slug: r.slug, order: r.sort_order, data, body: r.body, updatedAt: r.updated_at };
      });
    return { name: c.name, kind: c.kind, output: c.output, orderField: c.orderField ?? null, hasBody: !!c.body, entries };
  });

  const media = await mediaByIds(env, usedMedia);
  return json({
    generatedAt: new Date().toISOString(),
    collections: out,
    media: Object.fromEntries([...media.values()].map((m) => [m.id, { url: mediaUrl(m, origin), filename: m.filename, width: m.width, height: m.height }])),
  });
};
