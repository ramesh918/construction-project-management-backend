# Step 12 — Final Route Wiring (`src/index.ts`)

---

## What You Are Doing

Replace Step 1's temporary skeleton with the final `index.ts`: mount both routers, add centralized `notFound`/`onError` handling. This mirrors `projects-service`'s final step (its `step15.md`) with one structural difference carried through from Step 1 — **no `app.use('*', requireAdmin)` line**, since this service's authorization is mixed per-route, not uniformly admin-only.

---

## 12.1 Replace `src/index.ts`

```typescript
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
```

The entire per-route `requireAdmin` story (Steps 7 and 9's `POST /`, `PATCH /:id`) is already wired up at the route-definition level inside `workers.ts` — there's nothing left to add here. `GET /`, `GET /:id`, both attendance routes, and `/health` are all reachable by any caller who already passed the custom Lambda `TokenAuthorizer` at the API Gateway level (i.e., any valid logged-in user, admin or not).

---

## 12.2 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

```bash
npm run synth
```

No stack changes are needed for this step — covered explicitly in Step 13.

---

## Full Endpoint Summary (Reference)

| Method | Path | Admin only | Success | Key failure modes |
|---|---|---|---|---|
| GET | `/workers/health` | No | 200 | — |
| POST | `/workers` | Yes | 201 | 400, 403 |
| GET | `/workers` | No | 200 | — |
| GET | `/workers/:id` | No | 200 | 404 |
| PATCH | `/workers/:id` | Yes | 200 | 400, 403, 404 |
| POST | `/workers/:id/attendance` | No | 201 | 400, 404 (worker), 404 (project), 409 (duplicate mark) |
| GET | `/workers/:id/attendance` | No | 200 | — |
| GET | `/workers/attendance/by-project/:projectId` | No | 200 | — |

(`401` from the custom Lambda authorizer itself, before the request ever reaches this Lambda, and `500` from `app.onError`'s fallback, apply across the board and are omitted from each row above — same convention `notes/ProjectService/plan.md` uses.)

---

## Checkpoints Before Moving to Step 13

- [ ] `services/workers-service/src/index.ts` rewritten: both routers mounted, `notFound`/`onError` added, **no** `app.use('*', requireAdmin)`
- [ ] `npm run build` (from repo root) passes with no errors
- [ ] `npm run synth` (from repo root) still succeeds
