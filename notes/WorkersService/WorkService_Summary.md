# WorkersService — Summary

A single Lambda (`services/workers-service`), mounted behind `/workers` via API Gateway's proxy integration, covering two entity types in the shared `buildtrack` table: **worker profiles** and **attendance records**. Attendance is the one place this service reaches outside its own data — every attendance mark updates the owning project's `COST#SUMMARY` item (owned by `projects-service`) so labour cost rolls up without a separate reconciliation job.

---

## 1. Request Flow (API Gateway → Lambda → DynamoDB)

```mermaid
flowchart TD
    Client[Client] -->|HTTPS request + Bearer JWT| APIGW[API Gateway /workers/*]
    APIGW -->|Cognito authorizer validates JWT| Auth{Token valid?}
    Auth -->|No| Reject401[401 Unauthorized]
    Auth -->|Yes, claims incl. cognito:groups| Lambda[workers-service Lambda<br/>Hono app, basePath /workers]

    Lambda --> Health{/health?}
    Health -->|Yes| OkHealth[200 status: ok<br/>no admin check, no DB]
    Health -->|No| Route{Which route?}

    Route -->|POST /| AdminGate1{requireAdmin<br/>groups includes admin?}
    Route -->|GET /, GET /:id| WorkersRead[workers.ts handlers]
    Route -->|PATCH /:id| AdminGate2{requireAdmin}
    Route -->|POST /:id/attendance| MarkAttendance[attendance.ts: markAttendance]
    Route -->|GET /:id/attendance| WorkerHistory[attendance.ts: getWorkerAttendance]
    Route -->|GET /attendance/by-project/:projectId| ProjectHistory[attendance.ts: getProjectAttendance]

    AdminGate1 -->|No| Reject403a[403 Admin access required]
    AdminGate1 -->|Yes| CreateWorker[worker.service.ts: createWorker]
    AdminGate2 -->|No| Reject403b[403 Admin access required]
    AdminGate2 -->|Yes| UpdateWorker[worker.service.ts: updateWorker]

    CreateWorker -->|PutItem WORKER#id / PROFILE| DDB[(DynamoDB buildtrack table)]
    WorkersRead -->|Scan/GetItem WORKER#id / PROFILE| DDB
    UpdateWorker -->|UpdateItem, condition attribute_exists| DDB
    WorkerHistory -->|Query WORKER#id, SK begins_with ATTENDANCE#| DDB
    ProjectHistory -->|Query GSI1: PROJECT#id, SK begins_with ATTENDANCE#| DDB

    MarkAttendance -->|GetItem: fetch worker, read dailyWage| DDB
    MarkAttendance --> Txn[TransactWriteItems: 2 items, atomic]
    Txn -->|Put ATTENDANCE# record<br/>condition attribute_not_exists PK| DDB
    Txn -->|Update PROJECT#id / COST#SUMMARY<br/>ADD labourCost :cost| DDB
    Txn -->|Both conditions fail?| TxnFail{Cancelled?}
    TxnFail -->|Duplicate attendance| Reject409[409 Already marked]
    TxnFail -->|No such project cost-summary| Reject404[404 Project not found]
    Txn -->|Success| Ok201[201 Attendance marked]
```

**Why it's shaped this way:**

- `requireAdmin` only guards the two writes that change a worker's identity/pay (`create`, `update`) — reading worker lists/details and marking attendance are allowed for any authenticated user (e.g. a site supervisor who isn't an admin still needs to mark who showed up).
- Marking attendance is a **transaction**, not two separate writes, because the two items (the attendance record and the project's running labour cost) must never go out of sync — either both land or neither does.
- The duplicate-attendance guard (`attribute_not_exists(PK)` on the attendance `Put`) is what turns "mark the same worker present on the same project/date twice" into a clean `409` instead of silently double-charging the project's labour cost.

---

## 2. Single-Table Key Design

```mermaid
flowchart LR
    subgraph WorkerItem["Worker Profile"]
        W1["PK: WORKER#<id><br/>SK: PROFILE"]
    end
    subgraph AttendanceItem["Attendance Record"]
        A1["PK: WORKER#<id><br/>SK: ATTENDANCE#<date>#<projectId><br/>GSI1PK: PROJECT#<projectId><br/>GSI1SK: ATTENDANCE#<date>#<workerId><br/>GSI2PK: DATE#<date><br/>GSI2SK: ATTENDANCE#<projectId>#<workerId>"]
    end
    subgraph CostItem["Cost Summary (owned by projects-service)"]
        C1["PK: PROJECT#<projectId><br/>SK: COST#SUMMARY"]
    end

    A1 -.->|"base table: one worker's history,<br/>Query PK=WORKER#id"| WorkerItem
    A1 -.->|"GSI1: one project's attendance,<br/>Query GSI1PK=PROJECT#id"| CostItem
    A1 -.->|"GSI2: one day across all projects<br/>(not yet exposed by a route)"| A1
    A1 ==>|"markAttendance() ADD's dailyWage<br/>onto labourCost, same transaction"| C1
```

Three access patterns, three key shapes, no second table:

- **Base table** (`PK=WORKER#id`) — a worker's own profile and attendance history.
- **GSI1** (`PROJECT#id`) — a project's attendance roster, which is how `getProjectAttendance` and the cost rollup both find "every attendance row for this project" without a table scan.
- **GSI2** (`DATE#date`) — reserved for a future "who worked on this day, across all projects" report; the key is written on every attendance record today, but no route queries it yet.

---

## 3. Curl Reference — What Each Call Does and Why

All requests below assume `API_URL=https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1` and a Bearer token from `/auth/login` (admin or plain user, as noted). Full copy-pasteable blocks live in `notes/WorkersService/curl.md`; this section explains the *why* behind each one.

### 3.1 Health Check — `GET /workers/health`

```bash
curl --request GET \
  --url "$API_URL/workers/health" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Why:** Confirms the Lambda is reachable and the Hono app is wired up at all, before testing anything that touches DynamoDB. Still needs *a* valid token because the Cognito authorizer sits in front of the entire `/workers` resource in API Gateway — `/health` is only exempt from the *admin* check inside the Lambda, not from authentication itself (unlike `/auth`, which is the one fully public route in the stack).

### 3.2 Create Worker — `POST /workers` (admin only)

```bash
curl --request POST \
  --url "$API_URL/workers" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "Ramesh Kumar",
    "role": "Mason",
    "phone": "+91-9876543210",
    "dailyWage": 900
  }'
```

**Why:** Onboards a worker — generates `id` (`uuid`), stamps `isActive: true` and `createdAt`, and writes one `PROFILE` item. Gated by `requireAdmin` because `dailyWage` directly drives every future labour-cost calculation; letting a non-admin set it would let anyone inflate project costs. Expect `201`; copy `data.id` into `WORKER_ID` for every call below.

**Same call with a non-admin token — expect `403`:** proves the authorizer's `cognito:groups` claim actually reaches `requireAdmin` (`services/workers-service/src/lib/admin.ts`) through API Gateway's custom context, not just that the Zod schema would accept the body.

### 3.3 List Workers — `GET /workers` (any authenticated user)

```bash
curl --request GET \
  --url "$API_URL/workers" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Why:** No `requireAdmin` here — a supervisor marking attendance needs to see the worker roster without being an admin. Backed by a table `Scan` filtered to `SK = PROFILE` (acceptable at this data scale; would need a GSI if the worker count grows large).

**`?isActive=true` variant:** exercises the in-memory filter `listWorkers` applies after the scan — useful for "who's currently employed" views without deleting historical workers.

### 3.4 Get One Worker — `GET /workers/:id`

```bash
curl --request GET \
  --url "$API_URL/workers/WORKER_ID" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Why:** Direct `GetItem` on `WORKER#<id>/PROFILE` — the cheapest possible lookup, used to confirm a specific worker's current `dailyWage`/`isActive` state, e.g. right before marking attendance for them.

**Unknown id — expect `404`:** confirms `getWorker` returning `null` on a missing item correctly becomes an HTTP `404`, not a `500` or an empty `200`.

### 3.5 Update / Deactivate Worker — `PATCH /workers/:id` (admin only)

```bash
curl --request PATCH \
  --url "$API_URL/workers/WORKER_ID" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

**Why:** Partial update — only the fields present in the body get set (built dynamically into `UpdateExpression` in `updateWorker`), so a wage correction doesn't require resending the worker's name/role/phone. Admin-only for the same reason creation is: it changes pay.

**Non-admin — expect `403`:** same authorization check as create.

**Deactivate — `{"isActive": false}`:** there is deliberately **no delete endpoint** for workers. Attendance records reference a worker by id (`WORKER#<id>`), so hard-deleting a worker would orphan their attendance history and break the labour-cost audit trail. Soft-deactivation via `isActive: false` keeps history intact while letting `GET /workers?isActive=true` exclude them from active rosters.

### 3.6 Mark Attendance — `POST /workers/:id/attendance` (any authenticated user)

```bash
curl --request POST \
  --url "$API_URL/workers/WORKER_ID/attendance" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```

**Why:** The core business event of this service. `markAttendance` looks up the worker's current `dailyWage`, computes `cost = present ? dailyWage : 0`, and writes **two items in one `TransactWriteItems` call**: the attendance record itself, and an `ADD labourCost :cost` onto the project's `COST#SUMMARY` item. Doing this as a transaction — rather than a `Put` followed by a separate `Update` — guarantees the attendance log and the project's labour cost can never drift apart, even if the Lambda crashes mid-request. Expect `201`.

**Same mark again — expect `409`:** the `Put`'s `ConditionExpression: attribute_not_exists(PK)` fails because `ATTENDANCE#<date>#<projectId>` already exists under that worker — this is what stops a retried/duplicate request from double-charging the project for the same worker on the same day.

**Unknown project — expect `404`:** the `Update`'s `ConditionExpression: attribute_exists(PK)` fails because no `COST#SUMMARY` item exists for a project that was never created — `TransactionCanceledException`'s `CancellationReasons[1]` (not `[0]`, which is the attendance `Put`) is what the handler inspects to tell "duplicate" apart from "bad project" using the *same* exception type.

**Confirm the labour cost increment landed — `GET /projects/:id/cost-summary`:** this is the cross-service check — it proves the `ADD` actually reached the item `projects-service` owns, not just that workers-service's own write succeeded. (See `notes/ProjectService/step17.md` for a bug that was found and fixed here: this cost-summary figure needed `totalCost`/`remaining`/`isOverBudget` recomputed on every read, since only `labourCost` is ever written directly.)

### 3.7 One Worker's Attendance History — `GET /workers/:id/attendance`

```bash
curl --request GET \
  --url "$API_URL/workers/WORKER_ID/attendance" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Why:** A base-table `Query` on `PK = WORKER#<id>, SK begins_with ATTENDANCE#` — "show me everywhere this person has worked and been paid," e.g. for payroll reconciliation per worker.

### 3.8 One Project's Attendance / Labour-Cost Breakdown — `GET /workers/attendance/by-project/:projectId`

```bash
curl --request GET \
  --url "$API_URL/workers/attendance/by-project/PROJECT_ID" \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Why:** The inverse view — "who worked on this project, and what did it cost in labour, in total" — answered via `GSI1` (`GSI1PK = PROJECT#<projectId>`) rather than scanning every worker's history. `getProjectAttendance` also sums `totalLabourCost` across the returned records in-memory as a convenience figure alongside the raw list, independent of (and a useful cross-check against) the project's own `COST#SUMMARY.labourCost`.

---

## 4. Checklist Cross-Reference

| # | Request                                                          | Expected                    | Why it matters                                                |
| - | ---------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------- |
| 1 | `GET /workers/health`                                          | `200`                     | Lambda + routing wired up; still requires a valid (any) token |
| 2 | `POST /workers` as user / admin                                | `403` / `201`           | `dailyWage` is admin-only to set — it drives labour cost   |
| 3 | `GET /workers` (+ `?isActive=`)                              | `200`                     | Any authenticated user can see the roster                     |
| 4 | `GET /workers/:id` (real / fake id)                            | `200` / `404`           | Direct lookup, clean not-found handling                       |
| 5 | `PATCH /workers/:id` as user / admin                           | `403` / `200`           | Partial update; no delete endpoint by design                  |
| 6 | `POST /workers/:id/attendance` (new / duplicate / bad project) | `201` / `409` / `404` | Atomic attendance + labour-cost write                         |
| 7 | `GET /workers/:id/attendance`                                  | `200`                     | Per-worker history via base table                             |
| 8 | `GET /workers/attendance/by-project/:projectId`                | `200`                     | Per-project rollup via GSI1                                   |
