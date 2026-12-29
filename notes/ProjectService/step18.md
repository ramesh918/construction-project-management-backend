# Step 18 — Optimization: Replace the `GET /projects` Scan with a Query

---

## What You Are Doing

`GET /projects` (`services/projects-service/src/routes/projects.ts`) currently lists projects with a `ScanCommand` + `FilterExpression` (`begins_with(PK, 'PROJECT#') AND SK = 'PROFILE'`, from Step 17's related fix). A `Scan` reads **every item in the table** on every call and discards what doesn't match — cost and latency grow with total table size, not with the number of projects. As WorkersService/MaterialsService/ProgressService add more items to the same table, this endpoint gets slower and more expensive even though the number of projects hasn't changed.

Goal: list all projects with a `QueryCommand` instead, so cost/latency scale with the number of projects returned, not the size of the whole table.

---

## 18.1 Why Query Wasn't Possible Before

`Query` needs a partition key value up front. Each project's base key is `PK = PROJECT#<id>` (`services/projects-service/src/lib/dynamo.ts:18`) — a *different* partition per project. There's no existing partition key value that means "all projects," so `Query` on the base table can't answer "list every project." `GSI1`/`GSI2` as currently used (`GSI1PK = PROJECT#<id>` for attendance, `GSI2PK = DATE#<date>` — see `services/workers-service/src/lib/dynamo.ts:23-25`) are scoped *per project* or *per date*, not "all projects" either.

The fix: add a **sparse index entry** — write a constant partition key value onto project profile items only, so a `Query` against that constant can return every project. "Sparse" because only `PROFILE` items for projects get these attributes; other entity types sharing the table don't, so they never show up in this index.

---

## 18.2 The Plan

**1. Reuse `GSI1` with a new, non-colliding partition value.**

`GSI1PK`/`GSI1SK` are generic string attributes on the table (`lib/buildtrack-stack.ts:38-40`) — any item can set them to mean whatever that item type needs, as long as the partition values don't collide with what other entities already use. Attendance items use `GSI1PK = PROJECT#<projectId>`. For project profiles, use a literal constant instead of an id:

```
GSI1PK = 'PROJECT'
GSI1SK = <createdAt ISO timestamp>   // sortable, gives "newest/oldest first" for free
```

`'PROJECT'` (no `#<id>`) never collides with `PROJECT#<uuid>`, so this is safe to add alongside the existing attendance usage of `GSI1PK`.

**2. Write those attributes when a project is created.**

In the `POST /` handler (`projects.ts:50-55`), the `PutItemCommand` for the project item currently marshals `{ ...projectKey(id), ...project }`. Add `GSI1PK: 'PROJECT'` and `GSI1SK: project.createdAt` to that item. (Existing projects created before this change won't have the attribute and won't show up in the new index — see the backfill note below.)

**3. Change `GET /` to `QueryCommand` against `GSI1`.**

Replace the `ScanCommand` in the list handler (`projects.ts:94-128`) with:

```ts
new QueryCommand({
  TableName: dynamoConfig.tableName(),
  IndexName: 'GSI1',
  KeyConditionExpression: 'GSI1PK = :pk',
  FilterExpression: statusFilter ? '#status = :status' : undefined,
  ExpressionAttributeNames: statusFilter ? { '#status': 'status' } : undefined,
  ExpressionAttributeValues: marshall(
    statusFilter ? { ':pk': 'PROJECT', ':status': statusFilter } : { ':pk': 'PROJECT' },
  ),
  Limit: limit,
  ExclusiveStartKey: exclusiveStartKey as never,
  ScanIndexForward: false, // newest first, since GSI1SK = createdAt
})
```

Status filtering stays a `FilterExpression` (status isn't part of the key), but now it filters only within the matched projects, not the whole table.

**4. Grant IAM access to the GSI if not already covered.**

Check `lib/buildtrack-stack.ts` for how `projects-service`'s Lambda is granted DynamoDB access (`table.grantReadWriteData(fn)` or similar). `grantReadWriteData`/`grantReadData` already cover indexes on the same table, so this is likely a no-op — just confirm no narrower `grant()` call limits it to base-table actions only.

**5. Backfill existing projects.**

Projects created before this change won't have `GSI1PK`/`GSI1SK` set, so they won't appear in the new query. One-time fix: an `UpdateItemCommand` (or a small script) over existing `PROJECT#*` / `PROFILE` items to `SET GSI1PK = 'PROJECT', GSI1SK = createdAt`. Can reuse the Scan-based logic being replaced, run once, then delete.

---

## 18.3 Verifying the Fix

```bash
export API_URL=https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1

# Should return only projects — no WORKER# items — same as today, but via Query now
curl -s $API_URL/projects -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.data[].PK'

# Confirm status filtering still works
curl -s "$API_URL/projects?status=Planning" -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.data[].status'
```

To confirm it's actually using `Query` and not `Scan` under the hood, check CloudWatch metrics (`ConsumedReadCapacityUnits` for the table vs. the `GSI1` index) after a deploy — Scan cost should disappear from the table-level metric for this call path.

---

## Checkpoints

- [ ] `GSI1PK = 'PROJECT'`, `GSI1SK = createdAt` added to the `POST /` project item
- [ ] `GET /` uses `QueryCommand` with `IndexName: 'GSI1'` instead of `ScanCommand`
- [ ] Status filter (`?status=`) still works, now as a `FilterExpression` on the query, not the scan
- [ ] Pagination (`lastEvaluatedKey`) still round-trips correctly with the new `ExclusiveStartKey` shape (it now includes `GSI1PK`/`GSI1SK` plus the base keys)
- [ ] Existing (pre-change) projects backfilled with `GSI1PK`/`GSI1SK` so they still appear in `GET /`
- [ ] `npm run build` in `services/projects-service` type-checks clean
- [ ] Redeployed (`npm run deploy`) and verified via the `curl` checks above
