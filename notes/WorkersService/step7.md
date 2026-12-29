# Step 7 — Services Layer + `POST /workers` — Create Worker (Admin Only)

---

## What You Are Doing

Starting here, this plan departs from the `projects-service` template in one structural way: **routes don't talk to DynamoDB directly.** Every route handler's job is HTTP only — parse the request, validate it, call a service function, shape the response. Every DynamoDB call and every piece of business logic (cost calculation, duplicate-attendance rejection, etc.) lives in a new `src/services/` module instead.

```
src/routes/workers.ts       → HTTP layer: parse/validate/respond, admin gating
src/services/worker.service.ts → business logic: talks to DynamoDB, owns the Worker domain rules
```

This is a bigger change than just "where the code lives" — it means service functions are plain `async` functions that take and return plain data (never a Hono `Context`), so they're callable (and unit-testable) with no HTTP layer involved at all. The convention going forward:

- A service function **returns** `null`/empty for a normal "not found" read outcome (Step 8's `getWorker`).
- A service function **throws `AppError`** when the failure is only discoverable at write-time, via a DynamoDB condition (this step's and Step 9's `ConditionalCheckFailedException`, Step 10's transaction). The route never needs a `try/catch` for this — `AppError` propagates up through Hono straight into `index.ts`'s `app.onError` (Step 12), same as `projects-service` already does.

---

## 7.1 Create `src/services/worker.service.ts`

```typescript
import { PutItemCommand } from '@aws-sdk/client-dynamodb';
import { marshall } from '@aws-sdk/util-dynamodb';
import { v4 as uuid } from 'uuid';
import { dynamoClient, dynamoConfig, workerKey } from '../lib/dynamo';
import type { CreateWorkerBody } from '../schemas/worker.schema';
import type { Worker } from '../../../../shared/types';

export async function createWorker(input: CreateWorkerBody): Promise<Worker> {
  const worker: Worker = {
    id: uuid(),
    ...input,
    isActive: true,
    createdAt: new Date().toISOString(),
  };

  await dynamoClient.send(
    new PutItemCommand({
      TableName: dynamoConfig.tableName(),
      Item: marshall({ ...workerKey(worker.id), ...worker }),
    }),
  );

  return worker;
}
```

Exactly the same logic as the single-file version this plan originally had — only its location changed. `isActive: true` and `createdAt` are still always server-set, never accepted from `CreateWorkerBody` (`createWorkerSchema` has no such fields).

---

## 7.2 Create `src/routes/workers.ts`

```typescript
import { Hono } from 'hono';
import type { AppBindings } from '../lib/lambda-context';
import { createWorkerSchema } from '../schemas/worker.schema';
import { ok, fail } from '../lib/response';
import { requireAdmin } from '../lib/admin';
import { createWorker } from '../services/worker.service';

export const workersRoute: Hono<AppBindings> = new Hono<AppBindings>();

workersRoute.post('/', requireAdmin, async c => {
  const parsed = createWorkerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid worker payload', 400);
  }

  const worker = await createWorker(parsed.data);
  return ok(c, worker, 'Worker created', 201);
});
```

Notice this file no longer imports `@aws-sdk/*`, `marshall`/`unmarshall`, `uuid`, or `workerKey` at all — every DynamoDB-shaped import moved to `worker.service.ts`. That's the whole point of the split: if you can look at a route file and tell what it does without knowing anything about DynamoDB, the split is working.

`workersRoute` stays typed `Hono<AppBindings>` for the same reason as before — `requireAdmin` is applied per-route, not globally (see Step 1), so the router's `Env` has to match what `requireAdmin` expects.

---

## 7.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors. (This route isn't mounted into `index.ts` yet — that's still Step 12 — so there's nothing to runtime-test until then.)

---

## Key Concepts (For Reference)

| Concept                                  | What It Means                                                                                                                                                                                                                                                   |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes never import `@aws-sdk/*`       | A route file's imports should tell you it's an HTTP handler, not a DynamoDB client — any AWS SDK import belongs in `services/`, never in `routes/`                                                                                                         |
| Service functions take/return plain data | No `Context`, no `Hono` types anywhere in `worker.service.ts` — this is what makes these functions callable from anywhere (a future test file, a script, another service) without dragging in HTTP concerns                                              |
| `return null` vs. `throw AppError`   | A read miss is a normal, expected outcome the route decides how to present (Step 8); a write-time condition failure is a domain error the service itself detects and names — it doesn't make sense for the route to re-derive it from a raw DynamoDB exception |

---

## Checkpoints Before Moving to Step 8

- [ ] `services/workers-service/src/services/worker.service.ts` created, exporting `createWorker`
- [ ] `services/workers-service/src/routes/workers.ts` created with `workersRoute: Hono<AppBindings>` and `POST /` behind `requireAdmin`, calling `createWorker` — no direct DynamoDB SDK imports in this file
- [ ] `npm run build` (from repo root) passes with no errors
