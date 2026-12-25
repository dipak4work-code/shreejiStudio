/**
 * GET    /api/admin/content/:collection/:id   one entry (id "_single" for single pages)
 * PUT    /api/admin/content/:collection/:id   update {slug?, data, body?, status, version}
 * DELETE /api/admin/content/:collection/:id
 */
import { collectionOr404, deleteEntry, entryView, getEntry, HttpError, mediaByIds, saveEntry, type SaveInput } from '../../../../../server/content';
import type { AdminData, Env } from '../../../../../server/env';
import { json, readJson } from '../../../../../server/http';
import { mediaIdsIn } from '../../../../../src/lib/cms/validate';

type Ctx = EventContext<Env, 'collection' | 'id', AdminData>;

export const onRequestGet = async ({ env, params }: Ctx) => {
  const c = collectionOr404(String(params.collection));
  const id = String(params.id);
  const row = await getEntry(env, c, id);
  if (!row) {
    if (id === '_single') {
      // Not created yet: an empty page for the editor to fill in.
      return json({ id: null, collection: c.name, slug: 'main', title: c.label, status: 'DRAFT', sortOrder: 0, data: {}, body: null, version: 0, media: {} });
    }
    throw new HttpError(404, 'This item no longer exists.');
  }
  return json(entryView(row, c, await mediaByIds(env, mediaIdsIn(JSON.parse(row.data)))));
};

export const onRequestPut = async ({ env, params, request, data }: Ctx) => {
  const c = collectionOr404(String(params.collection));
  const input = await readJson<SaveInput>(request);
  if (!input) throw new HttpError(400, 'The request could not be read.');
  const id = await saveEntry(env, c, data.user, String(params.id), input);
  const row = (await getEntry(env, c, c.kind === 'single' ? '_single' : id))!;
  return json(entryView(row, c, await mediaByIds(env, mediaIdsIn(JSON.parse(row.data)))));
};

export const onRequestDelete = async ({ env, params, data }: Ctx) => {
  const c = collectionOr404(String(params.collection));
  await deleteEntry(env, c, data.user, String(params.id));
  return new Response(null, { status: 204 });
};
