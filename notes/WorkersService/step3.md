# Step 3 — `lib/response.ts` + `lib/errors.ts`

---

## What You Are Doing

Copy `projects-service`'s response-envelope helper and error class verbatim into `workers-service`. These are tiny, service-local files (every service keeps its own copy — there's no shared `lib/` — see `CLAUDE.md`'s "Each service has its own package.json/node_modules"), so there's no refactor here, just the same two files in a new location.

---

## 3.1 Create `src/lib/errors.ts`

```typescript
export class AppError extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 500,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
```

One deviation from `projects-service`'s version: the status union includes `409`, not just `400 | 401 | 403 | 404 | 500`. Step 10's attendance route throws a `409 Conflict` when attendance has already been marked for a given worker/project/date — a case `projects-service` never has.

---

## 3.2 Create `src/lib/response.ts`

```typescript
import type { Context } from 'hono';
import type { ApiResponse } from '../../../../shared/types';

// API Gateway's CORS preflight config only covers the auto-generated OPTIONS
// mock integration — it never touches the actual Lambda proxy response. Every
// real response has to set this header itself, or the browser blocks the
// frontend from reading it (even on a 200). Set explicitly here, on every
// response, rather than relying on cors() middleware matching an origin.
export function withCors(c: Context): void {
  c.header('Access-Control-Allow-Origin', '*');
}

// 200-range success response wrapped in the shared ApiResponse envelope
export function ok<T>(c: Context, data: T, message?: string, status: 200 | 201 = 200): Response {
  withCors(c);
  const body: ApiResponse<T> = { success: true, data, message };
  return c.json(body, status);
}

// Error response wrapped in the shared ApiResponse envelope
export function fail(
  c: Context,
  error: string,
  status: 400 | 401 | 403 | 404 | 409 | 500 = 400,
): Response {
  withCors(c);
  const body: ApiResponse<never> = { success: false, error };
  return c.json(body, status);
}
```

Same `409` addition as 3.1, so `fail(c, '...', 409)` type-checks.

---

## Key Concepts (For Reference)

| Concept            | What It Means                                                                                                                                                                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Why `409`        | `AttendanceRecord`'s `SK` (`ATTENDANCE#<date>#<projectId>`) is unique per worker/project/date — Step 10 uses `attribute_not_exists(PK)` to reject a duplicate mark with a `409`, rather than silently overwriting a previous day's attendance and double-counting labour cost |
| No shared `lib/` | Each service's `lib/` is an independent copy, intentionally duplicated rather than imported from a common package — matches the single-responsibility-per-Lambda-bundle design (`esbuild`-bundled, AWS SDK excluded per `CLAUDE.md`)                                              |

---

## Checkpoints Before Moving to Step 4

- [ ] `services/workers-service/src/lib/errors.ts` created, `AppError.status` union includes `409`
- [ ] `services/workers-service/src/lib/response.ts` created, `fail()`'s status union includes `409`
