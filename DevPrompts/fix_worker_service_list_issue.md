# Fix: `listWorkers` returns Project details too (same bug already fixed in projects-service, using GSI1PK)

## Problem

`buildtrack/services/workers-service/src/services/worker.service.ts` → `listWorkers()` currently does:

```ts
const result = await dynamoClient.send(
  new ScanCommand({
    TableName: dynamoConfig.tableName(),
    FilterExpression: 'SK = :sk',
    ExpressionAttributeValues: marshall({ ':sk': 'PROFILE' }),
  }),
);
```

This is a full-table `Scan` filtered only on `SK = 'PROFILE'`. Because this is a single-table design (see `buildtrack/CLAUDE.md`), **every** entity's main record uses `SK = 'PROFILE'` — `WORKER#<id>` / `PROFILE`, `PROJECT#<id>` / `PROFILE`, etc. Filtering on `SK` alone doesn't distinguish entity type, so the scan matches worker profiles *and* project profiles (and any other `PROFILE` item), which is why project details leak into the worker list.

This is the exact same bug class already fixed in `projects-service` — see `problem_in_project_service.md`, where `GET /projects` was returning worker items mixed into the project list for the same reason.

## Fix already applied in `projects-service` (the pattern to copy)

`buildtrack/services/projects-service/src/routes/projects.ts` now does two things:

1. **On write** (`POST /`), tags the project's `PROFILE` item with a GSI1 partition value exclusive to projects:
   ```ts
   Item: marshall({ ...projectKey(id), ...project, GSI1PK: 'PROJECT', GSI1SK: now }),
   ```
2. **On read** (`GET /`), queries `GSI1` for that partition value instead of scanning the table:
   ```ts
   new QueryCommand({
     TableName: dynamoConfig.tableName(),
     IndexName: 'GSI1',
     KeyConditionExpression: 'GSI1PK = :pk',
     ExpressionAttributeValues: marshall({ ':pk': 'PROJECT' }),
     ...
   })
   ```

Since a DynamoDB item only shows up in a GSI if it actually carries that GSI's key attributes, a `GSI1PK = 'PROJECT'` query can never return a worker (or anything else) — regardless of `SK` collisions.

`GSI1` already exists on the table (`lib/buildtrack-stack.ts`, partition `GSI1PK` / sort `GSI1SK`), and `workersFn` already has `table.grantReadWriteData(workersFn)`, which covers querying the table's indexes too — so no CDK/stack changes are needed, only `worker.service.ts`.

## What to change in `worker.service.ts`

### 1. Tag the worker `PROFILE` item with `GSI1PK` / `GSI1SK` on create

```ts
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
      Item: marshall({
        ...workerKey(worker.id),
        ...worker,
        GSI1PK: 'WORKER',
        GSI1SK: worker.createdAt,
      }),
    }),
  );

  return worker;
}
```

### 2. Replace the `Scan` in `listWorkers` with a `GSI1` `Query`

```ts
export async function listWorkers(isActiveFilter?: boolean): Promise<Worker[]> {
  const result = await dynamoClient.send(
    new QueryCommand({
      TableName: dynamoConfig.tableName(),
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :pk',
      ExpressionAttributeValues: marshall({ ':pk': 'WORKER' }),
    }),
  );

  const workers = (result.Items ?? []).map(item => unmarshall(item) as Worker);
  if (isActiveFilter === undefined) {
    return workers;
  }
  return workers.filter(w => w.isActive === isActiveFilter);
}
```

Swap the `ScanCommand` import for `QueryCommand` (from `@aws-sdk/client-dynamodb`) at the top of the file.

`getWorker` and `updateWorker` are untouched — they already address items directly by `PK`/`SK` via `workerKey(id)`, so they were never affected by this bug. No changes needed in `routes/workers.ts` either; `listWorkers(isActiveFilter)`'s signature and return shape stay the same.

### 3. Backfill existing worker rows (one-time, not code)

Workers created **before** this fix don't have `GSI1PK`/`GSI1SK` on their `PROFILE` item, so a GSI1 query won't return them (DynamoDB only projects an item into a GSI when it carries that GSI's key attributes). Before/after deploying, backfill every existing `WORKER#<id>` / `PROFILE` item with an `UpdateItemCommand` (or a one-off script) setting:

- `GSI1PK = 'WORKER'`
- `GSI1SK = <that item's createdAt>`

Otherwise existing workers will silently disappear from `GET /workers` after this change ships, even though the bug is fixed for newly created ones.

## Summary

|            | Before                                                     | After                                        |
| ---------- | ---------------------------------------------------------- | -------------------------------------------- |
| Query type | `Scan` entire table                                      | `Query` on `GSI1`                        |
| Filter     | `SK = 'PROFILE'` (matches every entity type)             | `GSI1PK = 'WORKER'` (exclusive to workers) |
| Result     | Workers + Projects (+ anything else with `SK='PROFILE'`) | Workers only                                 |
| Cost       | Scans whole table                                          | Targeted index query                         |
