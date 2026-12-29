# Step 17 — Bugfix: `GET /projects/:id` Returned a Stale Cost Summary

---

## What You Are Doing

Fixing a bug reported after WorkersService's attendance flow went live: once `POST /workers/:id/attendance` adds a day's wage to a project's `labourCost` (Step 6 of `notes/WorkersService/curl.md`), `GET /projects/:id/cost-summary` showed the right numbers, but the embedded `costSummary` on `GET /projects/:id` still showed the project's cost summary as if nothing had been spent — `totalCost: 0`, `remaining: budget`, `isOverBudget: false` — no matter how much labour cost had actually accumulated.

---

## 17.1 Root Cause

`ProjectCostSummary.totalCost`/`remaining`/`isOverBudget` are **derived** fields, not source-of-truth data. `labourCost`, `materialCost`, and `otherCost` are the only fields anything actually writes to in DynamoDB — WorkersService's `markAttendance` (`services/workers-service/src/services/attendance.service.ts`) does an `ADD labourCost :cost` directly against the `COST#SUMMARY` item, and never touches `totalCost`/`remaining`/`isOverBudget`.

Two routes read that same item, and only one of them recomputed the derived fields before returning:

- `GET /projects/:id/cost-summary` (`services/projects-service/src/routes/cost-summary.ts`) — recomputed `totalCost = labourCost + materialCost + otherCost`, `remaining = budget - totalCost`, `isOverBudget = totalCost > budget` on every read. Correct.
- `GET /projects/:id` (`services/projects-service/src/routes/projects.ts`) — read the `COST#SUMMARY` item and returned it as-is via `unmarshall()`, with no recomputation. So it kept echoing back whatever static values `POST /projects` wrote at creation time (`totalCost: 0`, `remaining: budget`, `isOverBudget: false`), forever, regardless of how much labour/material/other cost had since accumulated.

Net effect: querying a project's labour cost via `GET /projects/:id/cost-summary` was always right; querying it via the `costSummary` field embedded in `GET /projects/:id` was always wrong (unless nothing had ever been spent).

---

## 17.2 The Fix

Pulled the derivation into one helper, `computeCostSummary()`, and made both read paths use it instead of one of them re-deriving and the other trusting stale stored values.

**New file — `services/projects-service/src/lib/cost-summary.ts`:**

```ts
import type { ProjectCostSummary } from '../../../../shared/types';

export function computeCostSummary(stored: ProjectCostSummary): ProjectCostSummary {
  const totalCost = stored.labourCost + stored.materialCost + stored.otherCost;

  return {
    ...stored,
    totalCost,
    remaining: stored.budget - totalCost,
    isOverBudget: totalCost > stored.budget,
  };
}
```

**`services/projects-service/src/routes/cost-summary.ts`** — now calls the shared helper instead of inlining the same three lines:

```ts
const stored = unmarshall(result.Item) as ProjectCostSummary;
return ok(c, computeCostSummary(stored));
```

**`services/projects-service/src/routes/projects.ts`** (`GET /:id`) — this was the actual bug. It now runs the stored `COST#SUMMARY` item through the same helper before embedding it, instead of returning it raw:

```ts
const costSummary = costSummaryItem
  ? computeCostSummary(unmarshall(costSummaryItem) as ProjectCostSummary)
  : undefined;

return ok(c, { ...project, costSummary });
```

No DynamoDB schema change, no new fields, no change to the `ADD labourCost :cost` write path in WorkersService — `totalCost`/`remaining`/`isOverBudget` are correctly treated as always-recomputed-on-read values, not stored state, in both places that return them.

---

## 17.3 Verifying the Fix

```bash
export API_URL=https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1

# Mark attendance for a worker on a project (adds dailyWage to labourCost) — see notes/WorkersService/curl.md #6
curl -s -X POST $API_URL/workers/$WORKER_ID/attendance \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d "{\"projectId\":\"$PROJECT_ID\",\"date\":\"2026-12-06\",\"present\":true}" | jq

# Both of these must now agree on totalCost/remaining/isOverBudget:
curl -s $API_URL/projects/$PROJECT_ID/cost-summary -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.data'
curl -s $API_URL/projects/$PROJECT_ID -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.data.costSummary'
```

Before the fix: the second call's `totalCost`/`remaining`/`isOverBudget` stayed at the project's creation-time values. After the fix: both calls return identical, correctly-derived numbers.

---

## Checkpoints

- [ ] `npm run build` in `services/projects-service` type-checks clean
- [ ] `GET /projects/:id/cost-summary` and the `costSummary` embedded in `GET /projects/:id` return identical `totalCost`/`remaining`/`isOverBudget` after marking attendance
- [ ] Redeployed (`npm run deploy`) so the fix is live behind the API Gateway URL
