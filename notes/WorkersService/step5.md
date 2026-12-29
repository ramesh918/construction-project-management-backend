# Step 5 — `lib/dynamo.ts`: Client, Config & Key Builders

---

## What You Are Doing

Set up the DynamoDB access point and the key-builder functions for every item shape this service touches. The key scheme itself is **not a new design decision** — it's already pinned down in `promts/tableDetails.md` §3.3 (`Worker`) and §3.4 (`AttendanceRecord`); this step just turns that spec into code, the same way `projects-service`'s `lib/dynamo.ts` turned §3.1/§3.2 into `projectKey`/`costSummaryKey`.

---

## 5.1 Create `src/lib/dynamo.ts`

```typescript
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const dynamoConfig = {
  tableName: () => requireEnv('TABLE_NAME'),
};

// Region is inferred automatically from the Lambda execution environment (AWS_REGION)
export const dynamoClient = new DynamoDBClient({});

export const workerKey = (id: string) => ({ PK: `WORKER#${id}`, SK: 'PROFILE' });

export const attendanceKey = (workerId: string, date: string, projectId: string) => ({
  PK: `WORKER#${workerId}`,
  SK: `ATTENDANCE#${date}#${projectId}`,
  GSI1PK: `PROJECT#${projectId}`,
  GSI1SK: `ATTENDANCE#${date}#${workerId}`,
  GSI2PK: `DATE#${date}`,
  GSI2SK: `ATTENDANCE#${projectId}#${workerId}`,
});

// This service doesn't own the cost-summary item (projects-service does, per
// its own lib/dynamo.ts) — but promts/tableDetails.md §3.2 explicitly calls for
// workers-service to ADD labourCost onto it on every attendance mark (Step 10).
// Each service keeps its own copy of whichever key builders it needs to touch,
// same as everything else in lib/ — there's no shared module.
export const costSummaryKey = (projectId: string) => ({ PK: `PROJECT#${projectId}`, SK: 'COST#SUMMARY' });
```

---

## 5.2 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Key Concepts (For Reference)

| Concept                                                 | What It Means                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `workerKey` has no GSI fields                         | A `Worker` is only ever fetched by its own id (`promts/tableDetails.md` §3.3: "a worker is a standalone registry entry, not project-scoped") — no `GSI1PK`/`GSI2PK` needed                                                                                                                                                |
| `attendanceKey` sets all three key pairs              | `AttendanceRecord`'s base `PK`/`SK` is worker-centric (cheap "this worker's history" query); `GSI1` makes it queryable by project (Step 11's project breakdown); `GSI2` makes it queryable by date (used by `dashboard-service` directly against the table — not exposed through this service's API)                   |
| `costSummaryKey` duplicated from `projects-service` | Intentional — it's the same physical item (`PROJECT#<id>` / `COST#SUMMARY`), written to by two different Lambdas (this one via `ADD labourCost`, `materials-service` via `ADD materialCost`, per §3.2); each service only needs the key shape, not the full `ProjectCostSummary` CRUD logic `projects-service` owns |
| Raw DynamoDB client + `marshall`/`unmarshall`       | Same choice as every other service — items are built/read as plain JS objects, converted to/from `AttributeValue` wire format explicitly at each SDK call site, not via `DynamoDBDocumentClient`                                                                                                                               |

---

## Checkpoints Before Moving to Step 6

- [ ] `services/workers-service/src/lib/dynamo.ts` created with `dynamoConfig`, `dynamoClient`, `workerKey`, `attendanceKey`, `costSummaryKey`
- [ ] `npm run build` (from repo root) passes with no errors
