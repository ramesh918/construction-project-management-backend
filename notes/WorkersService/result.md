# WorkersService — Execution Tracker

This file tracks progress through `step1.md`–`step14.md` in this folder. Update the **Status** column as work happens — don't batch updates at the end, since the point of this file is to reflect real, current state (same convention as `notes/ProjectService/result.md`).

**Status values:** `Not Started` · `In Progress` · `Done` · `Blocked`

Source documents this plan is built from: `DevPrompts/workServcie.md` (the ask), `promts/tableDetails.md` §3.3/§3.4 (DynamoDB schema for `Worker`/`AttendanceRecord`, already fully specified before this plan), `shared/types/worker.types.ts`, and `notes/ProjectService/` (the sibling service this plan's structure and code conventions are deliberately copied from, with one structural departure — see Known Gaps / Open Decisions).

---

## Progress

| #  | Step                  | What It Delivers                                                                                                      | Status      | Notes |
| -- | --------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------- | ----- |
| 1  | [step1.md](step1.md)   | Hono app skeleton, Lambda handler, local dev server (port 4002)                                                       | Done        |       |
| 2  | [step2.md](step2.md)   | `shared/types/worker.types.ts` extended: `UpdateWorkerInput`                                                      | Done        |       |
| 3  | [step3.md](step3.md)   | `lib/response.ts`, `lib/errors.ts` (409 added to the status union)                                                | Done        |       |
| 4  | [step4.md](step4.md)   | `lib/lambda-context.ts` + `lib/admin.ts` — `requireAdmin` middleware                                           | Done        |       |
| 5  | [step5.md](step5.md)   | `lib/dynamo.ts` — client, config, key builders (`workerKey`, `attendanceKey`, `costSummaryKey`)              | Done        |       |
| 6  | [step6.md](step6.md)   | Zod schemas: create/update worker, mark attendance                                                                    | Done        |       |
| 7  | [step7.md](step7.md)   | `services/worker.service.ts` (`createWorker`) + thin `POST /workers` route (admin only)                         | Done        |       |
| 8  | [step8.md](step8.md)   | `worker.service.ts` (`listWorkers`/`getWorker`) + thin `GET /workers`, `GET /workers/:id` routes (any user) | Done        |       |
| 9  | [step9.md](step9.md)   | `worker.service.ts` (`updateWorker`) + thin `PATCH /workers/:id` route (admin only)                             | Done        |       |
| 10 | [step10.md](step10.md) | `services/attendance.service.ts` (`markAttendance`) + thin `POST /workers/:id/attendance` route                 | Done        |       |
| 12 | [step12.md](step12.md) | Final route wiring in `index.ts` — no global `requireAdmin`                                                      | Not Started |       |
| 13 | [step13.md](step13.md) | CDK stack verification — confirm no stack change is actually needed                                                  | Not Started |       |
| 14 | [step14.md](step14.md) | Local + deployed end-to-end verification, admin-vs-user + 409/404 checks                                              | Not Started |       |

---

## Known Gaps / Open Decisions (Carried Forward Into the Steps Above)

- **No same-day attendance correction.** Marking the same worker/project/date twice returns `409` rather than overwriting — see `step10.md`. If a supervisor genuinely needs to fix a mis-marked day, there's currently no endpoint for it; revisit if this comes up in practice.
- **No `DELETE /workers/:id`.** Workers are deactivated (`PATCH { isActive: false }`), never deleted, since `AttendanceRecord` rows reference `workerId` by value — see `step2.md`/`step9.md`.
- **Mixed authorization is per-route, not global** (`requireAdmin` applied individually in `step7.md`/`step9.md`), unlike `projects-service`'s single `app.use('*', requireAdmin)`. This is a deliberate structural departure from the `ProjectService` template, driven by the README's business rules (`workers-service` isn't admin-only end-to-end) — not an inconsistency to "fix" later.
- **No pagination on `GET /workers`**, unlike `projects-service`'s `GET /projects`. Per `promts/tableDetails.md` §3.3, the worker registry is expected to stay small; revisit only if that stops being true.
- **Attendance read routes aren't admin-gated.** A site supervisor can see another project's attendance via `GET /workers/attendance/by-project/:projectId` if they know the `projectId`. No business rule in the README restricts this explicitly; flagged here as a judgment call, not a verified requirement.
- **`totalLabourCost` in the by-project attendance response is computed independently** from `ProjectCostSummary.labourCost` (which `projects-service` owns) — see `step11.md`. The two numbers should always agree in practice; this route doesn't rely on that assumption.
- **Steps 7–11 use a `routes/` + `services/` split**, unlike `projects-service`'s routes-call-DynamoDB-directly style. Routes (`src/routes/*.ts`) only parse/validate requests and shape responses; all DynamoDB calls and business logic live in `src/services/*.ts` (`worker.service.ts`, `attendance.service.ts`). Service functions take/return plain data — never a Hono `Context` — and signal "not found" either by returning `null` (plain reads) or throwing `AppError` (write-time condition failures); routes never need their own `try/catch` for that. This was a deliberate request to change the original single-file-per-route draft, not something `projects-service` itself does — don't backport it there without being asked.

---

## How to Use This File

1. Before starting a step, flip its Status to `In Progress`.
2. When a step's Checkpoints (bottom of each `stepN.md`) are all checked off, flip Status to `Done` and add the date to Notes.
3. If a step can't be completed as written (missing prerequisite, a design decision needs revisiting), flip to `Blocked` and note why — don't skip silently.
4. Once all 14 rows are `Done`, `workers-service`'s stub handler (`export const handler = async () => ({ statusCode: 200, body: "ok" })`, per the root `CLAUDE.md`) has been fully replaced with real business logic, matching how `notes/ProjectService/` walked `projects-service` through the same process.
