# Step 1 — Hono App Skeleton, Lambda Handler & Local Dev Server

---

## What You Are Doing

Replace the `workers-service` stub handler with a real [Hono](https://hono.dev) app, the same shape `projects-service` uses (see `notes/ProjectService/step1.md`). One deliberate difference from `projects-service`: that service gates **every** route admin-only with `app.use('*', requireAdmin)` (Step 15 there); `workers-service` does not, because per the root `README.md`'s business rules, worker *creation/editing* is admin-only but *listing workers* and *marking attendance* are not — a site supervisor needs both to do their job. So this skeleton stays unguarded; `requireAdmin` gets applied per-route, starting in Step 7.

> ⚠️ Run all commands from inside the `buildtrack` project folder unless a step says to `cd` into `services/workers-service`.

This is the foundation step — every later step adds a route or lib module onto the app created here.

---

## 1.1 Confirm Existing Dependencies

`services/workers-service/package.json` already has everything needed:

```json
"dependencies": {
  "hono": "^4.0.0",
  "@aws-sdk/client-dynamodb": "^3.0.0",
  "@aws-sdk/util-dynamodb": "^3.0.0",
  "uuid": "^9.0.0",
  "zod": "^3.0.0"
},
"devDependencies": {
  "typescript": "^5.0.0",
  "@types/node": "^20.0.0",
  "@types/uuid": "^9.0.0",
  "ts-node": "^10.0.0"
}
```

Unlike `projects-service`, there's no `@aws-sdk/client-s3`/`@aws-sdk/s3-request-presigner` — workers-service never touches S3 (see `CLAUDE.md`'s services table: no S3 access listed for `/workers`). No new packages are required for this step, but `@hono/node-server` is **missing** and needed for 1.4 — add it:

```bash
cd services/workers-service
npm install @hono/node-server
cd ../..
```

---

## 1.2 Add the `dev` Script

`package.json`'s `scripts` block is missing `dev`. Add it alongside the existing `build`/`start`:

```json
"scripts": {
  "build": "tsc --noEmit",
  "start": "ts-node src/index.ts",
  "dev": "ts-node src/local.ts"
}
```

---

## 1.3 Replace the Stub Handler

Current stub in `services/workers-service/src/index.ts`:

```typescript
export const handler = async () => ({ statusCode: 200, body: "ok" });
```

Replace the entire file with:

```typescript
import { Hono } from 'hono';
import { handle } from 'hono/aws-lambda';
import type { AppBindings } from './lib/lambda-context';

const app: Hono<AppBindings> = new Hono<AppBindings>().basePath('/workers');

// Temporary sanity-check route — replaced with the full route wiring in Step 12
app.get('/health', c => c.json({ status: 'ok' }));

export const handler = handle(app);
export default app;
```

Note the app is typed `Hono<AppBindings>` from the start (not plain `Hono`, like `projects-service`'s index.ts was at this same step) — `./lib/lambda-context` doesn't exist yet (created in Step 4), so this file won't compile until then. That's expected; Step 4's checkpoint is where this file is first verified.

`AppBindings` is needed here (and not deferred, as it is in `projects-service`) because the attendance route in Step 10 reads `c.env.event.requestContext.authorizer` directly (to stamp `markedBy`), not just the `requireAdmin` middleware — so the top-level app and every sub-router need the same typed `Env` from the start.

---

## 1.4 Create `src/local.ts`

For running the service outside Lambda during development (`npm run dev`). Copy `projects-service`'s `local.ts` pattern exactly (it decodes the incoming JWT locally — no signature verification, since this file never runs in Lambda — and reconstructs `event.requestContext.authorizer` the same way the real custom Lambda authorizer would populate it):

```typescript
import { serve } from '@hono/node-server';
import app from './index';
import type { LambdaProxyEvent } from './lib/lambda-context';

const port = Number(process.env.PORT ?? 4002);

// DEV ONLY — there's no API Gateway/Lambda authorizer locally to decode the Cognito
// token and forward its context via event.requestContext.authorizer (what requireAdmin
// and the attendance route read in Lambda). This decodes the JWT payload straight from
// the Authorization header — no signature verification, since this code path never
// runs in Lambda — purely so those reads see the same shape locally that they would in
// production.
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const payloadSegment = token.split('.')[1];
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf-8'));
  } catch {
    return null;
  }
}

function buildFakeEvent(req: Request): LambdaProxyEvent {
  const header = req.headers.get('Authorization');
  const token = header?.replace(/^Bearer\s+/i, '').trim() ?? null;
  const payload = token ? decodeJwtPayload(token) : null;

  if (!payload) {
    return { requestContext: {} };
  }

  const groups = payload['cognito:groups'];
  return {
    requestContext: {
      authorizer: {
        sub: (payload.sub as string) ?? '',
        email: payload.email as string | undefined,
        groups: Array.isArray(groups) ? groups.join(',') : (groups as string | undefined),
      },
    },
  };
}

serve(
  {
    fetch: (req: Request) => app.fetch(req, { event: buildFakeEvent(req) }),
    port,
  },
  info => {
    console.log(`workers-service listening on http://localhost:${info.port}`);
  },
);
```

Port `4002` — `auth-service` uses `4000`, `projects-service` uses `4001`, so this runs side-by-side with both.

> ℹ️ **Still needed:** this reads `TABLE_NAME` from `lib/dynamo.ts` (Step 5), which Lambda gets from `sharedEnv` in `lib/buildtrack-stack.ts` but plain `npm run dev` does not. Step 14 covers setting this to point local dev at the real deployed table.

---

## 1.5 Verify It Compiles

This step alone will **not** compile yet — `index.ts` and `local.ts` both import `./lib/lambda-context`, which doesn't exist until Step 4. That's fine; don't chase this error now. Once Step 4 is done, come back and run:

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Key Concepts (For Reference)

| Concept                              | What It Means                                                                                                                                                           |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.basePath('/workers')`            | Every route registered on `app` is automatically prefixed with `/workers`, matching the full path API Gateway's `addProxy` resource forwards                      |
| No global `requireAdmin`           | Unlike `projects-service`, this service's routes have mixed authorization — `requireAdmin` is applied per-route starting Step 7, not once on `app.use('*', ...)` |
| `Hono<AppBindings>` from the start | Needed because Step 10's attendance route reads identity (`sub`) off `c.env.event`, not just the admin-check middleware                                             |
| Port `4002`                        | Keeps `npm run dev` runnable alongside `auth-service` (`4000`) and `projects-service` (`4001`) without a port clash                                           |

---

## Checkpoints Before Moving to Step 2

- [ ] `services/workers-service/package.json` has `@hono/node-server` added and a `"dev": "ts-node src/local.ts"` script
- [ ] `services/workers-service/src/index.ts` rewritten as a Hono app with `basePath('/workers')`, temporary `GET /health`, `export const handler = handle(app)`, `export default app`
- [ ] `services/workers-service/src/local.ts` created with the JWT-decoding shim on port `4002`
- [ ] (Deferred until Step 4) `npm run build` passes with no errors
