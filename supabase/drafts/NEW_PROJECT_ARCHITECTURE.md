# OnTels Academy — Fresh Supabase Project Architecture

**Target project:** `knnyitasoeenacazwiqx` (new, empty project)  
**Application branch:** `ontells-implementation-phase-1`  
**Status:** Migrations 0001–0012 are applied to the new OnTels Academy Supabase project. Operational services and frontend integration remain incomplete.

## 1. Non-negotiable project boundary

- Build the new application database from an empty schema.
- Do not use the old `N-Tels` production database as a schema baseline.
- Do not copy, update, delete, or migrate old production records.
- Do not change production Vercel environment variables.
- Use the new Supabase project only for the Preview environment until end-to-end tests pass.
- Never expose the Supabase service-role key in browser code or Vercel client-side variables.

The executable clean-project migration track is stored in `supabase/drafts/0001` onward. Migrations 0001–0012 were applied in order to project `knnyitasoeenacazwiqx`. The older files named `0001_security_foundation.sql` through `0008_legacy_function_hardening.sql` belong to the legacy schema track and must not be applied to this new project.

## 2. Product model

The operating flow is:

**Student self-registration → review/approval → programme/course enrolment → training batch → timetable → class session → attendance → reports/certificate eligibility.**

Programmes are optional catalogue groupings. Courses are the units learners select. Training batches are delivery groups (Morning, Afternoon, Evening or other Admin-configured names). A timetable entry belongs to a batch and generates dated class sessions.

## 3. Core tables proposed

### Identity, organisation and access

- `organisations`: academy identity, slug, timezone (default `Africa/Lagos`), active state and contact settings.
- `profiles`: one row per Supabase Auth user; canonical role (`super_admin`, `admin`, `instructor`, `student`), organisation scope, full name, email, phone, avatar and active state.
- `student_profiles`: student-specific identity, generated student number, admission date and status. Created only after approval.
- `instructor_profiles`: staff number, department and employment/status metadata.
- `account_invitations`: trusted invitation lifecycle for Admin-created Instructor accounts and Super Admin-created Admin accounts. Invitation acceptance must be verified server-side; user-editable metadata must never grant a role.
- `platform_settings`: tightly scoped platform-level settings managed by Super Admin.

Super Admin is platform-scoped and may override organisation workflows. Admin and Instructor accounts are organisation-scoped. Students can only access their own approved student data.

### Student registration and academic catalogue

- `student_registrations`: pending/reviewed registration state, selected programme, contact fields and reviewer decision metadata. Keep registration history even after a student profile is created.
- `student_registration_courses`: selected course rows for each registration; do not store course selections as a comma-separated string.
- `programmes`: optional programme catalogue.
- `academic_periods`: named academic/training periods with start/end dates and active state.
- `courses`: course code, title, description, optional programme association, period association and active state.
- `training_shifts`: configurable display name, sort order and optional suggested time window. Actual timetable times remain authoritative.
- `training_batches`: course + period + shift + batch label, capacity and active state.
- `batch_instructors`: instructor assignments with role (lead/assistant), effective dates and active state. A batch has at most one active lead instructor; instructors may have overlapping timetable assignments if the academy permits them.
- `batch_enrolments`: student-to-batch history with effective dates and status. Enforce no more than one active batch for the same student/course at a time, while allowing different courses concurrently.

A student may be enrolled in multiple courses. A transfer closes the previous enrolment and creates a new one; never overwrite historical enrolment rows.

### Timetable and attendance

- `batch_timetable`: recurring weekly or one-time schedule, start/end time, effective date range, room, publication state and timezone-aware scheduling rules.
- `batch_sessions`: one dated occurrence per timetable entry; status, actual open/close timestamps and finalisation deadline.
- `attendance_records`: one student/session record with check-in/out times, attendance state, method, marking actor and finalisation metadata.
- `attendance_audit_logs`: append-only record of attendance creation, changes, overrides and finalisation, including actor and reason.
- `qr_tokens`: short-lived session QR and revocable student identity QR credentials. Store SHA-256 hashes only; return the opaque raw token only at issuance and never expose token rows to browser clients.
- `absence_notifications`: queued notification status and delivery attempts. Email delivery is performed server-side.

Attendance methods: student self-check-in using an open session QR, staff scanning a student's revocable ID QR, and staff manual lookup. Checkout is optional. Staff corrections require a reason and are allowed only before finalisation; students cannot request attendance corrections. Instructors can act only on actively assigned batches, Admins only in their organisation, and Super Admin can override. The database verifies actor, active enrolment, session window and permission before accepting a mark. At the session close-out deadline, a trusted scheduler auto-checks out checked-in learners, creates absent rows for active enrolments without a check-in, finalises attendance and writes system audit entries.

### Supporting records

- `device_registrations`: optional trusted device metadata and revocation status; do not collect biometrics.
- `certificates`: award/eligibility records tied to defined criteria and verified attendance/course completion.
- `audit_logs`: security-sensitive administrative actions (role invitations, approvals, course/batch changes, overrides).
- Supabase Storage buckets for profile photos and generated ID/certificate files, with private-by-default policies and signed access where appropriate.

## 4. Role and permission rules

| Action | Super Admin | Admin | Instructor | Student |
|---|---|---|---|---|
| Create Admin invitation | Yes | No | No | No |
| Create Instructor invitation | Yes | Yes | No | No |
| Review student registration | All | Own organisation | Only assigned batch/course scope | No |
| Override review/attendance | Yes | Within organisation policy | No institution-wide override | No |
| Manage academic catalogue | Platform-wide | Own organisation | No | No |
| Manage batches and assignments | Platform-wide | Own organisation | Assigned batches only, where allowed | No |
| Publish timetable | Override | Own organisation | Assigned batches only | No |
| Mark attendance | Override | Own organisation | Assigned sessions | Self check-in/out only |
| View own timetable/history/ID | As needed | As needed | Own | Own |

All permissions must be enforced in trusted Edge Functions/RPCs and RLS—not merely hidden in the React interface. The backend derives actor identity from the verified Supabase JWT. It must never trust a client-supplied actor ID, role, organisation ID or approval state.

## 5. Identifier rules

- Student number: `ONT-YY-NNN`, generated atomically at approval (e.g. `ONT-26-001`).
- Instructor/staff number: `STF-YY-NNN`, generated through a separate sequence.
- Admin and Super Admin do not receive student/staff digital ID cards.
- Student and Instructor ID cards show the N-Tels issuer identity, not “Issued by NTrack”.
- ID cards include the verified profile photo and a QR credential that can be revoked/rotated. QR content must not expose private profile fields.

## 6. Fresh migration sequence (to be authored, reviewed and tested)

1. **0001_foundation** — extensions, organisation seed/configuration, profile and role model, safe Auth signup trigger, sequences, timestamp helpers and baseline grants.
2. **0002_student_registration** — student identity, atomic student-number generation, append-only review history, and Admin/Super Admin approval/rejection. Instructor review is deferred until assignments exist.
3. **0003_academic_catalogue** — organisation-scoped programmes, academic periods, courses, configurable Morning/Afternoon/Evening shifts, training batches, and normalized registration-to-course links.
4. **0004_assignments_enrolments** — organisation-scoped lead/assistant instructor assignments, student enrolment history, atomic batch transfers, and instructor-scoped registration review.
5. **0005_timetable_sessions** — weekly/one-time batch timetables, timezone-aware dated sessions, idempotent rolling generation, and automatic open/close/finalise transitions.
6. **0006_attendance** — attendance records, hashed/revocable QR credentials, self/staff/manual check-in, optional checkout, staff-only corrections, finalisation and append-only audit.
7. **0007_security_policies** — consolidates per-table RLS/grants, tenant isolation, staff roster visibility and role-scoped reads; trusted writes only.
8. **0008_operations** — invitation records, absence notification queue, device registrations, certificates, append-only audit logs and private profile-photo Storage policies.

Each migration will include a preflight, transaction-safe DDL where supported, verification SQL, and documented rollback/forward-fix considerations. No migration is applied merely because its file exists.

## 7. Authentication and OAuth

- Student signup uses Supabase Auth email/password and optionally Google OAuth.
- The server-side Auth trigger creates a pending student profile/registration; public user metadata may supply only validated display/contact/selection input, never role, organisation, approval or activation.
- Admin/Instructor accounts are created through trusted invitation Edge Functions using the Supabase Admin API; the invite table determines the permitted role and organisation.
- Password reset uses Supabase Auth recovery.
- Google Client ID and matching Client Secret are configured in the Google provider settings of the **new** Supabase project. The Google OAuth redirect URI must be the new project's `/auth/v1/callback`; the Vercel Preview origin is allowlisted in the relevant Google and Supabase URL settings. Credentials must not be shared in chat.

## 8. Frontend integration requirements

The current frontend has a Supabase client and authentication handlers, but many operational screens still use demo arrays/local React state. The new backend must be connected screen by screen, replacing sample data only when the matching read/write API is ready.

The current Supabase client expects:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (or legacy `VITE_SUPABASE_ANON_KEY`)

Set these only in the Vercel Preview environment for the implementation branch after migration 0001 and Auth smoke tests pass. Do not change Production variables during this phase.

## 9. Acceptance gates before Preview cutover

- Fresh project has only intended migrations and seed organisation.
- Signup creates a pending student; cannot self-approve or assign a privileged role.
- Approval is atomic, scoped and generates exactly one student number.
- Super Admin/Admin/Instructor/Student permission matrix passes automated tests.
- Instructors can review only students in assigned batches/courses.
- Tenant isolation is verified for every table and Edge Function.
- Batch transfers preserve history and enforce active-enrolment uniqueness.
- Timetable recurrence/session generation is idempotent across timezone/DST boundaries.
- Attendance tests cover student self QR, staff ID QR, manual lookup, invalid windows, revoked/expired credentials, duplicate marks, optional checkout, staff-only corrections, absent-row generation, automatic finalisation and append-only audit.
- Mobile frontend build and Preview integration tests pass.
- Google OAuth is configured and tested on the new project only.
- Production database and Production Vercel configuration remain untouched.


## 10. Security policy consolidation (Draft 0007)

Draft 0007 is a review-only hardening layer after Drafts 0001–0006. It keeps browser writes disabled and grants authenticated users SELECT only. It explicitly leaves QR token rows unreadable, preserves service-role-only scheduler functions, and adds non-recursive helper checks for Super Admin and scoped profile visibility.

The draft replaces an over-broad batch-enrolment read policy that otherwise lets any authenticated user in an organisation read every learner's enrolment rows. Students can read only their own enrolments; Admins and Super Admins can read within their authority; Instructors can read assigned-batch data. Profile and student identity visibility follows the same rule: an Instructor sees only currently enrolled students in batches actively assigned to them.

Draft 0007 also adds Super Admin visibility to organisation/catalogue policies where the earlier organisation helper alone could return NULL for a platform-scoped account. Timetable, session, attendance and audit policies retain their existing batch/organisation scopes.

Migrations 0001–0007 have been applied to OnTels Academy. The role-specific policies and permissions have been checked against the live database; full authenticated role-matrix testing remains part of application integration.


## 10. Operations and supporting records (Draft 0008)

Draft 0008 adds five operational tables:

- `account_invitations`: pending Admin/Instructor invitations. Only a token hash is stored. A trusted Edge Function must send the Auth invitation and accept it only when the signed-in Auth email exactly matches the invited email and the token is valid/unexpired. Super Admin may invite Admin; Admin may invite Instructor. Public signup metadata never assigns roles.
- `absence_notifications`: an attendance trigger queues one email notice when a learner's record becomes absent. A trusted scheduled Edge Function sends the email, tracks attempts and retries transient failures. Email provider credentials stay in server-side secrets.
- `device_registrations`: app-install metadata only (platform, label, version, last seen, revocation). No biometrics or raw push credentials are stored.
- `certificates`: issued/revoked certificate records with organisation-scoped student/course/batch links and a criteria snapshot. Trusted backend code calculates eligibility from finalised attendance and creates the PDF.
- `audit_logs`: append-only administrative audit history. Invitation and audit tables are not readable through the browser Data API.

Profile photos use a private `profile-photos` bucket and path `profiles/<user-uuid>/<filename>`. A user can write only objects they own; profile visibility follows the profile-level policy from Draft 0007. Generated ID cards and certificates belong in private `id-cards` and `certificates` buckets and are served only through short-lived signed URLs issued after server-side authorization. Buckets are provisioned separately through Supabase Storage; no bucket is public.

Supabase changed the default Data API exposure behavior in 2026: newly created public tables may require explicit grants/opt-in before they are visible through the Data API. Draft 0008 grants authenticated SELECT only to the three RLS-protected operational read tables; invitation and audit tables remain server-only. Project-level Data API exposure settings must still be checked before frontend integration.

Migration 0008 is applied, but this is not a complete operational deployment. The trusted Edge Functions, email provider configuration, scheduler, Storage bucket provisioning, PDF generation and automated role tests remain separate implementation tasks.
## Draft 0009 — RPC exposure and certificate consistency

The browser-facing mutation API is a deliberately narrow set of public PostgREST wrappers. Underlying privileged implementations remain in the private schema. Wrappers do not accept actor identity or role as input; the private implementation derives identity from the authenticated request and enforces authorisation. The certificate record also has a composite relationship to the training batch's actual course, preventing mismatched batch/course certificate records.

Migration 0009 is applied to OnTels Academy.

## Registration review timezone

Draft Migration 0010 updates registration review to read the organisation timezone for instructor assignment-date checks and student admission-year generation. This keeps admission-year boundaries consistent with the organisation configuration.

## Private function access boundary

Draft Migration 0011 restricts the privileged private business functions to `service_role`. Authenticated app requests use the narrow public RPC wrappers from Draft 0009; private RLS helper functions retain only the grants required by row-level policies.


## RPC permission hardening (Migration 0012)

Migration 0012 closes SQL NULL/three-valued-logic gaps in four actor checks: student enrolment, student QR credential issuance, student QR credential revocation and attendance self-checkout. Each now requires an active profile before role-based authorisation. The four functions were verified in the live project, and negative tests confirmed that an authenticated subject without an active profile is rejected. Private implementations remain unavailable for direct authenticated execution; signed-in app calls use the narrow public RPC wrappers.

The Supabase linter reports 13 SECURITY DEFINER warnings for those public wrappers. They are intentional API entry points, use an empty search_path, reject anon execution and delegate to private functions that perform actor-level checks. They must continue to be reviewed during role-matrix and integration testing.
