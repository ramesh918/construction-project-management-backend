# Step 13 — CDK Stack Verification (No Change Expected)

---

## What You Are Doing

`projects-service`'s build-out needed a real stack change partway through (`step14.md` there added `bucket.grantDelete(projectsFn)` for the document-delete route). `workers-service` doesn't touch S3 at all, and every permission this service's code (Steps 7–11) actually calls for is **already present** in `lib/buildtrack-stack.ts` from before this build-out started. This step is a verification-only checkpoint — confirm that's really true before moving on, rather than assuming it.

---

## 13.1 Confirm the Lambda Is Already Wired

In `lib/buildtrack-stack.ts`, confirm these lines already exist (they do, as of the current stack — nothing to add):

```typescript
const workersFn = makeLambda('WorkersFn', 'services/workers-service/src/index.ts');
```

```typescript
this.table.grantReadWriteData(workersFn);
```

```typescript
addProtectedRoute('workers', workersFn);
```

That's every permission this service's code needs: `grantReadWriteData` covers `PutItem`/`GetItem`/`ScanCommand`/`UpdateItemCommand`/`QueryCommand`/`TransactWriteItemsCommand` on the table (Steps 7–11), and `addProtectedRoute` puts `/workers` behind the custom `TokenAuthorizer` the same way `/projects` already is. No `bucket.grant*` call exists for `workersFn`, and none is needed — this service never imports an S3 client.

---

## 13.2 Confirm `cdk synth` Reflects This

```bash
npm run synth
```

from the repo root. In the generated template (`cdk.out/BuildTrackStack.template.json`), find `WorkersFnServiceRoleDefaultPolicy` (or search the synthesized output for `WorkersFn`) and confirm its policy statements only reference DynamoDB actions on `BuildTrackTable`/its indexes — no `s3:*` actions, unlike `ProjectsFnServiceRoleDefaultPolicy`, `MaterialsFnServiceRoleDefaultPolicy`, or `ProgressFnServiceRoleDefaultPolicy`.

```bash
npm run diff
```

Expected: a diff showing only `WorkersFn`'s new code bundle (the actual Lambda code asset hash changes now that Steps 1–12 replaced the stub) — **no IAM policy diff, no new resources**. If `npm run diff` shows a permission change you didn't expect, that's a signal one of Steps 5–11 reached for an AWS action beyond what Steps 7–11's code actually calls (e.g., a stray S3 import) — go back and check before deploying.

---

## Checkpoints Before Moving to Step 14

- [ ] `lib/buildtrack-stack.ts` confirmed unchanged for this build-out — `workersFn`'s `makeLambda`, `grantReadWriteData`, and `addProtectedRoute` calls already existed beforehand
- [ ] `npm run synth` succeeds; `WorkersFn`'s IAM policy in the synthesized template has no S3 actions
- [ ] `npm run diff` shows only a code-asset change for `WorkersFn`, no IAM/resource diff
