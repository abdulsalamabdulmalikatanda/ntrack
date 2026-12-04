# OnTells backend implementation drafts

This branch is an implementation workspace, not a production deployment.

## Student registration

The two Edge Function endpoints are now present under `supabase/functions/`:

- `list-student-registrations`: authenticated Admin/Super Admin pending-registration queue.
- `review-student-registration`: authenticated review endpoint; reviewer identity is derived from the verified session.

Shared authorization and HTTP/CORS helpers are in `supabase/functions/_shared/`.

## Migration gate

Migration 0002 is deliberately not placed in `supabase/migrations/` yet. The exact Migration 0001 SQL package must first be recovered and reviewed so migration order, grants, function ownership and trigger behaviour can be checked together.

Before deploying either function:

1. Validate the ordered SQL migrations against a staging clone.
2. Test signup, pending visibility, approval, rejection, inactive-account handling and concurrent review.
3. Configure `CORS_ALLOWED_ORIGINS` with the exact production web origins.
4. Confirm the `@supabase/server` runtime and JWT verification behaviour in Deno.
5. Store all server credentials as Supabase Edge Function secrets; never place service-role credentials in frontend variables.

Do not run `supabase db push` or deploy these endpoints to production from this branch until these gates pass.

## Frontend integration

`src/services/studentRegistrationService.ts` is a transport-only client for the two endpoints. It is not yet wired into the current demo UI and must receive an access token from a real Supabase Auth session. The current application still uses demonstration state and role switching.
