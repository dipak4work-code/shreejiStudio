/**
 * GET  /api/admin/content/:collection   list entries (summaries)
 * POST /api/admin/content/:collection   create an entry {slug?, data, body?, status}
 */
import { collectionOr404, entryView, getEntry, HttpError, listEntries, mediaByIds, saveEntry, type SaveInput } from '../../../../../server/content';
import type { AdminData, Env } from '../../../../../server/env';
import { json, readJson } from '../../../../../server/http';
import { mediaIdsIn } from '../../../../../src/lib/cms/validate';

type Ctx = EventContext<Env, 'collection', AdminData>;

export const onRequestGet = async ({ env, params }: Ctx) => {
  const c = collectionOr404(String(params.collection));
  return json(await listEntries(env, c));
};

export const onRequestPost = async ({ env, params, request, data }: Ctx) => {
  const c = collectionOr404(String(params.collection));
  if (c.kind === 'single') throw new HttpError(400, 'Single pages are saved with PUT …/_single.');
  const input = await readJson<SaveInput>(request);
  if (!input) throw new HttpError(400, 'The request could not be read.');
  const id = await saveEntry(env, c, data.user, null, input);
  const row = (await getEntry(env, c, id))!;
  return json(entryView(row, c, await mediaByIds(env, mediaIdsIn(JSON.parse(row.data)))), 201);
};
