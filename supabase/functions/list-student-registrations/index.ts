import { requireAdmin } from "../_shared/auth.ts";
import { errorResponse, handlePreflight, jsonResponse, rejectDisallowedOrigin } from "../_shared/http.ts";

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  const origin = req.headers.get("Origin");
  const originError = rejectDisallowedOrigin(req);
  if (originError) return originError;
  if (req.method !== "GET") return errorResponse("METHOD_NOT_ALLOWED", "Use GET for this endpoint.", 405, origin);

  try {
    const auth = await requireAdmin(req, origin);
    if (auth.response) return auth.response;
    const url = new URL(req.url);
    if ((url.searchParams.get("status") ?? "pending") !== "pending") {
      return errorResponse("INVALID_STATUS", "Only pending registrations can be listed here.", 400, origin);
    }

    const page = Number(url.searchParams.get("page") ?? "1");
    const limit = Number(url.searchParams.get("limit") ?? "20");
    const organisationFilter = url.searchParams.get("organisation_id");
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000 ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      return errorResponse("INVALID_PAGINATION", "Page must be positive and limit must be between 1 and 50.", 400, origin);
    }

    const { supabaseAdmin, reviewer } = auth.value;
    let query = supabaseAdmin.from("profiles")
      .select("id, full_name, email, created_at, approval_status, organisation_id", { count: "exact" })
      .eq("role", "student")
      .eq("approval_status", "pending")
      .order("created_at", { ascending: true });

    if (reviewer.role === "admin") {
      query = query.eq("organisation_id", reviewer.organisation_id!);
      if (organisationFilter) return errorResponse("FORBIDDEN_FILTER", "OnTells administrators cannot choose an organisation.", 403, origin);
    } else if (organisationFilter) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organisationFilter)) {
        return errorResponse("INVALID_ORGANISATION", "organisation_id must be a valid UUID.", 400, origin);
      }
      query = query.eq("organisation_id", organisationFilter);
    }

    const from = (page - 1) * limit;
    const { data, error, count } = await query.range(from, from + limit - 1);
    if (error) {
      console.error("Student registration list query failed", error.code);
      return errorResponse("REGISTRATION_LIST_FAILED", "Unable to load student registrations.", 500, origin);
    }

    const registrations = (data ?? []).map((row: {
      id: string; full_name: string; email: string; created_at: string; approval_status: string;
    }) => ({
      profile_id: row.id,
      full_name: row.full_name,
      email: row.email,
      registered_at: row.created_at,
      approval_status: row.approval_status,
    }));

    return jsonResponse({
      success: true,
      data: registrations,
      pagination: { page, limit, total: count ?? 0, total_pages: Math.ceil((count ?? 0) / limit) },
    }, 200, origin);
  } catch (error) {
    console.error("Unexpected student registration list error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
