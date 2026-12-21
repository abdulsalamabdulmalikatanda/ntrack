import { createClient } from "npm:@supabase/supabase-js@2";
import { errorResponse } from "./http.ts";

export type Reviewer = {
  id: string;
  role: "admin" | "super_admin" | "instructor";
  organisation_id: string | null;
};

type SupabaseAdminClient = ReturnType<typeof createClient>;

export type AuthenticatedAdmin = {
  supabaseAdmin: SupabaseAdminClient;
  reviewer: Reviewer;
};

export async function requireAdmin(
  req: Request,
  origin: string | null,
): Promise<{ value: AuthenticatedAdmin; response?: never } | { value?: never; response: Response }> {
  const match = (req.headers.get("Authorization") ?? "").match(/^Bearer\\s+(.+)$/i);
  if (!match?.[1]) {
    return { response: errorResponse("UNAUTHENTICATED", "A valid signed-in session is required.", 401, origin) };
  }

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !service) {
    console.error("Registration auth configuration is incomplete");
    return { response: errorResponse("AUTH_CONFIGURATION_ERROR", "Registration review is temporarily unavailable.", 500, origin) };
  }

  // Verify the caller's actual access token with Supabase Auth. This is
  // compatible with the project's current asymmetric ES256 access tokens.
  const authClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: userData, error: userError } = await authClient.auth.getUser(match[1]);
  if (userError || !userData.user) {
    console.error("Registration access-token verification failed", userError?.name ?? "missing_user");
    return { response: errorResponse("UNAUTHENTICATED", "Your sign-in session could not be verified. Please sign in again.", 401, origin) };
  }

  const supabaseAdmin = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: profile, error: profileError } = await supabaseAdmin
    .from("profiles")
    .select("id, role, organisation_id, is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Registration endpoint profile lookup failed", profileError.code);
    return { response: errorResponse("AUTHORIZATION_CHECK_FAILED", "Unable to verify account permissions.", 500, origin) };
  }
  if (!profile || profile.is_active !== true) {
    return { response: errorResponse("ACCOUNT_INACTIVE", "This account is not active.", 403, origin) };
  }
  if (profile.role !== "admin" && profile.role !== "super_admin" && profile.role !== "instructor") {
    return { response: errorResponse("FORBIDDEN", "You do not have permission to review student registrations.", 403, origin) };
  }

  // This endpoint serves OnTells Academy only. Every supported role,
  // including Super Admin, must belong to that same institution.
  const { data: organisation, error: organisationError } = await supabaseAdmin
    .from("organisations")
    .select("id")
    .eq("slug", "ontels-academy")
    .maybeSingle();
  if (organisationError || !organisation || profile.organisation_id !== organisation.id) {
    return { response: errorResponse("FORBIDDEN", "This account is not assigned to OnTells Academy.", 403, origin) };
  }

  return {
    value: {
      supabaseAdmin,
      reviewer: { id: profile.id, role: profile.role, organisation_id: profile.organisation_id },
    },
  };
}
