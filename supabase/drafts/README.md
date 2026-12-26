# OnTells backend implementation drafts

This branch is an implementation workspace, not a production deployment.

## Fresh-project migration track

The new empty Supabase project `knnyitasoeenacazwiqx` has its own migration track:

- `NEW_PROJECT_ARCHITECTURE.md` — approved direction for the clean schema.
- `0001_fresh_project_foundation.sql` — first foundation draft for the clean project.
- `0001_fresh_project_foundation_verification.sql` — read-only checks for that draft.
- `0002_student_registration.sql` — student identity creation, atomic student numbering, review history, and Admin/Super Admin approval/rejection (applied to the OnTels Academy project).
- `0002_student_registration_verification.sql` — read-only checks for Draft 0002.
- `0003_academic_catalogue.sql` — programmes, academic periods, courses, configurable shifts, batches and normalized registration-course selections (draft only).
- `0003_academic_catalogue_verification.sql` — read-only checks for Draft 0003.
- `0004_assignments_enrolments.sql` — instructor assignments, student enrolment history, batch transfers, and instructor-scoped approval (draft only).
- `0004_assignments_enrolments_verification.sql` — read-only checks for Draft 0004.
- `0005_timetable_sessions.sql` — weekly and one-time timetables, timezone-aware sessions, publishing/pausing and automatic session state transitions (draft only).
- `0005_timetable_sessions_verification.sql` — read-only checks for Draft 0005.\n- `0006_attendance.sql` — attendance records, hashed/revocable QR credentials, student self check-in, staff QR/manual marking, optional checkout, staff corrections, finalisation and audit (draft only).\n- `0006_attendance_verification.sql` — read-only checks for Draft 0006.
- `0007_security_policies.sql` — consolidates role-scoped read policies, fixes cross-student enrolment visibility, adds staff roster visibility within assigned batches, and hardens browser table/function privileges (draft only).
- `0007_security_policies_verification.sql` — read-only checks for Draft 0007.
- `0008_operations.sql` — staff invitation records, absence notification queue, device registrations, certificates, append-only admin audit logs and private profile-photo Storage policies (draft only).
- `0008_operations_verification.sql` — read-only checks for Draft 0008.

Migrations 0001–0012 have now been applied to the new OnTels Academy Supabase project. The migration history was checked after each application. Migration 0008 required a Storage policy syntax correction before it applied; Migration 0006's duplicate constraint was removed before application. Draft 0008 keeps invitation/audit records server-only, queues absence emails for trusted delivery, stores no biometrics or push secrets, and uses private Storage for profile photos and generated documents. The profile-photo bucket and the private ID-card/certificate buckets must be provisioned separately through Supabase Storage. Draft 0007 does not add browser-side table writes; authenticated users receive SELECT only, while trusted mutations remain in explicitly granted private RPCs/Edge Functions. QR token rows remain inaccessible to browser roles. The older numbered files `0001_security_foundation.sql` through `0008_legacy_function_hardening.sql` were designed around the old populated schema and must not be applied to the new empty project. They are retained only as historical reference material. Do not apply either migration track to the protected old production project.

The fresh foundation draft creates the organisation, profile and registration-intake tables; installs the student-only Auth signup trigger; and enables self-read RLS with no browser-side writes. Draft 0002 adds a student identity only when a registration is approved, assigns an atomic `ONT-YY-NNN` number, and records every review decision. In this migration Admins can review only their own organisation; Super Admins can review across organisations. Draft 0004 adds instructor review only when the instructor has an active assignment to a batch for one of the student's selected courses. No staff account is created by either migration.

## Database migration drafts

The following ordered legacy drafts are retained as historical reference only; do not apply them to the clean project:

| Draft | Purpose |
|---|---|
| 0001 | Security foundation: revoke anonymous access and direct client writes while retaining existing RLS policies |
| 0002 | Self-registration, pending approval, profile security guard and atomic approval/rejection |
| 0003 | Courses, Morning/Afternoon/Evening shifts and training batches |
| 0004 | Batch instructor assignments and student batch enrolments |
| 0005 | Batch timetable and automatically generated sessions |
| 0006 | Batch attendance, QR/manual/self check-in/out, absence finalisation and audit history |
| 0007 | Organisation-scoped role-based RLS policies |
| 0008 | Legacy function search-path and execution hardening |

Each migration has a corresponding read-only verification SQL draft. Emergency rollback for 0001 is included; 0002 is forward-only with a non-destructive registration pause script in the original review package.

## Product rules encoded in the drafts

- Student accounts self-register and begin as pending.
- Existing profiles default to approved; no orphan accounts or incomplete student/teacher records are automatically repaired.
- Existing legacy classes, enrolments, teacher assignments, timetable, sessions and attendance remain intact.
- No existing student or instructor is automatically assigned to a new batch.
- A student can have one active batch per course and can take different courses at the same time.
- A batch has one active lead instructor and may have assistants.
- Published weekly and one-time timetable entries generate dated sessions idempotently. A trusted scheduler must extend the rolling session window and refresh session states at least once per minute; Draft 0005 does not enable a scheduler.
- Sessions open at start, close at end and finalise after the configured 15-minute close-out.
- Attendance supports student self-service, staff QR scanning and manual lookup.
- Attendance and audit history are protected from cascading deletion.
- Authenticated clients receive read access only through RLS; privileged writes go through trusted backend workflows.

## Edge Functions and frontend service

- `supabase/functions/list-student-registrations`: authenticated Admin/Super Admin pending-registration queue.
- `supabase/functions/review-student-registration`: authenticated review endpoint; reviewer identity is derived from the verified session.
- Shared authorization and HTTP/CORS helpers are in `supabase/functions/_shared/`.
- `src/services/studentRegistrationService.ts` is a transport-only client. It is not yet wired into the demo UI.

## Current safety and validation gates

1. The SQL files are in `supabase/drafts/`, not `supabase/migrations/`. The local Supabase CLI is not installed in this environment, so migration files have not been generated with `supabase migration new`.
2. The existing project has no migration-history table in the last read-only audit. Migration tracking must be established and verified before schema deployment.
3. None of the migrations has been executed against a staging PostgreSQL clone. They remain review drafts.
4. The current database has legacy data-quality issues (missing organisation IDs on some profiles and orphan Auth accounts). These are deliberately not repaired by migrations.
5. Deno runtime checks and endpoint tests remain pending. The functions use `@supabase/server@1.9.2`, and authenticated endpoints retain gateway JWT verification.
6. Configure `CORS_ALLOWED_ORIGINS` with exact production web origins. Store server credentials only as Supabase Edge Function secrets.
7. The frontend is still a demo using local state; real Supabase Auth and backend data integration remain to be implemented. The TypeScript frontend project excludes `supabase/functions/` because those files run in Deno and are not part of the Vite browser bundle.
9. There is currently no committed npm lockfile; generate and commit one using the project's chosen package manager before relying on reproducible CI builds.
8. Do not run `supabase db push`, apply migrations, deploy Edge Functions, or alter production until backups, staging tests and security review pass and the user approves the production operation.

## Next implementation work

- Static review and staging validation of fresh-project drafts 0001–0008, including role/tenant tests, invitation expiry/email matching, notification retries, storage ownership, certificate access, audit immutability, profile roster visibility, QR expiry/revocation, duplicate check-in, corrections, checkout and automatic finalisation.
- Add trusted Edge Functions for invitation create/accept/revoke, absence email delivery, device registration/revocation, profile-photo signed access, ID-card generation and certificate issue/revocation. Add backend endpoints for courses, batches, instructor assignments, enrolments, timetables and attendance.
- Connect the React/Capacitor application to Supabase Auth and those endpoints.
- Replace demo-only role switching and local state with authenticated server data.
- Add tests for every role, tenant boundary, attendance path and historical transfer.
- Deploy a preview only after build and integration checks pass.


## Draft Migration 0009 — Public RPC boundary and certificate integrity

Files:
- `0009_rpc_boundary_and_certificate_integrity.sql`
- `0009_rpc_boundary_and_certificate_integrity_verification.sql`

Adds a narrow set of `public` PostgREST RPC wrappers for authenticated workflows while keeping the underlying SECURITY DEFINER implementations in the non-exposed `private` schema. The wrappers do not accept actor IDs or roles; authorisation remains in the private functions and uses the caller's `auth.uid()`.

Also adds a composite foreign key so a certificate's batch and course must match the same training batch in the same organisation.

Applied to OnTels Academy. The verification file confirmed the composite FK and private-schema API boundary.

## Draft Migration 0010 — Organisation timezone for registration review

Files:
- `0010_registration_organisation_timezone.sql`
- `0010_registration_organisation_timezone_verification.sql`

Replaces the registration-review function from Draft 0004 using `CREATE OR REPLACE FUNCTION`. Instructor assignment-date eligibility, instructor assignment dates, student enrolment dates, admission dates and the generated student admission-year segment now use the timezone configured on the relevant organisation. Date-column defaults that could not safely infer an organisation timezone are removed; trusted workflows must supply the local date explicitly.

Applied to OnTels Academy after Draft 0009. The verification query confirmed organisation-local date defaults were removed.

## Draft Migration 0011 — Private function privilege hardening

Files:
- `0011_private_function_privileges.sql`
- `0011_private_function_privileges_verification.sql`

Removes direct `authenticated` execution from the 13 privileged private business functions introduced in Drafts 0002–0006. The public wrappers from Draft 0009 remain the signed-in app entry points; the underlying private implementations are granted to `service_role` only. RLS helper functions remain separately granted where policies need them.

Applied to OnTels Academy. Verification confirmed the 13 private business functions are not directly executable by authenticated users and remain available to service_role.


## Applied Migration 0012 — RPC permission hardening

Files:
- `0012_rpc_permission_hardening.sql`
- `0012_rpc_permission_hardening_verification.sql`

Applied to OnTels Academy. Fixes four actor-role checks that could evaluate to SQL NULL for an authenticated account without an active profile: student enrolment, student QR issue, student QR revocation and attendance self-checkout. The migration now rejects missing/inactive profiles explicitly and reasserts private-function grants. Verification passed for all four function guards and confirmed authenticated/anon cannot execute the private implementations.

A live database negative test also passed: all four functions rejected a signed-in test subject with no active profile using the expected permission-denied response. No real student, staff or attendance records were created by this test.

The Supabase linter still reports 13 SECURITY DEFINER warnings on the public RPC wrappers. These wrappers are the intended authenticated API boundary; each has an empty search_path, rejects anon execution, and delegates to a private implementation that checks the authenticated actor. Keep these warnings under review rather than disabling the linter.
