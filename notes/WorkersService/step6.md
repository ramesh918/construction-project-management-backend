# Step 6 — `schemas/worker.schema.ts`: Zod Validation

---

## What You Are Doing

Three request shapes need validation: create worker, update worker, mark attendance. Same pattern as `projects-service`'s `schemas/project.schema.ts` — one `z.object` per input shape, inferred `type` exported alongside each for route handlers to use.

---

## 6.1 Create `src/schemas/worker.schema.ts`

```typescript
import { z } from 'zod';

const workerRole = z.enum([
  'Mason',
  'Carpenter',
  'Plumber',
  'Electrician',
  'Labourer',
  'Supervisor',
  'Other',
]);

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

export const createWorkerSchema = z.object({
  name: z.string().min(1),
  role: workerRole,
  phone: z.string().min(1),
  dailyWage: z.number().positive(),
});
export type CreateWorkerBody = z.infer<typeof createWorkerSchema>;

export const updateWorkerSchema = z
  .object({
    name: z.string().min(1).optional(),
    role: workerRole.optional(),
    phone: z.string().min(1).optional(),
    dailyWage: z.number().positive().optional(),
    isActive: z.boolean().optional(),
  })
  .refine(body => Object.keys(body).length > 0, { message: 'At least one field is required' });
export type UpdateWorkerBody = z.infer<typeof updateWorkerSchema>;

export const markAttendanceSchema = z.object({
  projectId: z.string().min(1),
  date: isoDate,
  present: z.boolean(),
});
export type MarkAttendanceBody = z.infer<typeof markAttendanceSchema>;
```

`workerRole`'s seven values must stay in sync with `WorkerRole` in `shared/types/worker.types.ts` — if that union ever changes, update both.

`markAttendanceSchema` deliberately does **not** accept `cost` — per the business rule "Labour cost is automatically calculated," it's always server-computed from the worker's `dailyWage` (Step 10), never trusted from the client, same philosophy as `createProjectSchema` never accepting `status`.

---

## 6.2 Verify It Compiles

```bash
npm run build
```

from the repo root. Expected: no TypeScript errors.

---

## Checkpoints Before Moving to Step 7

- [ ] `services/workers-service/src/schemas/worker.schema.ts` created with `createWorkerSchema`, `updateWorkerSchema`, `markAttendanceSchema` and their inferred types
- [ ] `npm run build` (from repo root) passes with no errors
