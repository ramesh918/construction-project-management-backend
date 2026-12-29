# Step 4 — `lib/lambda-context.ts` + `lib/admin.ts`

---

## What You Are Doing

Copy `projects-service`'s authorizer-context types and `requireAdmin` middleware verbatim. This closes the gap Step 1 left open (`./lib/lambda-context` didn't exist yet) — `npm run build` should go fully green after this step.

Recall from the stack (`lib/buildtrack-stack.ts`): auth is enforced by a **custom Lambda `TokenAuthorizer`** (`authorizerFn`, in `services/auth-service/src/authorizer.ts`), not API Gateway's native Cognito authorizer. It verifies the JWT and returns a flat `context: { sub, email, groups }` (comma-separated group names) — that's the shape every protected Lambda, including this one, receives in `event.requestContext.authorizer`.

---

## 4.1 Create `src/lib/lambda-context.ts`

```typescript
export interface AuthorizerContext {
  sub: string;
  email?: string;
  groups?: string; // comma-separated when a user is in more than one group
}

export interface LambdaProxyEvent {
  requestContext: {
    authorizer?: AuthorizerContext;
  };
}

export type AppBindings = { Bindings: { event: LambdaProxyEvent } };
```

Identical to `projects-service`'s version — this type shape is a property of the authorizer, not of any one service, so there's nothing to adapt.

---

## 4.2 Create `src/lib/admin.ts`

```typescript
import type { Context, Next } from 'hono';
import type { AppBindings } from './lambda-context';
import { fail } from './response';

export async function requireAdmin(c: Context<AppBindings>, next: Next): Promise<Response | void> {
  const authorizerContext = c.env?.event?.requestContext?.authorizer;
  const raw = authorizerContext?.groups ?? '';

  const groups = raw
    .split(',')
    .map(g => g.trim())
    .filter(Boolean);

  if (!groups.includes('admin')) {
    return fail(c, 'Admin access required', 403);
  }

  await next();
}
```

Identical logic to `projects-service`'s `requireAdmin`. The difference in this service is **where it's used** — see Steps 7 and 9: applied per-route (`workersRoute.post('/', requireAdmin, async c => ...)`), not once globally in `index.ts`.

---

## 4.3 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors — this closes out Step 1's deferred checkpoint too.

```bash
npm run synth
```

No stack changes are needed yet (Step 13 covers confirming the existing CDK wiring is already sufficient). `cdk synth` should succeed unchanged.

---

## Common Errors & Fixes

| Error | Cause | Fix |
|---|---|---|
| `Cannot find module './lib/lambda-context'` | Step 1's `index.ts`/`local.ts` were written before this file existed | Confirm `src/lib/lambda-context.ts` exists exactly as in 4.1 |
| `TS2742: The inferred type of 'app' cannot be named ...` | Same cross-package-`hono` issue `projects-service` hit in its own Step 1/3 — two services each have their own `node_modules/hono`, and root `tsconfig.json` has `declaration: true` | Already avoided here since Step 1 annotated `const app: Hono<AppBindings>` explicitly up front — if you see this anyway, check that annotation wasn't dropped |

---

## Checkpoints Before Moving to Step 5

- [ ] `services/workers-service/src/lib/lambda-context.ts` created
- [ ] `services/workers-service/src/lib/admin.ts` created, exporting `requireAdmin`
- [ ] `npm run build` (from repo root) passes with no errors
- [ ] `npm run synth` (from repo root) still succeeds
