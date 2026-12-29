# Step 9 — `PATCH /workers/:id` — Update / Deactivate (Admin Only)

---

## What You Are Doing

Add `updateWorker` to `worker.service.ts` and its thin route to `workers.ts`. Same `requireAdmin` treatment as `POST /` (Step 7). Still no `DELETE /workers/:id` anywhere — deactivation is `PATCH { isActive: false }`, per Step 2's note (historical `AttendanceRecord`s reference `workerId`, so workers are deactivated, never removed).

This is the first place the "service throws `AppError`" half of Step 7's convention actually applies — `updateWorker` discovers "not found" via a DynamoDB conditional write, not a plain read, so it throws rather than returning a sentinel value.

---

## 9.1 Add to `src/services/worker.service.ts`

```typescript
// Add to the existing import block:
import { UpdateItemCommand } from '@aws-sdk/client-dynamodb';
import { AppError } from '../lib/errors';
import type { UpdateWorkerBody } from '../schemas/worker.schema';
```

```typescript
export async function updateWorker(id: string, input: UpdateWorkerBody): Promise<Worker> {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const setClauses = Object.entries(input).map(([field, value], i) => {
    names[`#f${i}`] = field;
    values[`:v${i}`] = value;
    return `#f${i} = :v${i}`;
  });

  try {
    const result = await dynamoClient.send(
      new UpdateItemCommand({
        TableName: dynamoConfig.tableName(),
        Key: marshall(workerKey(id)),
        UpdateExpression: `SET ${setClauses.join(', ')}`,
        ExpressionAttributeNames: names,
        ExpressionAttributeValues: marshall(values),
        ConditionExpression: 'attribute_exists(PK)',
        ReturnValues: 'ALL_NEW',
      }),
    );
    return unmarshall(result.Attributes!) as Worker;
  } catch (err: any) {
    if (err.name === 'ConditionalCheckFailedException') {
      throw new AppError(404, 'Worker not found');
    }
    throw err;
  }
}
```

Same dynamic `SET` builder and the same `ConditionExpression: 'attribute_exists(PK)'` trick as the original plan — now living in the service, where the `try/catch` that translates the raw SDK exception into a domain-meaningful `AppError` belongs. No `updatedAt` stamp here, same reasoning as before: `Worker` has no such field, and nothing calls for adding one.

---

## 9.2 Add to `src/routes/workers.ts`

```typescript
// Add to the existing import line:
import { createWorker, listWorkers, getWorker, updateWorker } from '../services/worker.service';
import { updateWorkerSchema } from '../schemas/worker.schema';
```

```typescript
workersRoute.patch('/:id', requireAdmin, async c => {
  const parsed = updateWorkerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid update payload', 400);
  }

  const worker = await updateWorker(c.req.param('id'), parsed.data);
  return ok(c, worker, 'Worker updated');
});
```

No `try/catch` in the route — `updateWorker`'s thrown `AppError(404, 'Worker not found')` propagates straight through this `async` handler to Hono's error path, which `index.ts`'s `app.onError` (Step 12) converts to the actual `404` response. The route only ever has to handle the validation-failure case itself.

---

## 9.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Checkpoints Before Moving to Step 10

- [ ] `services/workers-service/src/services/worker.service.ts` has `updateWorker(id, input): Promise<Worker>`, throwing `AppError(404, ...)` on a missing worker
- [ ] `services/workers-service/src/routes/workers.ts` has `PATCH /:id` behind `requireAdmin`, with no `try/catch` of its own
- [ ] No `DELETE /workers/:id` route exists anywhere
- [ ] `npm run build` (from repo root) passes with no errors
