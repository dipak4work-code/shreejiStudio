/**
 * Runs before every /api/admin/* handler: sign-in (Cloudflare Access), CSRF check for
 * changes, and one place that turns errors into readable JSON.
 */
import { authenticate, isSameOrigin } from '../../../server/auth';
import { HttpError } from '../../../server/content';
import type { AdminData, Env } from '../../../server/env';
import { problem } from '../../../server/http';

export const onRequest: PagesFunction<Env, string, AdminData> = async (ctx) => {
  const { request, env } = ctx;
  const auth = await authenticate(request, env);
  if (!('user' in auth)) return problem(auth.status, auth.detail);

  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !isSameOrigin(request)) {
    return problem(403, 'This request did not come from the admin panel.');
  }
  ctx.data.user = auth.user;

  try {
    return await ctx.next();
  } catch (err) {
    if (err instanceof HttpError) return problem(err.status, err.message, err.extra);
    console.error('[admin] unexpected error', err instanceof Error ? err.message : err);
    return problem(500, 'Something went wrong on our side. Please try again.');
  }
};
