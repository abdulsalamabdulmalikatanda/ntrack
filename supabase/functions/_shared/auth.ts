import { createSupabaseContext } from "npm:@supabase/server@1.9.2";
import { errorResponse } from "./http.ts";

export type Reviewer = {
  id: string;
  role: "admin" | "super_admin" | "instructor";
  organisation_id: string | null;
};

type SupabaseAdminClient = NonNullable<Awaited<ReturnType<typeof createSupabaseContext>>["data"]>["supabaseAdmin"];

export type AuthenticatedAdmin = {
  supabaseAdmin: SupabaseAdminClient;
  reviewer: Reviewer;
};

export async function requireAdmin(
  req: Request,
  origin: string | null,
): Promise<{ value: AuthenticatedAdmin; response?: never } | { value?: never; response: Response }> {
  const { data: context, error } = await createSupabaseContext(req, { auth: "user" });
  if (error || !context?.userClaims?.sub) {
    return { response: errorResponse("UNAUTHENTICATED", "A valid signed-in session is required.", 401, origin) };
  }

  const userId = context.userClaims.sub;
  const { data: profile, error: profileError } = await context.supabaseAdmin
    .from("profiles")
    .select("id, role, organisation_id, is_active")
    .eq("id", userId)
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

  if (profile.role === "admin" || profile.role === "instructor") {
    const { data: organisation, error: organisationError } = await context.supabaseAdmin
      .from("organisations")
      .select("id")
      .eq("slug", "ontels-academy")
      .maybeSingle();
    if (organisationError || !organisation || profile.organisation_id !== organisation.id) {
      return { response: errorResponse("FORBIDDEN", "This account is not assigned to OnTels Academy.", 403, origin) };
    }
  }

  return {
    value: {
      supabaseAdmin: context.supabaseAdmin,
      reviewer: { id: profile.id, role: profile.role, organisation_id: profile.organisation_id },
    },
  };
}
