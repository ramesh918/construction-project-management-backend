# Step 2 — Extend `shared/types/worker.types.ts`

---

## What You Are Doing

`shared/types/worker.types.ts` already has `Worker`, `WorkerRole`, `AttendanceRecord`, `CreateWorkerInput`, `MarkAttendanceInput` — these were defined ahead of this build-out and match `promts/tableDetails.md`'s §3.3/§3.4 schema exactly, so none of them need to change. The one gap: there's no `UpdateWorkerInput`, needed for Step 9's `PATCH /workers/:id`. (`project.types.ts` has the equivalent `UpdateProjectInput` — this closes the same gap for `Worker`.)

---

## 2.1 Add `UpdateWorkerInput`

Append to `shared/types/worker.types.ts`:

```typescript
export interface UpdateWorkerInput {
  name?: string;
  role?: WorkerRole;
  phone?: string;
  dailyWage?: number;
  isActive?: boolean;
}
```

All fields optional — Step 9's schema will separately enforce "at least one field required," the same pattern `updateProjectSchema` uses.

`isActive` is included deliberately: per the README's business rule and `promts/tableDetails.md` §3.3 ("No delete — per the business rules, workers are deactivated... never removed, since historical attendance records reference `workerId`"), deactivation is a `PATCH` setting `isActive: false`, not a `DELETE` route. **`workers-service` has no delete endpoint at all** — this is a deliberate omission, not an oversight; don't add one in a later step without revisiting this note.

---

## 2.2 Verify It Compiles

```bash
npm run build
```

from the repo root. This alone should pass even before Step 1's Hono files compile, since `shared/types/` has no dependency on any service's code — but the whole-project `npm run build` won't go fully green until Step 4 closes the gap left by Step 1. If you want an isolated check of just this file, `npx tsc --noEmit shared/types/worker.types.ts` also works.

---

## Checkpoints Before Moving to Step 3

- [ ] `shared/types/worker.types.ts` has a new `UpdateWorkerInput` interface, all fields optional
- [ ] No other types in the file were changed — `Worker`, `WorkerRole`, `AttendanceRecord`, `CreateWorkerInput`, `MarkAttendanceInput` stay exactly as they were
