# Step 11 — `GET /workers/:id/attendance`, `GET /workers/attendance/by-project/:projectId`

---

## What You Are Doing

Add the two read functions to `attendance.service.ts`, and their thin routes to `attendance.ts`. Same query patterns as the original plan (`promts/tableDetails.md` §3.4): base-table query for one worker's history, `GSI1` query for one project's full attendance/labour-cost breakdown. Same routing choice too — `/attendance/by-project/:projectId`, not a bare `/attendance?projectId=...`, to avoid any ambiguity with `workersRoute`'s `GET /:id`.

Neither route is admin-gated, same as before.

---

## 11.1 Add to `src/services/attendance.service.ts`

```typescript
// Add to the existing import line:
import { GetItemCommand, QueryCommand, TransactWriteItemsCommand } from '@aws-sdk/client-dynamodb';
```

```typescript
export async function getWorkerAttendance(workerId: string): Promise<AttendanceRecord[]> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      KeyConditionExpression: 'PK = :pk AND begins_with(SK, :skPrefix)',
      ExpressionAttributeValues: marshall({
        ':pk': `WORKER#${workerId}`,
        ':skPrefix': 'ATTENDANCE#',
      }),
    }),
  );

  return (result.Items ?? []).map(item => unmarshall(item) as AttendanceRecord);
}

export interface ProjectAttendance {
  records: AttendanceRecord[];
  totalLabourCost: number;
}

export async function getProjectAttendance(projectId: string): Promise<ProjectAttendance> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk AND begins_with(GSI1SK, :skPrefix)',
      ExpressionAttributeValues: marshall({
        ':pk': `PROJECT#${projectId}`,
        ':skPrefix': 'ATTENDANCE#',
      }),
    }),
  );

  const records = (result.Items ?? []).map(item => unmarshall(item) as AttendanceRecord);
  const totalLabourCost = records.reduce((sum, r) => sum + r.cost, 0);

  return { records, totalLabourCost };
}
```

`ProjectAttendance` is exported as a named return type (rather than an inline object type) purely so the route file in 11.2 — and anything else that calls this later — has something to import and annotate against, instead of relying on inference alone. Same independent-recompute reasoning as the original plan: `totalLabourCost` is summed from the records this call actually returned, not read off the `COST#SUMMARY` item `projects-service` owns.

---

## 11.2 Add to `src/routes/attendance.ts`

```typescript
// Add to the existing import line:
import { markAttendance, getWorkerAttendance, getProjectAttendance } from '../services/attendance.service';
```

```typescript
attendanceRoute.get('/:id/attendance', async c => {
  const records = await getWorkerAttendance(c.req.param('id'));
  return ok(c, records);
});

attendanceRoute.get('/attendance/by-project/:projectId', async c => {
  const result = await getProjectAttendance(c.req.param('projectId'));
  return ok(c, result);
});
```

Both routes are now a single line of actual logic each — call the service, wrap the result in `ok()`. That's the end state this whole restructuring was aiming for: by the time you reach the last route, there's nothing left in `routes/` except request parsing and response shaping.

---

## 11.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Checkpoints Before Moving to Step 12

- [ ] `services/workers-service/src/services/attendance.service.ts` has `getWorkerAttendance(workerId)` and `getProjectAttendance(projectId): Promise<ProjectAttendance>`
- [ ] `services/workers-service/src/routes/attendance.ts` has `GET /:id/attendance` and `GET /attendance/by-project/:projectId`, each calling straight into the service with no DynamoDB-shaped logic of its own
- [ ] `npm run build` (from repo root) passes with no errors
