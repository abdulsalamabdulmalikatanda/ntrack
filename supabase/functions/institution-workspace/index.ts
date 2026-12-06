import { requireAdmin } from "../_shared/auth.ts";
import { errorResponse, handlePreflight, jsonResponse, rejectDisallowedOrigin } from "../_shared/http.ts";

const ORGANISATION_SLUG = "ontels-academy";

function localDate(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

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
    const { supabaseAdmin, reviewer } = auth.value;
    if (reviewer.role === "instructor") {
      return errorResponse("FORBIDDEN", "Institution-wide workspace data is not available to instructors.", 403, origin);
    }

    const { data: organisation, error: organisationError } = await supabaseAdmin
      .from("organisations")
      .select("id, name, timezone")
      .eq("slug", ORGANISATION_SLUG)
      .maybeSingle();

    if (organisationError || !organisation) {
      console.error("Institution workspace organisation lookup failed", organisationError?.code);
      return errorResponse("ORGANISATION_NOT_FOUND", "The institution workspace is not configured.", 404, origin);
    }
    if (reviewer.role === "admin" && reviewer.organisation_id !== organisation.id) {
      return errorResponse("FORBIDDEN", "You are not assigned to this institution.", 403, origin);
    }

    const url = new URL(req.url);
    const resource = url.searchParams.get("resource") ?? "overview";

    if (resource === "overview") {
      const today = localDate(organisation.timezone ?? "Africa/Lagos");
      const [students, instructors, batches, sessions] = await Promise.all([
        supabaseAdmin.from("student_profiles").select("profile_id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("status", "active"),
        supabaseAdmin.from("profiles").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("role", "instructor").eq("is_active", true),
        supabaseAdmin.from("training_batches").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).in("status", ["planned", "active"]),
        supabaseAdmin.from("batch_sessions").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("session_date", today),
      ]);
      const failed = [students, instructors, batches, sessions].find((result) => result.error);
      if (failed?.error) {
        console.error("Institution workspace overview query failed", failed.error.code);
        return errorResponse("OVERVIEW_LOAD_FAILED", "Unable to load institutional overview.", 500, origin);
      }
      return jsonResponse({
        success: true,
        data: {
          organisation: { id: organisation.id, name: organisation.name },
          active_students: students.count ?? 0,
          active_instructors: instructors.count ?? 0,
          active_classes: batches.count ?? 0,
          sessions_today: sessions.count ?? 0,
        },
      }, 200, origin);
    }

    if (resource === "students") {
      const { data: students, error } = await supabaseAdmin.from("student_profiles")
        .select("profile_id, student_number, admission_date, status, created_at")
        .eq("organisation_id", organisation.id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("Institution student directory query failed", error.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load student records.", 500, origin);
      }
      const profileIds = (students ?? []).map((student: { profile_id: string }) => student.profile_id);
      const { data: profiles, error: profileError } = profileIds.length
        ? await supabaseAdmin.from("profiles").select("id, full_name, email, avatar_url, is_active").in("id", profileIds)
        : { data: [], error: null };
      if (profileError) {
        console.error("Institution student profile query failed", profileError.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load student profile details.", 500, origin);
      }
      const profileById = new Map((profiles ?? []).map((profile: {
        id: string; full_name: string; email: string; avatar_url: string | null; is_active: boolean;
      }) => [profile.id, profile]));
      return jsonResponse({
        success: true,
        data: (students ?? []).flatMap((student: {
          profile_id: string; student_number: string; admission_date: string | null; status: string;
        }) => {
          const profile = profileById.get(student.profile_id);
          if (!profile) return [];
          return [{
            id: student.profile_id,
            student_number: student.student_number,
            full_name: profile.full_name,
            email: profile.email,
            avatar_url: profile.avatar_url,
            is_active: student.status === "active" && profile.is_active === true,
            admission_date: student.admission_date,
          }];
        }),
      }, 200, origin);
    }

    if (resource === "instructors") {
      const { data: profiles, error } = await supabaseAdmin.from("profiles")
        .select("id, full_name, email, avatar_url, is_active, created_at")
        .eq("organisation_id", organisation.id)
        .eq("role", "instructor")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("Institution instructor directory query failed", error.code);
        return errorResponse("INSTRUCTOR_DIRECTORY_FAILED", "Unable to load instructor records.", 500, origin);
      }
      return jsonResponse({
        success: true,
        data: (profiles ?? []).map((profile: {
          id: string; full_name: string; email: string; avatar_url: string | null; is_active: boolean;
        }) => ({
          id: profile.id,
          employee_number: null,
          full_name: profile.full_name,
          email: profile.email,
          department: "",
          avatar_url: profile.avatar_url,
          is_active: profile.is_active,
        })),
      }, 200, origin);
    }

    return errorResponse("UNKNOWN_RESOURCE", "Supported resources are overview, students and instructors.", 400, origin);
  } catch (error) {
    console.error("Unexpected institution workspace error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
