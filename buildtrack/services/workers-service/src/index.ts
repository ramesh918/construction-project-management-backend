import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
import type { AppBindings } from './lib/lambda-context';
import { workersRoute } from './routes/workers';
import { attendanceRoute } from './routes/attendance';
import { AppError } from './lib/errors';
import { fail } from './lib/response';

const app: Hono<AppBindings> = new Hono<AppBindings>().basePath('/workers');

// CORS is handled per-response in lib/response.ts's ok()/fail() helpers.
// /health is the one route that doesn't go through either, so set it here too.
app.get('/health', c => {
  c.header('Access-Control-Allow-Origin', '*');
  return c.json({ status: 'ok' });
});

app.route('/', workersRoute);
app.route('/', attendanceRoute);

app.notFound(c => fail(c, 'Not found', 404));

app.onError((err, c) => {
  if (err instanceof AppError) {
    return fail(c, err.message, err.status);
  }
  console.error('Unhandled workers-service error:', err);
  return fail(c, 'Internal server error', 500);
});

export const handler = handle(app);
export default app;