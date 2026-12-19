# OnTells Academy — Implementation Readiness Audit

**Branch:** `ontells-implementation-phase-1`  
**Scope:** Review and readiness plan for draft migrations `0001`–`0008` and the existing frontend/backend integration.  
**Status:** Review artifact only. No migration has been applied and no live database, Auth, cron, or production deployment changes are authorised by this document.

## 1. Executive decision

The eight drafts are **not ready to apply to the live Supabase project as a single batch**. The intended data model is sound at a high level, but several drafts need compatibility, data-continuity, access-control, and operational safeguards before staging validation.

The immediate priority is to preserve the current application and legacy data while building the new path alongside it. Do not remove legacy policies, revoke legacy RPC access, stop existing jobs, or switch the frontend to new tables until the replacement paths have passed staging tests.

### Readiness summary

| Draft | Current assessment | Main reason |
|---|---|---|
| 0001 — Security foundation | Blocked / revise | Broad privilege changes could break existing frontend writes before replacement endpoints exist. |
| 0002 — Authentication repair | Revise / verify | Approval model is appropriate; verify trigger continuity, reviewer rules, tenant handling, and timezone use. |
| 0003 — Academic structure | Design compatible; validate | Initial class-to-course mapping appears compatible with current data; staging constraints and rollback remain. |
| 0004 — Batch assignments and enrolments | Blocked / revise | Existing teacher assignments and student enrolments need an explicit, auditable legacy mapping/backfill. |
| 0005 — Timetable and sessions | Blocked / revise | Overlap prevention, schedule-edit semantics, scheduler lag, and organisation timezone need explicit handling. |
| 0006 — Attendance and history | Blocked / revise | Must tolerate scheduler lag, preserve actor attribution, and enforce finalisation/history rules. |
| 0007 — RLS and role access | Blocked / revise | Broad policy replacement requires a complete table/grant/policy and frontend compatibility audit. |
| 0008 — Legacy function hardening | Conditional | Keep legacy paths available until the new path is integrated and verified; preserve PostgreSQL-owned cron execution. |

## 2. Target architecture to preserve

Do not redesign the existing product flow. The agreed structure remains:

**Programme (optional) → Course → Training Batch → Timetable → Class Session → Attendance**

- Courses are catalogue items; batches are delivery groups such as Morning, Afternoon, or Evening.
- Instructors are assigned to batches, not directly to courses. A batch has one active Lead Instructor and may have assistants.
- Instructor account creation is independent of batch assignment.
- Students enrol in batches, with no more than one active batch per student per course at a time.
- Transfers end the prior active enrolment and create a new one; historical enrolments and instructor assignments remain queryable.
- Timetable entries are the source of truth. Shift defaults are not a substitute for an actual timetable.
- Sessions are generated from timetables; users do not manually create ordinary class sessions.
- Attendance remains session-scoped and supports QR scanning, manual lookup, and student self-service check-in/out.
- Attendance must remain quick for learners and staff while reasonably reducing proxy marking.

## 3. Migration dependency and sequencing matrix

The numbering is the intended dependency order, not permission to apply. Each item must pass its gate before the next dependent draft is enabled.

| Draft | Depends on | Preconditions / required gate |
|---|---|---|
| 0001 | Existing live schema and role helpers | Inventory all existing grants, RLS policies, triggers, functions, and frontend write paths. Stage replacement trusted endpoints before restricting direct writes. |
| 0002 | 0001 security foundation; existing Auth trigger and student-number sequence | Verify the live trigger attachment and function contract; test signup, pending state, reviewer approval/rejection, duplicate handling, and rollback in staging. |
| 0003 | 0001; organisation and existing classes | Prove class-to-course mapping is lossless; verify constraints, unique codes, foreign keys, and rerun/rollback behaviour. |
| 0004 | 0003 course structure | Define deterministic mapping for all legacy teacher assignments and student enrolments before app cutover. Validate active uniqueness and transfer history. |
| 0005 | 0004 batches and assignments; organisation timezone | Add overlap protection and explicit timetable-edit rules; test scheduler idempotency, timezone boundaries, and delayed execution. |
| 0006 | 0005 sessions; 0004 active enrolments | Test QR, manual attendance, student check-in/out, corrections, finalisation, and historical absence rules using authenticated identities. |
| 0007 | 0002 approval fields; all preceding tables/functions | Complete table-by-table grants + RLS matrix. Verify tenant isolation and role permissions for every frontend and Edge Function operation before replacing policies. |
| 0008 | New trusted backend paths and tested frontend cutover | Disable or restrict each legacy function only after proving no supported client, scheduled job, or operational process still depends on it. |

**Important:** 0007 must not be treated as a generic final cleanup. It is a security cutover and must be applied only after the exact policy and grant matrix has been tested. 0008 is a retirement step, not a prerequisite for building the replacement paths.

## 4. Existing live-data preservation inventory

The following baseline was observed during the review. These are the known preservation targets; capture a fresh snapshot immediately before any staging or production change.

| Existing object / data | Observed baseline | Required treatment |
|---|---:|---|
| Organisations | 1 OnTells organisation | Preserve its UUID, slug, and timezone. |
| Classes | 29 | Preserve IDs and existing organisation links; map to courses without deleting source rows. |
| Teachers | 3 | Preserve profiles and teacher records. |
| Teacher-class assignments | 3 | Map to batch assignments with traceable source IDs and effective dates. |
| Students | 5 | Preserve student IDs, profile links, and student numbers. |
| Enrolments | 4 active | Map to batch enrolments without losing original start dates or status history. |
| Auth users | 21 at last check | Preserve Auth identities and provider links; do not recreate accounts as a migration shortcut. |
| Auth users without profiles | 4 at last check | Reconcile explicitly; do not silently create privileged or approved profiles. |
| Profiles missing organisation | 13 at last check | Resolve tenant assignment using verified ownership/business rules; do not guess. |
| Student profiles without student rows | 1 at last check | Reconcile with the registration/approval workflow. |
| Student number sequence | Present | Preserve sequence continuity; verify it cannot issue duplicates. |
| Course-code sequence | Present; last observed start value 29 | Preserve continuity and verify next generated code before use. |
| QR token table | Present | Preserve token history and revocation/expiry semantics. |
| Existing student audit trigger | Present | Preserve audit logging and verify it still fires after changes. |
| Existing student-number trigger | Present | Preserve and test sequence behaviour. |
| Auth user-created trigger | Present | Preserve attachment and test the replacement handler. |
| Legacy session cron | Runs every minute | Do not remove, pause, or change during initial migration work. |

### Required baseline capture before staging

- Export schema definitions for every affected table, index, constraint, sequence, trigger, function, policy, and grant.
- Export row counts and stable primary-key inventories for all affected business tables.
- Capture the current cron job definition, owner, schedule, command, and last-run status.
- Capture current Auth trigger/function definitions and current role-helper definitions.
- Record current sequence values and the next values expected after migration.
- Store the baseline securely; do not place secrets, service-role keys, or personal user data in the repository.

## 5. Required corrections by migration

### 0001 — Security foundation

1. Replace any blanket privilege revocation with an explicit per-table grant plan.
2. Identify every current frontend operation that writes directly to Supabase. Each must have a tested replacement path before its grant is removed.
3. Review the existing `current_user_role()` and `current_organisation_id()` SECURITY DEFINER functions. Pin safe search paths and ensure they cannot be used to cross tenant boundaries.
4. Make the migration rerunnable only where safe; fail clearly when an unexpected schema state is found.
5. Include preflight assertions and post-migration privilege checks.

**Gate:** no direct-write restriction until required Edge Functions/RPCs are deployed and exercised in staging.

### 0002 — Authentication repair

1. Confirm the existing `auth.users.on_auth_user_created` trigger remains attached to the intended handler after replacement.
2. Test signup with missing, malformed, and conflicting metadata. Role, organisation, active state, and approval status must be assigned by trusted server logic, never accepted from browser metadata.
3. Confirm all existing profiles remain usable under the legacy-approved default while newly self-registered students enter the pending workflow.
4. Confirm only an active authorised reviewer can approve/reject; an organisation Admin must be tenant-scoped, while any intended Super Admin cross-tenant authority must be explicit and audited.
5. Test duplicate student creation, concurrent review attempts, rejection reason validation, and retry behaviour.
6. Replace the hardcoded `Africa/Lagos` date assumption with the organisation's configured timezone, or document and enforce that this migration is intentionally OnTells-only.
7. Confirm the trusted review operation is callable only from the intended server role and that no service-role secret reaches the browser.

**Gate:** signup, pending state, approval, rejection, and student-record creation pass staging tests without duplicating users or student records.

### 0003 — Academic structure

1. Preserve every existing class ID and source row.
2. Validate the proposed class-to-course mapping against all 29 live classes.
3. Verify organisation-scoped uniqueness, foreign keys, not-null constraints, and sequence continuity.
4. Ensure a failed migration leaves the original classes intact and recoverable.
5. Confirm the frontend can continue displaying existing class/course data during the transition.

**Gate:** before/after row counts and key mappings reconcile exactly.

### 0004 — Batch assignments and enrolments

1. Add a deterministic backfill plan for the 3 existing teacher-class assignments and 4 active enrolments.
2. Define how each legacy class maps to a course and how each legacy assignment/enrolment maps to a batch. Do not invent Morning/Afternoon/Evening placement where no reliable source exists; use an explicit review queue for unresolved mappings.
3. Preserve original IDs or store durable source-reference columns so each new record can be traced to its legacy source.
4. Enforce one active Lead Instructor per batch, while permitting assistants.
5. Enforce one active batch per student per course without blocking a student from taking different courses in parallel.
6. Implement transfers transactionally: end old enrolment and create new enrolment in one transaction, retaining history.
7. Define how inactive instructors, withdrawn students, and archived batches affect access.

**Gate:** every legacy assignment and enrolment is either mapped or explicitly listed as unresolved; no record is silently dropped.

### 0005 — Timetable and sessions

1. Add a database-level constraint or transaction-safe validation that prevents overlapping active timetable rows for the same batch.
2. Define whether timetable edits affect already generated future sessions. Use an explicit regenerate/cancel policy and preserve session history; never silently mutate a session that has attendance.
3. Make session generation idempotent so retries do not create duplicates.
4. Ensure a valid check-in is not rejected solely because the every-minute scheduler has not yet updated a session status.
5. Use the organisation timezone for timetable interpretation and effective dates; store timestamps consistently.
6. Test daylight/timezone boundaries, late scheduler runs, duplicate job execution, and batch deactivation.

**Gate:** repeated scheduler runs produce one correct session per timetable occurrence, and timetable edits have predictable effects.

### 0006 — Attendance and history protection

1. Derive the acting profile from the verified JWT in the trusted backend. Never trust a browser-supplied actor/profile ID.
2. Record both the original attendance marker and the actor responsible for each correction or checkout.
3. Enforce immutable/finalised attendance at the database boundary, with a controlled audited correction path where policy permits.
4. Define the close-out period and finalisation rules consistently; the planned 15-minute close-out must not be bypassable by a client clock.
5. Ensure absence finalisation considers the enrolment that was active for that session date, not only the student's current enrolment.
6. Ensure QR tokens are validated for active state, expiry, revocation, student ownership, and the relevant session/batch context.
7. Keep manual lookup and self-service flows fast while applying the same tenant and session rules.

**Gate:** test QR scan, manual attendance, student self-service, check-in/out, late scheduler, correction, and finalisation paths with real role-separated staging accounts.

### 0007 — RLS and role-based access

1. Do not drop all existing public-schema policies until a complete policy inventory and replacement matrix is approved.
2. For every affected table, document: table grants, RLS enabled/forced state, SELECT/INSERT/UPDATE/DELETE policies, allowed roles, tenant condition, and intended frontend/Edge Function caller.
3. Test role paths separately for Super Admin, organisation Admin, Instructor, Student, and unauthenticated visitor.
4. Ensure legacy class-assignment helpers and new batch-assignment helpers both require active, current, tenant-scoped assignments where appropriate.
5. Ensure student access requires the correct active enrolment and organisation scope.
6. Check helper-function ownership, SECURITY DEFINER status, pinned search_path, and execute grants.
7. Verify policies and SQL grants together; an RLS policy alone does not grant table access.
8. Preserve only the legacy access needed during the staged transition, then remove it in a separate reviewed cutover.

**Gate:** automated negative tests prove users cannot read or mutate another organisation's records or another student's private data.

### 0008 — Legacy function hardening

1. Keep the existing session scheduler and its PostgreSQL-owned cron execution intact during the transition.
2. Inventory every frontend, Edge Function, cron job, and operational process that calls each legacy function.
3. Restrict each legacy function only after its replacement has been deployed and verified.
4. Separate function hardening from function deletion; retain a controlled rollback route until the new workflow is stable.
5. Confirm revoking API-role execution does not inadvertently block the cron owner or other required database-owned processes.

**Gate:** zero supported callers depend on the legacy function, replacement tests pass, and rollback has been rehearsed.

## 6. Frontend and Edge Function integration blockers

The original frontend must remain intact. The current auth work is a partial integration, not proof that the complete student lifecycle is ready.

| Area | Current state | Required before cutover |
|---|---|---|
| Existing UI | Original `App.tsx` is mounted and preserved | Keep existing navigation, visual structure, and established workflows. |
| Email/password auth | Connected in frontend | Test signup, login, logout, expired session, and inactive account. |
| Password recovery | Recovery flow implemented | Complete an end-to-end test with a real recovery email and redirect. |
| Google OAuth | Frontend calls Supabase Google OAuth; user reports provider is enabled | Test real sign-in, redirect allowlist, account linking, and profile creation. Do not repeat credential setup unless a test proves it is missing. |
| Student access gate | Looks up student by `profile_id`; missing student row remains pending | Replace temporary gate with the actual registration/approval experience once migration and RPC are ready. |
| Approval status | Frontend avoids querying the not-yet-live `approval_status` column | Add the field to UI only after the migration is applied and verified in staging. |
| Registration list Edge Function | Code exists; runtime not yet verified | Deploy/test with authenticated Admin and Super Admin; confirm tenant isolation and error handling. |
| Review registration Edge Function | Code exists; calls a not-yet-live RPC | Requires 0002 RPC in staging and end-to-end approval/rejection tests. |
| Registration service | Transport-only service exists; not wired to UI | Connect to the existing UI without replacing its architecture. |
| Admin/instructor provisioning | Not yet complete | Implement a trusted server-side provisioning path; never allow browser role escalation. |
| Academic/batch/timetable/attendance UI | New backend not yet live | Wire only after schema and API contracts are stable and tested. |

### Auth / Edge Function security checks

- Continue validating JWTs server-side; `verify_jwt=false` at the platform gateway is acceptable only because the function itself performs strict JWT validation before any privileged action.
- Ensure CORS uses an explicit origin allowlist and never wildcard origins for credentialed flows.
- Keep service-role credentials exclusively in server-side secrets.
- Derive reviewer/actor identity from the verified token and database profile, not request-body IDs.
- Ensure error responses do not disclose whether another tenant's user or record exists.

## 7. Staging validation plan

Use a separate Supabase staging project with a sanitised copy or carefully constructed fixture data. Do not use production as the first migration test environment.

### Test phases

1. **Baseline:** capture schema, grants, RLS, triggers, functions, cron, sequence values, and row/key counts.
2. **Migration dry run:** apply one draft at a time in dependency order to staging; record duration, notices, warnings, and failures.
3. **Data reconciliation:** compare source and destination IDs, counts, organisation IDs, student numbers, course codes, assignments, and enrolments.
4. **Auth tests:** new student self-registration, pending status, approval, rejection, existing account login, Google login, password recovery, and inactive account denial.
5. **Role/RLS tests:** positive and negative tests for all four operational roles plus unauthenticated access.
6. **Academic workflow:** course, batch, instructor assignment, student enrolment, and transactional transfer.
7. **Timetable/session tests:** overlaps, timezone boundaries, scheduler retries, delayed scheduler, and timetable edits.
8. **Attendance tests:** QR, manual lookup, self-service, check-in/out, late arrival, corrections, finalisation, and historical enrolment.
9. **Frontend regression:** confirm original pages, navigation, existing records, and current auth experience still work.
10. **Rollback rehearsal:** restore staging to baseline and prove recovery of schema, data, cron, and access.

### Minimum acceptance criteria

- No unexplained loss or duplication of existing records.
- Every existing teacher assignment and active enrolment is mapped or explicitly held for manual resolution.
- No cross-tenant data access in positive or negative RLS tests.
- No student can self-assign a role, organisation, approval state, or another student's identity.
- No duplicate sessions from repeated scheduler execution.
- No valid attendance action is blocked solely by scheduler delay.
- Attendance corrections and finalisation are attributable and auditable.
- The original frontend passes regression tests.
- The legacy cron job continues to run as expected.
- All Edge Functions have authenticated end-to-end staging tests.

## 8. Rollback and production hold points

### Rollback principles

- Prefer additive schema changes and compatibility views/functions during transition.
- Do not delete or overwrite legacy records as part of initial backfill.
- Backfill scripts must be transactional, traceable, and safe to rerun or must fail before writing when a partial prior run is detected.
- Keep a tested database backup/PITR recovery plan and export of critical schema definitions.
- Do not assume a reverse SQL migration can safely restore data after users have started writing to the new model.
- If a migration fails, stop the sequence, preserve logs, inspect the exact partial state, and restore or repair staging before proceeding.

### Explicit hold points

**HOLD A — before any migration:** no live application until all eight drafts have been revised, staged, tested, and reviewed.

**HOLD B — before 0001:** replacement backend paths for every restricted frontend write are deployed and verified in staging.

**HOLD C — before 0004:** legacy assignments/enrolments have a complete mapping or a documented unresolved-review queue.

**HOLD D — before 0007:** full table-by-table grants/RLS matrix and tenant-isolation tests pass.

**HOLD E — before 0008:** all legacy callers are identified and replacement paths are proven; cron ownership and execution are verified.

**HOLD F — production:** require a fresh backup, approved maintenance/cutover plan, successful staging rehearsal, and explicit user approval. This audit does not authorise production changes.

## 9. Recommended implementation order from here

1. Keep all eight SQL files in `supabase/drafts/`; do not move them into the active `supabase/migrations/` directory yet.
2. Revise 0001 and 0002 first, including preflight assertions, compatibility, timezone, and rollback behaviour.
3. Finalise 0003 and create the deterministic legacy mapping plan required by 0004.
4. Revise 0004–0006 together as one coherent batch/timetable/attendance workflow.
5. Build the complete grants/RLS matrix and then revise 0007.
6. Revise 0008 as a separately gated legacy-retirement step.
7. Add staging verification SQL and workflow tests for each migration.
8. Only after staging passes, prepare a production execution plan for explicit approval.

## 10. Current project boundary

At the time of this audit, the Supabase project has no applied migration history for these drafts. The live legacy schema and data remain the source of truth. The existing every-minute session cron is active. The frontend auth changes and Edge Function code are present in the implementation branch, but the registration-review RPC and full new academic/attendance workflow are not yet live.

**No live database changes, migration applications, cron modifications, production deployments, or destructive operations were performed as part of this audit.**
