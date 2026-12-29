# Step 14 — Local Testing, CDK Deploy & End-to-End Verification

---

## What You Are Doing

Same two-layer verification `notes/ProjectService/step16.md` used: fully local first (Step 1's `local.ts` shim against the real deployed table — there's no separate dev table), then fully deployed (through the real API Gateway + custom Lambda authorizer). This service has a mixed-authorization shape to specifically confirm — admin-only on create/update, open on everything else — which `projects-service`'s all-admin service never had to test.

---

## 14.1 Local Testing (Real Table, Simulated Authorizer)

```bash
cd services/workers-service
npm install   # first time only
TABLE_NAME=buildtrack npm run dev
```

(No `BUCKET_NAME` needed — this service never touches S3.) Get `TABLE_NAME` from stack outputs if needed:
```bash
aws cloudformation describe-stacks --stack-name BuildTrackStack --query 'Stacks[0].Outputs' --output table
```

In another terminal, confirm `/health` is public and the admin-only routes fail closed with **no** token, while the open routes still work:

```bash
curl -s -w "\n%{http_code}\n" http://localhost:4002/workers/health
# → {"status":"ok"} / 200

curl -s -w "\n%{http_code}\n" -X POST http://localhost:4002/workers \
  -H "Content-Type: application/json" -d '{"name":"x","role":"Mason","phone":"123","dailyWage":500}'
# → {"success":false,"error":"Admin access required"} / 403 — not 500. If 500, local.ts's
#   buildFakeEvent() shim (Step 1.4) isn't wired up correctly.

curl -s -w "\n%{http_code}\n" http://localhost:4002/workers
# → {"success":true,"data":[]} / 200 — no token needed, this route isn't admin-gated
```

Build two hand-made JWTs the same way `notes/ProjectService/step16.md` did (payload-only, no real signature — safe because `local.ts` never verifies it):

```bash
ADMIN_TOKEN=$(node -e '
const b64url = o => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const header = b64url({alg:"none",typ:"JWT"});
const payload = b64url({sub:"test-admin",email:"admin@buildtrack.dev","cognito:groups":["admin"]});
console.log(`${header}.${payload}.fakesig`);
')

USER_TOKEN=$(node -e '
const b64url = o => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const header = b64url({alg:"none",typ:"JWT"});
const payload = b64url({sub:"test-user",email:"user@buildtrack.dev","cognito:groups":["user"]});
console.log(`${header}.${payload}.fakesig`);
')
```

**Admin-vs-user on the gated routes:**

```bash
# Non-admin creating a worker — expect 403
curl -s -w "\n%{http_code}\n" -X POST http://localhost:4002/workers \
  -H "Authorization: Bearer $USER_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"LOCAL-TEST-DELETE-ME","role":"Mason","phone":"+91-9000000000","dailyWage":900}'

# Admin creating a worker — expect 201, writes a real item to the deployed table
WORKER_ID=$(curl -s -X POST http://localhost:4002/workers \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"LOCAL-TEST-DELETE-ME","role":"Mason","phone":"+91-9000000000","dailyWage":900}' \
  | node -e 'process.stdin.resume();process.stdin.on("data",d=>console.log(JSON.parse(d).data.id))')
echo $WORKER_ID
```

**Non-admin can still list/get/mark attendance** (the whole point of this service's mixed auth):

```bash
curl -s -w "\n%{http_code}\n" http://localhost:4002/workers/$WORKER_ID -H "Authorization: Bearer $USER_TOKEN"
# → 200, even though USER_TOKEN is not in the admin group
```

**Mark attendance against a real test project.** You need a real `PROJECT#<id>/COST#SUMMARY` item to exist first (the transaction's second condition requires it) — either reuse a project you already created while testing `projects-service`, or create one quickly via that service's own local dev server, then:

```bash
PROJECT_ID=<a real project id with a COST#SUMMARY item>

# Expect 201 — attendance recorded, labourCost incremented by 900
curl -s -w "\n%{http_code}\n" -X POST http://localhost:4002/workers/$WORKER_ID/attendance \
  -H "Authorization: Bearer $USER_TOKEN" -H "Content-Type: application/json" \
  -d "{\"projectId\":\"$PROJECT_ID\",\"date\":\"2026-11-27\",\"present\":true}"

# Repeat the exact same call — expect 409, not a silent double-count
curl -s -w "\n%{http_code}\n" -X POST http://localhost:4002/workers/$WORKER_ID/attendance \
  -H "Authorization: Bearer $USER_TOKEN" -H "Content-Type: application/json" \
  -d "{\"projectId\":\"$PROJECT_ID\",\"date\":\"2026-11-27\",\"present\":true}"

# Nonexistent project — expect 404, not 500
curl -s -w "\n%{http_code}\n" -X POST http://localhost:4002/workers/$WORKER_ID/attendance \
  -H "Authorization: Bearer $USER_TOKEN" -H "Content-Type: application/json" \
  -d '{"projectId":"NO-SUCH-PROJECT","date":"2026-11-27","present":true}'

# Confirm the project's cost summary actually moved (via projects-service, if running locally too)
curl -s http://localhost:4001/projects/$PROJECT_ID/cost-summary -H "Authorization: Bearer $ADMIN_TOKEN" | jq '.data.labourCost'

# Both read routes
curl -s http://localhost:4002/workers/$WORKER_ID/attendance -H "Authorization: Bearer $USER_TOKEN" | jq
curl -s http://localhost:4002/workers/attendance/by-project/$PROJECT_ID -H "Authorization: Bearer $USER_TOKEN" | jq
```

> ⚠️ `TABLE_NAME` points at the real deployed table — every write above is a real item. Clean up when done:
> ```bash
> aws dynamodb delete-item --table-name buildtrack --key '{"PK":{"S":"WORKER#'"$WORKER_ID"'"},"SK":{"S":"PROFILE"}}'
> aws dynamodb delete-item --table-name buildtrack --key '{"PK":{"S":"WORKER#'"$WORKER_ID"'"},"SK":{"S":"ATTENDANCE#2026-11-27#'"$PROJECT_ID"'"}}'
> # And manually subtract the 900 you added back out of that project's labourCost, or just use a
> # disposable LOCAL-TEST project for this whole exercise so its COST#SUMMARY item doesn't matter.
> ```

---

## 14.2 Deploy and Verify Against the Real API

```bash
npm run build   # from repo root
npm run synth
npm run diff    # expect only WorkersFn's code-asset change — see Step 13
npm run deploy
```

Then, per `notes/AuthService/step13.md`, log in as a real `admin` and a real `user` account through `/auth/login` (not hand-built tokens — the deployed authorizer verifies real Cognito signatures) and repeat the same admin-vs-user checks against `$API_URL/workers` that 14.1 ran locally: non-admin `403` on `POST /workers`, `200` on `GET /workers`, successful attendance marking, `409` on a repeated mark, `404` on a bogus `projectId`.

---

## Key Concepts (For Reference)

| Concept | What It Means |
|---|---|
| Why non-admin succeeds on most routes here, unlike `projects-service` | This is the one service where that's expected and correct — confirms Step 1's design decision (no global `requireAdmin`) actually took effect, not a bug |
| Hand-built fake JWTs work locally, not against the deployed API | Same caveat as `projects-service`'s Step 16 — `local.ts` only decodes the payload, never verifies the signature |
| Needing a real `COST#SUMMARY` item before testing attendance | `workers-service` never creates projects — it's a hard dependency on `projects-service` already having run its own `POST /projects` at least once for whatever `projectId` you test with |

---

## Checkpoints — Service Complete

- [ ] `npm run dev` confirms `/health` is public, `POST /workers`/`PATCH /workers/:id` return `403` for a non-admin and `201`/`200` for an admin
- [ ] A non-admin successfully lists workers, gets one worker, and marks attendance — confirming the mixed-auth design from Step 1
- [ ] Marking the same worker/project/date twice returns `409`, not a double-counted `labourCost`
- [ ] Marking attendance against a nonexistent `projectId` returns `404`, not `500`
- [ ] The target project's `labourCost` (via `projects-service`'s cost-summary route) visibly increased by the marked worker's `dailyWage`
- [ ] `cdk deploy` succeeds with no unexpected IAM/resource diff (per Step 13)
- [ ] The same admin-vs-user and `409`/`404` checks pass against the real deployed API with real Cognito-issued tokens
