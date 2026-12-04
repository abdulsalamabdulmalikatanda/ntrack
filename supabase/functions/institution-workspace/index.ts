import { requireAdmin } from "../_shared/auth.ts";
import { errorResponse, handlePreflight, jsonResponse, rejectDisallowedOrigin } from "../_shared/http.ts";

const ORGANISATION_SLUG = "ontells";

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
      const [students, instructors, classes, sessions] = await Promise.all([
        supabaseAdmin.from("students").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("is_active", true),
        supabaseAdmin.from("teachers").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("is_active", true),
        supabaseAdmin.from("classes").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("is_active", true),
        supabaseAdmin.from("class_sessions").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("session_date", localDate(organisation.timezone ?? "Africa/Lagos")),
      ]);
      const failed = [students, instructors, classes, sessions].find((result) => result.error);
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
          active_classes: classes.count ?? 0,
          sessions_today: sessions.count ?? 0,
        },
      }, 200, origin);
    }

    if (resource === "students") {
      const { data: students, error } = await supabaseAdmin.from("students")
        .select("id, profile_id, student_number, admission_date, is_active, created_at")
        .eq("organisation_id", organisation.id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("Institution student directory query failed", error.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load student records.", 500, origin);
      }
      const profileIds = (students ?? []).map((student) => student.profile_id).filter(Boolean);
      const { data: profiles, error: profileError } = profileIds.length
        ? await supabaseAdmin.from("profiles").select("id, full_name, email, avatar_url, is_active").in("id", profileIds)
        : { data: [], error: null };
      if (profileError) {
        console.error("Institution student profile query failed", profileError.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load student profile details.", 500, origin);
      }
      const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      return jsonResponse({
        success: true,
        data: (students ?? []).map((student) => {
          const profile = profileById.get(student.profile_id);
          return {
            id: student.id,
            student_number: student.student_number,
            full_name: profile?.full_name ?? "Name unavailable",
            email: profile?.email ?? "",
            avatar_url: profile?.avatar_url ?? null,
            is_active: student.is_active && profile?.is_active !== false,
            admission_date: student.admission_date,
          };
        }),
      }, 200, origin);
    }

    if (resource === "instructors") {
      const { data: teachers, error } = await supabaseAdmin.from("teachers")
        .select("id, profile_id, employee_number, department, full_name, email, phone, is_active, created_at")
        .eq("organisation_id", organisation.id)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        console.error("Institution instructor directory query failed", error.code);
        return errorResponse("INSTRUCTOR_DIRECTORY_FAILED", "Unable to load instructor records.", 500, origin);
      }
      const profileIds = (teachers ?? []).map((teacher) => teacher.profile_id).filter(Boolean);
      const { data: profiles, error: profileError } = profileIds.length
        ? await supabaseAdmin.from("profiles").select("id, full_name, email, avatar_url, is_active").in("id", profileIds)
        : { data: [], error: null };
      if (profileError) {
        console.error("Institution instructor profile query failed", profileError.code);
        return errorResponse("INSTRUCTOR_DIRECTORY_FAILED", "Unable to load instructor profile details.", 500, origin);
      }
      const profileById = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
      return jsonResponse({
        success: true,
        data: (teachers ?? []).map((teacher) => {
          const profile = teacher.profile_id ? profileById.get(teacher.profile_id) : null;
          return {
            id: teacher.id,
            employee_number: teacher.employee_number,
            full_name: profile?.full_name ?? teacher.full_name ?? "Name unavailable",
            email: profile?.email ?? teacher.email ?? "",
            department: teacher.department ?? "",
            avatar_url: profile?.avatar_url ?? null,
            is_active: teacher.is_active && profile?.is_active !== false,
          };
        }),
      }, 200, origin);
    }

    return errorResponse("UNKNOWN_RESOURCE", "Supported resources are overview, students and instructors.", 400, origin);
  } catch (error) {
    console.error("Unexpected institution workspace error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
