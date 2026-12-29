# Step 8 — `GET /workers`, `GET /workers/:id` — List & Get (Any Authenticated User)

---

## What You Are Doing

Add `listWorkers`/`getWorker` to `worker.service.ts`, and their thin route counterparts to `workers.ts`. Neither needs `requireAdmin` — a supervisor needs to see the worker registry to mark attendance against it (same reasoning as the original plan).

Still a plain, unpaginated `Scan` for the list — per `promts/tableDetails.md` §3.3, the registry is expected to stay small. That design decision didn't change, only where the `ScanCommand` call lives.

---

## 8.1 Add to `src/services/worker.service.ts`

```typescript
// Add to the existing import block at the top of the file:
import { GetItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { unmarshall } from '@aws-sdk/util-dynamodb';
```

```typescript
export async function listWorkers(isActiveFilter?: boolean): Promise<Worker[]> {
  const result = await dynamoClient.send(
    new ScanCommand({
      TableName: dynamoConfig.tableName(),
      FilterExpression: 'SK = :sk',
      ExpressionAttributeValues: marshall({ ':sk': 'PROFILE' }),
    }),
  );

  const workers = (result.Items ?? []).map(item => unmarshall(item) as Worker);
  if (isActiveFilter === undefined) {
    return workers;
  }
  return workers.filter(w => w.isActive === isActiveFilter);
}

export async function getWorker(id: string): Promise<Worker | null> {
  const result = await dynamoClient.send(
    new GetItemCommand({
      TableName: dynamoConfig.tableName(),
      Key: marshall(workerKey(id)),
    }),
  );

  return result.Item ? (unmarshall(result.Item) as Worker) : null;
}
```

`listWorkers` takes an already-parsed `boolean | undefined`, not the raw `?isActive=` query string — that string-to-boolean parsing is an HTTP concern and stays in the route (8.2). `getWorker` returns `Worker | null` — per Step 7's convention, a missing worker here is a normal read outcome, not a thrown error; the route decides that's a `404`.

---

## 8.2 Add to `src/routes/workers.ts`

```typescript
// Add to the existing import line:
import { createWorker, listWorkers, getWorker } from '../services/worker.service';
```

```typescript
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
```

This is the clearest illustration of the Step 7 split: the route owns "what does `?isActive=true` mean as a string" and "what HTTP status does `null` map to" — both HTTP-shaped decisions — while the service owns "how do I fetch/filter workers in DynamoDB," with no awareness that an HTTP request triggered it at all.

---

## 8.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Checkpoints Before Moving to Step 9

- [ ] `services/workers-service/src/services/worker.service.ts` has `listWorkers(isActiveFilter?: boolean)` and `getWorker(id): Promise<Worker | null>`
- [ ] `services/workers-service/src/routes/workers.ts` has `GET /` (parses `?isActive=` into a boolean before calling the service) and `GET /:id` (maps `null` to a `404`)
- [ ] `npm run build` (from repo root) passes with no errors
