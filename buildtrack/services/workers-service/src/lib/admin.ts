import type { Context, Next } from 'hono';
import type { AppBindings } from './lambda-context';
import { fail } from './response';

export async function requireAdmin(c: Context<AppBindings>, next: Next): Promise<Response | void> {
  const authorizerContext = c.env?.event?.requestContext?.authorizer;
  const raw = authorizerContext?.groups ?? '';

  const groups = raw
    .split(',')
    .map(g => g.trim())
    .filter(Boolean);

  if (!groups.includes('admin')) {
    return fail(c, 'Admin access required', 403);
  }

  await next();
}