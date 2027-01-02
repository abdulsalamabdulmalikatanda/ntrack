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
    if (reviewer.organisation_id !== organisation.id) {
      return errorResponse("FORBIDDEN", "You are not assigned to this institution.", 403, origin);
    }

    const url = new URL(req.url);
    const resource = url.searchParams.get("resource") ?? "overview";

    if (resource === "overview") {
      const today = localDate(organisation.timezone ?? "Africa/Lagos");
      const tomorrow = new Date(`${today}T12:00:00Z`);
      tomorrow.setUTCDate(tomorrow.getUTCDate() + 7);
      const throughDate = tomorrow.toISOString().slice(0, 10);
      const [students, instructors, admins, programmes, courses, enrolments, batches, sessions, pending, todaySessions, upcoming] = await Promise.all([
        supabaseAdmin.from("student_profiles").select("profile_id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("status", "active"),
        supabaseAdmin.from("profiles").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("role", "instructor").eq("is_active", true),
        reviewer.role === "super_admin"
          ? supabaseAdmin.from("profiles").select("id", { count: "exact", head: true })
              .eq("organisation_id", organisation.id).eq("role", "admin").eq("is_active", true)
          : Promise.resolve({ count: null, error: null }),
        supabaseAdmin.from("programmes").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id),
        supabaseAdmin.from("courses").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id),
        supabaseAdmin.from("batch_enrolments").select("student_profile_id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("status", "active"),
        supabaseAdmin.from("training_batches").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).in("status", ["planned", "active"]),
        supabaseAdmin.from("batch_sessions").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("session_date", today),
        supabaseAdmin.from("student_registrations").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).eq("status", "pending"),
        supabaseAdmin.from("batch_sessions").select("id")
          .eq("organisation_id", organisation.id).eq("session_date", today),
        supabaseAdmin.from("batch_sessions").select("id", { count: "exact", head: true })
          .eq("organisation_id", organisation.id).gt("session_date", today).lte("session_date", throughDate)
          .in("status", ["scheduled", "open"]),
      ]);
      const failed = [students, instructors, admins, programmes, courses, enrolments, batches, sessions, pending, todaySessions, upcoming].find((result) => result.error);
      if (failed?.error) {
        console.error("Institution workspace overview query failed", failed.error.code);
        return errorResponse("OVERVIEW_LOAD_FAILED", "Unable to load institutional overview.", 500, origin);
      }
      const todaySessionIds = (todaySessions.data ?? []).map((row: { id: string }) => row.id);
      const { data: attendanceRows, error: attendanceError } = todaySessionIds.length
        ? await supabaseAdmin.from("attendance_records").select("attendance_status")
            .eq("organisation_id", organisation.id).in("session_id", todaySessionIds)
        : { data: [], error: null };
      if (attendanceError) {
        console.error("Institution attendance summary query failed", attendanceError.code);
        return errorResponse("OVERVIEW_LOAD_FAILED", "Unable to load today's attendance summary.", 500, origin);
      }
      const attendance = { present: 0, late: 0, absent: 0, excused: 0 };
      for (const row of attendanceRows ?? []) {
        if (row.attendance_status in attendance) attendance[row.attendance_status as keyof typeof attendance] += 1;
      }
      return jsonResponse({
        success: true,
        data: {
          organisation: { id: organisation.id, name: organisation.name },
          active_students: students.count ?? 0,
          active_instructors: instructors.count ?? 0,
          active_admins: admins.count,
          total_programmes: programmes.count ?? 0,
          total_courses: courses.count ?? 0,
          active_enrolments: enrolments.count ?? 0,
          active_classes: batches.count ?? 0,
          sessions_today: sessions.count ?? 0,
          pending_approvals: pending.count ?? 0,
          attendance_today: { ...attendance, recorded: attendance.present + attendance.late + attendance.absent + attendance.excused },
          upcoming_sessions: upcoming.count ?? 0,
        },
      }, 200, origin);
    }


    if (resource === "activity") {
      if (reviewer.role !== "super_admin") {
        return errorResponse("FORBIDDEN", "Institutional activity feed is available to the Super Admin only.", 403, origin);
      }
      const { data: activityRows, error: activityError } = await supabaseAdmin
        .from("audit_logs")
        .select("id, actor_profile_id, action, entity_type, outcome, created_at")
        .eq("organisation_id", organisation.id)
        .order("created_at", { ascending: false })
        .limit(10);
      if (activityError) {
        console.error("Institution activity feed query failed", activityError.code);
        return errorResponse("ACTIVITY_LOAD_FAILED", "Unable to load institutional activity.", 500, origin);
      }
      const actorIds = [...new Set((activityRows ?? []).map((row: { actor_profile_id: string | null }) => row.actor_profile_id).filter(Boolean))] as string[];
      const { data: actors, error: actorsError } = actorIds.length
        ? await supabaseAdmin.from("profiles").select("id, full_name").eq("organisation_id", organisation.id).in("id", actorIds)
        : { data: [], error: null };
      if (actorsError) {
        console.error("Institution activity actor lookup failed", actorsError.code);
        return errorResponse("ACTIVITY_LOAD_FAILED", "Unable to load institutional activity.", 500, origin);
      }
      const actorNames = new Map((actors ?? []).map((actor: { id: string; full_name: string }) => [actor.id, actor.full_name]));
      const labels: Record<string, string> = {
        "student.registration_submitted": "A student registration was submitted",
        "student.registration_approved": "A student registration was approved",
        "student.registration_rejected": "A student registration was declined",
        "device.register": "A device was registered",
        "device.approve": "A device reactivation was approved",
        "device.revoke": "A device was revoked",
        "device.reactivation_requested": "A device reactivation was requested",
        "class_session.cancelled": "A class session was cancelled",
        "section.created": "A new Section was created",
        "section.status_changed": "A Section status was changed",
        "instructor_assignment.created": "An instructor was assigned",
        "account_invitation.created": "A staff invitation was created",
        "student_account.suspended": "A student account was suspended",
        "student_account.reactivated": "A student account was reactivated",
        "student_account.deleted": "A student account was permanently deleted",
        "instructor_account.suspended": "An instructor account was suspended",
        "instructor_account.reactivated": "An instructor account was reactivated",
        "admin_account.suspended": "An administrator account was suspended",
        "admin_account.reactivated": "An administrator account was reactivated",
      };
      return jsonResponse({
        success: true,
        data: (activityRows ?? []).map((row: {
          id: string; actor_profile_id: string | null; action: string; entity_type: string; outcome: string; created_at: string;
        }) => ({
          id: row.id,
          action: row.action,
          entity_type: row.entity_type,
          outcome: row.outcome,
          created_at: row.created_at,
          actor_name: row.actor_profile_id ? actorNames.get(row.actor_profile_id) ?? "A staff member" : "System",
          summary: labels[row.action] ?? row.action.replace(/[._]/g, " ").replace(/^./, (letter: string) => letter.toUpperCase()),
        })),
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
      const [profilesResult, registrationsResult, enrolmentsResult] = await Promise.all([
        profileIds.length
          ? supabaseAdmin.from("profiles").select("id, full_name, email, phone, avatar_url, is_active, approval_status, deleted_at").in("id", profileIds)
          : Promise.resolve({ data: [], error: null }),
        profileIds.length
          ? supabaseAdmin.from("student_registrations").select("profile_id, programme_name, programme_id, selected_course_names, status, submitted_at").eq("organisation_id", organisation.id).in("profile_id", profileIds).order("submitted_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
        profileIds.length
          ? supabaseAdmin.from("batch_enrolments").select("student_profile_id, course_id, batch_id, status").eq("organisation_id", organisation.id).in("student_profile_id", profileIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const profileError = profilesResult.error;
      const registrationError = registrationsResult.error;
      const enrolmentError = enrolmentsResult.error;
      if (profileError || registrationError || enrolmentError) {
        console.error("Institution student detail query failed", profileError?.code ?? registrationError?.code ?? enrolmentError?.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load complete student records.", 500, origin);
      }
      const registrations = registrationsResult.data ?? [];
      const enrolments = enrolmentsResult.data ?? [];
      const programmeIds = [...new Set(registrations.map((item: { programme_id: string | null }) => item.programme_id).filter(Boolean))] as string[];
      const courseIds = [...new Set(enrolments.map((item: { course_id: string }) => item.course_id))];
      const batchIds = [...new Set(enrolments.map((item: { batch_id: string }) => item.batch_id))];
      const [programmesResult, coursesResult, batchesResult] = await Promise.all([
        programmeIds.length ? supabaseAdmin.from("programmes").select("id, name").eq("organisation_id", organisation.id).in("id", programmeIds) : Promise.resolve({ data: [], error: null }),
        courseIds.length ? supabaseAdmin.from("courses").select("id, code, title").eq("organisation_id", organisation.id).in("id", courseIds) : Promise.resolve({ data: [], error: null }),
        batchIds.length ? supabaseAdmin.from("training_batches").select("id, batch_code, display_name").eq("organisation_id", organisation.id).in("id", batchIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (programmesResult.error || coursesResult.error || batchesResult.error) {
        console.error("Institution student academic detail query failed", programmesResult.error?.code ?? coursesResult.error?.code ?? batchesResult.error?.code);
        return errorResponse("STUDENT_DIRECTORY_FAILED", "Unable to load student academic details.", 500, origin);
      }
      const profileById = new Map((profilesResult.data ?? []).map((profile: {
        id: string; full_name: string; email: string; phone: string | null; avatar_url: string | null; is_active: boolean; approval_status: string; deleted_at: string | null;
      }) => [profile.id, profile]));
      const registrationById = new Map<string, { programme_name: string | null; programme_id: string | null; selected_course_names: string[]; status: string }>();
      for (const registration of registrations as Array<{ profile_id: string; programme_name: string | null; programme_id: string | null; selected_course_names: string[]; status: string }>) {
        if (!registrationById.has(registration.profile_id)) registrationById.set(registration.profile_id, registration);
      }
      const programmeById = new Map((programmesResult.data ?? []).map((item: { id: string; name: string }) => [item.id, item.name]));
      const courseById = new Map((coursesResult.data ?? []).map((item: { id: string; code: string; title: string }) => [item.id, item]));
      const batchById = new Map((batchesResult.data ?? []).map((item: { id: string; batch_code: string; display_name: string }) => [item.id, item]));
      return jsonResponse({
        success: true,
        data: (students ?? []).flatMap((student: {
          profile_id: string; student_number: string; admission_date: string | null; status: string;
        }) => {
          const profile = profileById.get(student.profile_id);
          if (!profile || profile.deleted_at) return [];
          const registration = registrationById.get(student.profile_id);
          const studentEnrolments = enrolments.filter((item: { student_profile_id: string; status: string }) => item.student_profile_id === student.profile_id && item.status === "active");
          const enrolledCourses = studentEnrolments.map((item: { course_id: string }) => courseById.get(item.course_id)).filter(Boolean);
          const enrolledBatches = studentEnrolments.map((item: { batch_id: string }) => batchById.get(item.batch_id)).filter(Boolean);
          const courses = [...new Set([...(registration?.selected_course_names ?? []), ...enrolledCourses.map((item: { code: string; title: string }) => item.title ? `${item.code} · ${item.title}` : item.code)])];
          return [{
            id: student.profile_id,
            student_number: student.student_number,
            full_name: profile.full_name,
            email: profile.email,
            phone: profile.phone,
            avatar_url: profile.avatar_url,
            is_active: student.status === "active" && profile.is_active === true,
            status: student.status,
            approval_status: profile.approval_status,
            admission_date: student.admission_date,
            programme: registration?.programme_name ?? (registration?.programme_id ? programmeById.get(registration.programme_id) : null) ?? "Not recorded",
            courses,
            batches: [...new Set(enrolledBatches.map((item: { batch_code: string; display_name: string }) => item.display_name || item.batch_code))],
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

    return errorResponse("UNKNOWN_RESOURCE", "Supported resources are overview, activity, students and instructors.", 400, origin);
  } catch (error) {
    console.error("Unexpected institution workspace error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
