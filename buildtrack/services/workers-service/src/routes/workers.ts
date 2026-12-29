import { Hono } from 'hono';
import type { AppBindings } from '../lib/lambda-context';
import { createWorkerSchema } from '../schemas/worker.schema';
import { ok, fail } from '../lib/response';
import { requireAdmin } from '../lib/admin';
// import { createWorker } from '../services/worker.service';
// Add to the existing import line:
// import { createWorker, listWorkers, getWorker } from '../services/worker.service';

// Add to the existing import line:
import { createWorker, listWorkers, getWorker, updateWorker } from '../services/worker.service';
import { updateWorkerSchema } from '../schemas/worker.schema';


export const workersRoute: Hono<AppBindings> = new Hono<AppBindings>();

workersRoute.post('/', requireAdmin, async c => {
  const parsed = createWorkerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid worker payload', 400);
  }

  const worker = await createWorker(parsed.data);
  return ok(c, worker, 'Worker created', 201);
});

workersRoute.get('/', async c => {
  const raw = c.req.query('isActive'); // 'true' | 'false' | undefined
  const isActiveFilter = raw === undefined ? undefined : raw === 'true';

  const workers = await listWorkers(isActiveFilter);
  return ok(c, workers);
});

workersRoute.get('/:id', async c => {
  const worker = await getWorker(c.req.param('id'));
  if (!worker) {
    return fail(c, 'Worker not found', 404);
  }
  return ok(c, worker);
});

workersRoute.patch('/:id', requireAdmin, async c => {
  const parsed = updateWorkerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid update payload', 400);
  }

  const worker = await updateWorker(c.req.param('id') as string, parsed.data);
  return ok(c, worker, 'Worker updated');
});