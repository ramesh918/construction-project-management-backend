# Step 10 — `POST /workers/:id/attendance` — Mark Attendance

---

## What You Are Doing

The core business rule of this service — *"System auto-calculates labour cost based on attendance and daily wage"* — now lives in a new `src/services/attendance.service.ts`, following the same route/service split Steps 7–9 established for `workers.ts`/`worker.service.ts`. One request still does two things atomically: write a new `AttendanceRecord`, and `ADD` the computed cost onto `PROJECT#<projectId> / COST#SUMMARY`'s `labourCost` — both inside one `TransactWriteItems` call, now entirely inside `markAttendance()`.

**Design decision carried over unchanged:** marking attendance is still **create-only** — a duplicate worker/project/date mark is rejected with `409`, not silently overwritten (see the original Step 10 notes in `result.md`'s Known Gaps — same reasoning, same gap, just relocated).

**One layering decision worth calling out:** `markedBy` (the authenticated user's `sub`) is identity pulled off `c.env.event.requestContext.authorizer` — a Hono/Lambda concept the service layer has no business knowing about. The **route** reads it off `c.env` and passes it into `markAttendance()` as a plain `string` argument. This is the boundary rule going forward: anything that requires `Context`/`AppBindings` stays in `routes/`; `services/` only ever sees plain function arguments.

---

## 10.1 Create `src/services/attendance.service.ts`

```typescript
import { GetItemCommand, TransactWriteItemsCommand } from '@aws-sdk/client-dynamodb';
import { marshall, unmarshall } from '@aws-sdk/util-dynamodb';
import { dynamoClient, dynamoConfig, workerKey, attendanceKey, costSummaryKey } from '../lib/dynamo';
import { AppError } from '../lib/errors';
import type { MarkAttendanceBody } from '../schemas/worker.schema';
import type { AttendanceRecord, Worker } from '../../../../shared/types';

export async function markAttendance(
  workerId: string,
  input: MarkAttendanceBody,
  markedBy: string,
): Promise<AttendanceRecord> {
  const { projectId, date, present } = input;

  const workerResult = await dynamoClient.send(
    new GetItemCommand({ TableName: dynamoConfig.tableName(), Key: marshall(workerKey(workerId)) }),
  );
  if (!workerResult.Item) {
    throw new AppError(404, 'Worker not found');
  }
  const worker = unmarshall(workerResult.Item) as Worker;

  const cost = present ? worker.dailyWage : 0;
  const markedAt = new Date().toISOString();
  const record: AttendanceRecord = {
    workerId,
    workerName: worker.name,
    projectId,
    date,
    present,
    cost,
    markedBy,
    markedAt,
  };

  try {
    await dynamoClient.send(
      new TransactWriteItemsCommand({
        TransactItems: [
          {
            Put: {
              TableName: dynamoConfig.tableName(),
              Item: marshall({ ...attendanceKey(workerId, date, projectId), ...record }),
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          {
            Update: {
              TableName: dynamoConfig.tableName(),
              Key: marshall(costSummaryKey(projectId)),
              UpdateExpression: 'ADD labourCost :cost SET updatedAt = :now',
              ExpressionAttributeValues: marshall({ ':cost': cost, ':now': markedAt }),
              ConditionExpression: 'attribute_exists(PK)',
            },
          },
        ],
      }),
    );
  } catch (err: any) {
    if (err.name === 'TransactionCanceledException') {
      const reasons: Array<{ Code?: string }> = err.CancellationReasons ?? [];
      if (reasons[0]?.Code === 'ConditionalCheckFailed') {
        throw new AppError(409, 'Attendance already marked for this worker on this project/date');
      }
      throw new AppError(404, 'Project not found');
    }
    throw err;
  }

  return record;
}
```

Identical logic to the original single-file version — `markedBy` is now a plain parameter instead of being read from `c.env` inline, and every thrown error is still an `AppError`, propagating the same way Step 9's `updateWorker` does. The `reasons[0]` vs. `reasons[1]` cancellation-reason indexing is unchanged — index `0` is always the attendance `Put`, index `1` is always the cost-summary `Update`, since `TransactItems` cancellation reasons are returned in array order.

---

## 10.2 Create `src/routes/attendance.ts`

```typescript
import { Hono } from 'hono';
import type { AppBindings } from '../lib/lambda-context';
import { markAttendanceSchema } from '../schemas/worker.schema';
import { ok, fail } from '../lib/response';
import { markAttendance } from '../services/attendance.service';

export const attendanceRoute: Hono<AppBindings> = new Hono<AppBindings>();

attendanceRoute.post('/:id/attendance', async c => {
  const parsed = markAttendanceSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return fail(c, parsed.error.issues[0]?.message ?? 'Invalid attendance payload', 400);
  }

  const markedBy = c.env?.event?.requestContext?.authorizer?.sub ?? 'unknown';
  const record = await markAttendance(c.req.param('id'), parsed.data, markedBy);

  return ok(c, record, 'Attendance marked', 201);
});
```

This is a **new, separate router** from `workers.ts` — mounted alongside it in Step 12, not merged into it — so admin-gated worker CRUD and open-to-everyone attendance logic stay in visibly different files, same as the original plan.

---

## 10.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Key Concepts (For Reference)

| Concept | What It Means |
|---|---|
| Create-only attendance | Unchanged from the original plan — `attribute_not_exists(PK)` on the `Put` rejects a duplicate mark with `409` |
| `TransactWriteItemsCommand` over two separate calls | Unchanged — guarantees the attendance record and the labour-cost increment either both happen or neither does |
| Identity stays in the route, not the service | `markAttendance()`'s signature is `(workerId: string, input: MarkAttendanceBody, markedBy: string)` — no `Context`, no `AppBindings`. The route is the only place that ever reaches into `c.env` |
| `AppError` thrown from a service, caught nowhere locally | Same propagation path as `updateWorker` (Step 9) — the route trusts `index.ts`'s centralized `app.onError` (Step 12) to turn it into the right HTTP response |

---

## Checkpoints Before Moving to Step 11

- [ ] `services/workers-service/src/services/attendance.service.ts` created, exporting `markAttendance(workerId, input, markedBy)`
- [ ] `services/workers-service/src/routes/attendance.ts` created with `attendanceRoute: Hono<AppBindings>` and `POST /:id/attendance` — identity read from `c.env` happens only in this file, never inside `attendance.service.ts`
- [ ] Duplicate mark (same worker, project, date) still designed to return `409`
- [ ] Unknown `projectId` still designed to return `404`
- [ ] `npm run build` (from repo root) passes with no errors
