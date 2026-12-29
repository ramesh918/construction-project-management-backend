# WorkersService — Deployed API Curl Reference (Insomnia-Ready)

Every curl block below is a standalone, pastable command — paste one directly into Insomnia or a terminal, no shell variables or pipes involved. Replace `YOUR_API_ID`, `YOUR_REGION`, `YOUR_JWT_TOKEN`, `WORKER_ID`, `PROJECT_ID` with real values, same placeholder convention as `services/projects-service/curls/*.curl`. Run these only after `npm run deploy` (Step 14 §14.2) has succeeded.

---

## Before You Start (Terminal Only — Not for Insomnia)

Get a real token per `notes/AuthService/step13.md` (one `admin` user, one plain `user`):

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/auth/login' \
  --header 'Content-Type: application/json' \
  --data '{
    "email": "admin@buildtrack.dev",
    "password": "RealPass123!"
  }'
```

Copy `data.accessToken` out of the response — that's your `YOUR_JWT_TOKEN` for the admin-flavored requests below. Repeat with the `user` account's credentials for a second, non-admin token.

You'll also need a real `PROJECT_ID` — create one via `POST /projects` as admin first (see `notes/ProjectService/curl.md`-equivalent or `step16.md` §16.6 there).

---

## 1. Health Check

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/health' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

Expect `{"status":"ok"}` / `200`. Still requires *some* valid token — the custom authorizer gates the whole `/workers` resource — just not an admin one.

---

## 2. Create Worker — `POST /workers` (admin only)

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "Ramesh Kumar",
    "role": "Mason",
    "phone": "+91-9876543210",
    "dailyWage": 900
  }'
```

Use an **admin** token. Copy `data.id` into `WORKER_ID` for every request below. Expect `201`.

**Same request with a non-admin token — expect `403`:**

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "name": "Ramesh Kumar",
    "role": "Mason",
    "phone": "+91-9876543210",
    "dailyWage": 900
  }'
```

---

## 3. List Workers — `GET /workers` (any authenticated user)

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Filtered to active only:**

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers?isActive=true' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

---

## 4. Get One Worker — `GET /workers/:id` (any authenticated user)

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

**Unknown id — expect `404`:**

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/NO-SUCH-WORKER' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

---

## 5. Update / Deactivate Worker — `PATCH /workers/:id` (admin only)

```bash
curl --request PATCH \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

**Same request with a non-admin token — expect `403`:**

```bash
curl --request PATCH \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "dailyWage": 950
  }'
```

**Deactivate (no delete endpoint exists):**

```bash
curl --request PATCH \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "isActive": false
  }'
```

---

## 6. Mark Attendance — `POST /workers/:id/attendance` (any authenticated user)

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```

Expect `201`.

**Same mark again — expect `409`:**

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "PROJECT_ID",
    "date": "2026-11-28",
    "present": true
  }'
```

**Unknown project — expect `404`:**

```bash
curl --request POST \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN' \
  --header 'Content-Type: application/json' \
  --data '{
    "projectId": "NO-SUCH-PROJECT",
    "date": "2026-11-28",
    "present": true
  }'
```

**Confirm the labour cost increment landed on the project:**

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/projects/PROJECT_ID/cost-summary' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

---

## 7. One Worker's Attendance History — `GET /workers/:id/attendance`

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/WORKER_ID/attendance' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

---

## 8. One Project's Attendance / Labour-Cost Breakdown — `GET /workers/attendance/by-project/:projectId`

```bash
curl --request GET \
  --url 'https://5ns51ou29g.execute-api.us-east-1.amazonaws.com/v1/workers/attendance/by-project/PROJECT_ID' \
  --header 'Authorization: Bearer YOUR_JWT_TOKEN'
```

---

## Full Checklist (Mirrors `step12.md`'s Endpoint Summary)

| # | Request                                                          | Expected                    |
| - | ---------------------------------------------------------------- | --------------------------- |
| 1 | `GET /workers/health`                                          | `200`                     |
| 2 | `POST /workers` as user / admin                                | `403` / `201`           |
| 3 | `GET /workers` (+ `?isActive=`)                              | `200`                     |
| 4 | `GET /workers/:id` (real / fake id)                            | `200` / `404`           |
| 5 | `PATCH /workers/:id` as user / admin                           | `403` / `200`           |
| 6 | `POST /workers/:id/attendance` (new / duplicate / bad project) | `201` / `409` / `404` |
| 7 | `GET /workers/:id/attendance`                                  | `200`                     |
| 8 | `GET /workers/attendance/by-project/:projectId`                | `200`                     |
