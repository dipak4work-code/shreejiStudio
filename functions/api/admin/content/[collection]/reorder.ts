/** POST /api/admin/content/:collection/reorder  {ids: [...]} — new display order. */
import { collectionOr404, reorder } from '../../../../../server/content';
import type { AdminData, Env } from '../../../../../server/env';
import { json, readJson } from '../../../../../server/http';

export const onRequestPost = async ({ env, params, request, data }: EventContext<Env, 'collection', AdminData>) => {
  const c = collectionOr404(String(params.collection));
  const body = await readJson<{ ids?: unknown }>(request);
  await reorder(env, c, data.user, body?.ids);
  return json({ ok: true });
};
