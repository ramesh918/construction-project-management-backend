# WorkersService — Local Curl Reference (Insomnia-Ready)

Every curl block below is a standalone, pastable command — paste one directly into Insomnia (it auto-detects and imports curl syntax) or a terminal. None of them rely on shell variables, `jq`, or command substitution; replace the placeholder tokens (`ADMIN_JWT_TOKEN`, `USER_JWT_TOKEN`, `WORKER_ID`, `PROJECT_ID`) with real values after each step, same convention as `services/projects-service/curls/*.curl`.

All requests target `http://localhost:4002` (Step 1's `npm run dev`, inside `services/workers-service`, with `TABLE_NAME=buildtrack npm run dev` running — see `step14.md` §14.1). Every write here hits the **real deployed table** — give test data an obvious name and clean it up (see the terminal-only cleanup commands at the bottom).

---

## Before You Start (Terminal Only — Not for Insomnia)

No real Cognito login needed locally — `local.ts` only decodes the JWT payload, it never verifies the signature. Run this once in a terminal to produce the two tokens you'll paste into the requests below:

```bash
node -e '
const b64url = o => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const header = b64url({alg:"none",typ:"JWT"});
const admin = b64url({sub:"test-admin",email:"admin@buildtrack.dev","cognito:groups":["admin"]});
const user  = b64url({sub:"test-user",email:"user@buildtrack.dev","cognito:groups":["user"]});
console.log("ADMIN_JWT_TOKEN:", `${header}.${admin}.fakesig`);
console.log("USER_JWT_TOKEN: ", `${header}.${user}.fakesig`);
'
```

You'll also need a real `PROJECT_ID` with a `COST#SUMMARY` item — create one via `projects-service`'s own local server (`http://localhost:4001`, see `notes/ProjectService/`) before testing §6/§8 below.

---

## 1. Health Check

```bash
curl --request GET \
  --url 'http://localhost:4002/workers/health'
```
Expect `{"status":"ok"}` / `200` — no token needed.

---

## 2. Create Worker — `POST /workers` (admin only)

```bash
curl --request POST \
  --url 'http://localhost:4002/workers' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "LOCAL-TEST-DELETE-ME",
    "role": "Mason",
    "phone": "+91-9000000000",
    "dailyWage": 900
  }'
```
Copy the `data.id` from the response into `WORKER_ID` for every request below. Expect `201`.

**Same request as a non-admin — expect `403`:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "LOCAL-TEST-DELETE-ME",
    "role": "Mason",
    "phone": "+91-9000000000",
    "dailyWage": 900
  }'
```

**Invalid payload — expect `400`:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "",
    "role": "NotARole",
    "phone": "",
    "dailyWage": -5
  }'
```

---

## 3. List Workers — `GET /workers` (any authenticated user)

```bash
curl --request GET \
  --url 'http://localhost:4002/workers' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

**Filtered to active only:**

```bash
curl --request GET \
  --url 'http://localhost:4002/workers?isActive=true' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

**Filtered to inactive only:**

```bash
curl --request GET \
  --url 'http://localhost:4002/workers?isActive=false' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

---

## 4. Get One Worker — `GET /workers/:id` (any authenticated user)

```bash
curl --request GET \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

**Unknown id — expect `404`:**

```bash
curl --request GET \
  --url 'http://localhost:4002/workers/NO-SUCH-WORKER' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

---

## 5. Update / Deactivate Worker — `PATCH /workers/:id` (admin only)

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

**Same request as a non-admin — expect `403`:**

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

**Deactivate (there is no delete endpoint — see `step9.md`):**

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "isActive": false
  }'
```

**Re-activate:**

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "isActive": true
  }'
```

**Empty body — expect `400`:**

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/WORKER_ID' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{}'
```

**Unknown id — expect `404`:**

```bash
curl --request PATCH \
  --url 'http://localhost:4002/workers/NO-SUCH-WORKER' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

---

## 6. Mark Attendance — `POST /workers/:id/attendance` (any authenticated user)

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```
Expect `201`. The target project's `labourCost` increases by this worker's `dailyWage`.

**Exact same mark again — expect `409`, not a silent double-count:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```

**A different date, present false — expect `201`, no cost added:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-29",
    "present": false
  }'
```

**Nonexistent project — expect `404`:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "NO-SUCH-PROJECT",
    "date": "2026-11-28",
    "present": true
  }'
```

**Nonexistent worker — expect `404`:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/NO-SUCH-WORKER/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```

**Missing `date` — expect `400`:**

```bash
curl --request POST \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "present": true
  }'
```

**Confirm the increment landed (via `projects-service`, if also running locally on `:4001`):**

```bash
curl --request GET \
  --url 'http://localhost:4001/projects/PROJECT_ID/cost-summary' \
  --header 'Authorization: Bearer ADMIN_JWT_TOKEN'
```

---

## 7. One Worker's Attendance History — `GET /workers/:id/attendance`

```bash
curl --request GET \
  --url 'http://localhost:4002/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```

---

## 8. One Project's Attendance / Labour-Cost Breakdown — `GET /workers/attendance/by-project/:projectId`

```bash
curl --request GET \
  --url 'http://localhost:4002/workers/attendance/by-project/PROJECT_ID' \
  --header 'Authorization: Bearer USER_JWT_TOKEN'
```
Response shape: `{ "success": true, "data": { "records": [...], "totalLabourCost": 950 } }`

---

## Cleanup (Terminal Only — Not for Insomnia)

```bash
aws dynamodb delete-item --table-name buildtrack --key '{"PK":{"S":"WORKER#WORKER_ID"},"SK":{"S":"PROFILE"}}'
aws dynamodb delete-item --table-name buildtrack --key '{"PK":{"S":"WORKER#WORKER_ID"},"SK":{"S":"ATTENDANCE#2026-11-28#PROJECT_ID"}}'
aws dynamodb delete-item --table-name buildtrack --key '{"PK":{"S":"WORKER#WORKER_ID"},"SK":{"S":"ATTENDANCE#2026-11-29#PROJECT_ID"}}'
```
(Substitute real `WORKER_ID`/`PROJECT_ID` values.) Also subtract the `950` you added back out of that project's `labourCost`, or just use a disposable `LOCAL-TEST` project for this whole exercise so its `COST#SUMMARY` item doesn't matter.
