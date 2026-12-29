# Prompt: Plan the Workers microservice

## Context

Repo root: `/Users/rameshnaidu/MyProjects/aws-cdk-project/construction-project-management-backend`
CDK app: `buildtrack/` (this is the working directory for everything below)

Business context for this module is in the root `README.md`, section **"2. Workers"** and the **Key Business Rules** list — read it before planning anything. The `Projects` microservice (`buildtrack/services/projects-service/`) is already fully implemented and is the reference pattern to copy: Hono app in `src/index.ts`, request handlers in `src/routes/`, zod validation in `src/schemas/`, DynamoDB helpers (`dynamoClient`, `dynamoConfig`, key builders) in `src/lib/dynamo.ts`, shared response/error helpers in `src/lib/response.ts` / `src/lib/errors.ts`, and admin-gating middleware in `src/lib/admin.ts`.

The target service is `buildtrack/services/workers-service/`, currently a stub (`package.json` + `src/index.ts` returning a hardcoded 200). Its domain types already exist at `buildtrack/shared/types/worker.types.ts` (`Worker`, `AttendanceRecord`, `CreateWorkerInput`, `MarkAttendanceInput`) — do not redesign these unless you find a concrete gap.

## One-time repo hygiene (do this first, before planning)

1. Make sure a `CLAUDE.md` exists at the `buildtrack/` root with accurate project guidance (run `/init` if one isn't already present or is stale).
2. Review `buildtrack/.gitignore` and fix it so build output, `node_modules/` (including each `services/*-service/node_modules/`), `cdk.out/`, `.env` files, and editor/OS cruft are all properly ignored — nothing generated or secret should be tracked.

## Your task

Do **not** write or modify any application code, and do not run any commands beyond what's needed for the hygiene step above. Your deliverable is a set of planning documents only.

Produce an ordered sequence of implementation step files, one Markdown file per step, saved into:
`/Users/rameshnaidu/MyProjects/aws-cdk-project/construction-project-management-backend/DevPrompts/`

Naming: `workers-service-step-01-<short-slug>.md`, `workers-service-step-02-<short-slug>.md`, etc., numbered in the order they must be executed.

Each file's entire content must be wrapped in a single `<step>...</step>` block and must contain:
- **Goal** — one or two sentences on what this step accomplishes.
- **Files to create/modify** — exact paths under `buildtrack/services/workers-service/` (and `lib/buildtrack-stack.ts` where CDK wiring is needed).
- **Design decisions** — e.g. the `PK`/`SK` (and `GSI1`/`GSI2`, if needed) scheme for `Worker` and `AttendanceRecord` items in the single-table design, following the pattern in `dynamo.ts`'s `projectKey`/`costSummaryKey`.
- **Business rules to enforce** — pulled from the README (e.g. only Admin creates/edits workers; attendance marking auto-calculates labour cost from `dailyWage`; a User/supervisor can mark attendance but not manage workers).
- **Acceptance check** — how I'll know the step is done correctly (e.g. "worker create endpoint returns 201 and a `PROFILE` item exists with the right keys").

Cover at minimum: CDK wiring for the `/workers` route and its Lambda permissions, the Hono app skeleton + routing, zod schemas for create/update worker and mark-attendance, the DynamoDB key design, CRUD routes for workers, the attendance-marking route (with labour cost calculation), and a route to list/total attendance cost per project. Split further if a step would otherwise touch more than ~2-3 files.

## Constraints

- **Planning only.** Write the step files; do not implement any of the steps yourself. I will execute each step personally, one at a time.
- Keep each step small and independently verifiable — I should be able to stop after any step with a working, type-checked build.
- Follow the conventions already established in `projects-service` (Hono, zod, AWS SDK v3, `uuid`) and the strict TypeScript/ESLint/Prettier rules described in `buildtrack/CLAUDE.md` — call out any deviation explicitly in the relevant step file.
