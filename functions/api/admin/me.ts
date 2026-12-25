/** GET /api/admin/me — the signed-in admin user. */
import type { AdminData, Env } from '../../../server/env';
import { json } from '../../../server/http';

export const onRequestGet: PagesFunction<Env, string, AdminData> = async ({ data }) => json(data.user);
