# OnTells backend implementation drafts

This branch is an implementation workspace, not a production deployment.

## Migration drafts now in the repository

- `0001_security_foundation.sql` — conservative privilege baseline, preserving existing RLS policies and records.
- `0001_security_verification.sql` — read-only post-migration checks.
- `0001_security_rollback.sql` — emergency-only rollback that restores broad access.
- `0002_authentication_repair.sql` — self-registration, pending approval, profile field protection, and atomic review RPC.
- `0002_authentication_repair_verification.sql` — read-only post-migration checks.

The original Migration 0001 package has been recovered and compared with the Migration 0002 design. Migration 0002 preserves the authenticated SELECT-only baseline established by 0001. It also checks that an inactive registration cannot be approved or rejected through the RPC.

## Student registration Edge Functions

- `supabase/functions/list-student-registrations`: authenticated Admin/Super Admin pending-registration queue.
- `supabase/functions/review-student-registration`: authenticated review endpoint; reviewer identity is derived from the verified session.
- Shared authorization and HTTP/CORS helpers are in `supabase/functions/_shared/`.

## Current safety gates

1. These SQL files remain drafts. They have not been applied to the live database.
2. The local Supabase CLI is not installed in this working environment, so the required `supabase migration new` scaffolding step and local migration-history validation have not been run. Keep SQL in `supabase/drafts/` until the CLI project workspace is available.
3. The actual Migration 0001 SQL package was recovered, but neither migration has yet been validated against a staging PostgreSQL clone.
4. The existing project has no Supabase migration-history table in the last read-only audit. Establish and verify migration tracking before any live schema migration.
5. Test signup, pending visibility, approval, rejection, inactive-account handling, duplicate review and concurrent review in staging.
6. Confirm the current Deno runtime and `@supabase/server` API before deploying Edge Functions.
7. Configure `CORS_ALLOWED_ORIGINS` with exact production web origins. Store server credentials only as Supabase Edge Function secrets.
8. Do not run `supabase db push`, apply migrations, deploy Edge Functions, or alter production until backup and staging checks pass and the user approves the production operation.

## Frontend integration

`src/services/studentRegistrationService.ts` is a transport-only client for the two endpoints. It is not yet wired into the demo UI and must receive an access token from a real Supabase Auth session. The current application still uses demonstration state and role switching.
