import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = (Deno.env.get("CORS_ALLOWED_ORIGINS") ?? "")
  .split(",").map((value) => value.trim()).filter(Boolean);
const fallbackOrigins = [
  "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app",
  "https://ntrack-pkwhhxn4z-matech2.vercel.app",
];
function originAllowed(origin: string | null) {
  return !origin || (allowedOrigins.length ? allowedOrigins : fallbackOrigins).includes(origin);
}
function headers(origin: string | null) {
  const value: Record<string, string> = {
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (origin && originAllowed(origin)) value["Access-Control-Allow-Origin"] = origin;
  return value;
}
function respond(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}
function fail(code: string, message: string, status: number, origin: string | null) {
  return respond({ success: false, error: { code, message } }, status, origin);
}
function localDate(timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") {
    if (!originAllowed(origin)) return fail("ORIGIN_NOT_ALLOWED", "Origin is not allowed.", 403, null);
    return new Response(null, { status: 204, headers: headers(origin) });
  }
  if (!originAllowed(origin)) return fail("ORIGIN_NOT_ALLOWED", "Origin is not allowed.", 403, null);
  if (req.method !== "GET") return fail("METHOD_NOT_ALLOWED", "Use GET for this endpoint.", 405, origin);

  try {
    const authorization = req.headers.get("Authorization") ?? "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return fail("UNAUTHENTICATED", "A signed-in session is required.", 401, origin);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) {
      console.error("Instructor workspace configuration is incomplete");
      return fail("CONFIGURATION_ERROR", "Instructor workspace is temporarily unavailable.", 500, origin);
    }

    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: claimsData, error: claimsError } = await authClient.auth.getClaims(token);
    const authenticatedUserId = claimsData?.claims?.sub;
    if (claimsError || !authenticatedUserId) {
      console.error("Instructor workspace token verification failed", claimsError?.code ?? "MISSING_SUBJECT");
      return fail("UNAUTHENTICATED", "Your session could not be verified. Sign in again.", 401, origin);
    }

    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: profile, error: profileError } = await db.from("profiles")
      .select("id, role, organisation_id, full_name, department, is_active, approval_status")
      .eq("id", authenticatedUserId).maybeSingle();
    if (profileError) {
      console.error("Instructor profile lookup failed", profileError.code);
      return fail("PROFILE_LOOKUP_FAILED", "Unable to verify instructor access.", 500, origin);
    }
    if (!profile || profile.is_active !== true || profile.approval_status !== "approved") {
      return fail("ACCOUNT_INACTIVE", "This account is not active for instructor access.", 403, origin);
    }
    if (profile.role !== "instructor" || !profile.organisation_id) {
      return fail("FORBIDDEN", "This workspace is only available to active instructors.", 403, origin);
    }
    const { data: organisation, error: orgError } = await db.from("organisations")
      .select("id, name, timezone").eq("id", profile.organisation_id).eq("slug", "ontels-academy").maybeSingle();
    if (orgError || !organisation) return fail("FORBIDDEN", "This instructor is not assigned to OnTells Academy.", 403, origin);

    const today = localDate(organisation.timezone ?? "Africa/Lagos");
    const { data: assignments, error: assignmentError } = await db.from("batch_instructors")
      .select("id, batch_id, assignment_role, starts_on, ends_on, status")
      .eq("organisation_id", organisation.id)
      .eq("instructor_profile_id", profile.id)
      .eq("status", "active")
      .lte("starts_on", today)
      .or(`ends_on.is.null,ends_on.gte.${today}`);
    if (assignmentError) {
      console.error("Instructor assignments lookup failed", assignmentError.code);
      return fail("ASSIGNMENTS_LOAD_FAILED", "Unable to load your teaching assignments.", 500, origin);
    }

    const batchIds = [...new Set((assignments ?? []).map((item: { batch_id: string | null }) => item.batch_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
    let batches: any[] = [];
    let courses: any[] = [];
    let shifts: any[] = [];
    let enrolments: any[] = [];
    let students: any[] = [];
    let timetables: any[] = [];
    let sessions: any[] = [];
    let attendance: any[] = [];

    if (batchIds.length) {
      const { data, error } = await db.from("training_batches")
        .select("id, course_id, academic_period_id, shift_id, batch_code, display_name, capacity, status, starts_on, ends_on")
        .eq("organisation_id", organisation.id).in("id", batchIds)
        .in("status", ["planned", "active"]);
      if (error) throw new Error("BATCHES_LOAD_FAILED");
      batches = data ?? [];

      const courseIds = [...new Set(batches.map((item: { course_id: string | null }) => item.course_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
      const shiftIds = [...new Set(batches.map((item: { shift_id: string | null }) => item.shift_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
      const activeBatchIds = batches.map((item: { id: string }) => item.id);
      const [courseResult, shiftResult, enrolmentResult, timetableResult, sessionResult] = await Promise.all([
        courseIds.length ? db.from("courses").select("id, code, title, description").eq("organisation_id", organisation.id).in("id", courseIds) : Promise.resolve({ data: [], error: null }),
        shiftIds.length ? db.from("training_shifts").select("id, name").eq("organisation_id", organisation.id).in("id", shiftIds) : Promise.resolve({ data: [], error: null }),
        activeBatchIds.length ? db.from("batch_enrolments").select("id, batch_id, student_profile_id, course_id, status, starts_on, ends_on")
          .eq("organisation_id", organisation.id).in("batch_id", activeBatchIds).eq("status", "active")
          .lte("starts_on", today).or(`ends_on.is.null,ends_on.gte.${today}`) : Promise.resolve({ data: [], error: null }),
        activeBatchIds.length ? db.from("batch_timetables").select("id, batch_id, title, weekday_numbers, one_time_date, starts_on, ends_on, start_time, end_time, room, delivery_mode, meeting_url, status")
          .eq("organisation_id", organisation.id).in("batch_id", activeBatchIds).in("status", ["published", "active"]) : Promise.resolve({ data: [], error: null }),
        activeBatchIds.length ? db.from("batch_sessions").select("id, batch_id, timetable_id, session_date, starts_at, ends_at, status, attendance_finalized_at")
          .eq("organisation_id", organisation.id).in("batch_id", activeBatchIds)
          .gte("session_date", shiftDate(today, -30)).lte("session_date", shiftDate(today, 45))
          .order("session_date", { ascending: true }).limit(150) : Promise.resolve({ data: [], error: null }),
      ]);
      const failed = [
        { name: "courses", result: courseResult },
        { name: "training shifts", result: shiftResult },
        { name: "batch enrolments", result: enrolmentResult },
        { name: "batch timetables", result: timetableResult },
        { name: "class sessions", result: sessionResult },
      ].find((item) => item.result.error);
      if (failed?.result.error) {
        console.error(`Instructor workspace ${failed.name} lookup failed`, failed.result.error.code);
        return fail("WORKSPACE_DATA_FAILED", "Unable to load your assigned teaching records.", 500, origin);
      }
      courses = courseResult.data ?? [];
      shifts = shiftResult.data ?? [];
      enrolments = enrolmentResult.data ?? [];
      timetables = timetableResult.data ?? [];
      sessions = sessionResult.data ?? [];

      const studentIds = [...new Set(enrolments.map((item: { student_profile_id: string | null }) => item.student_profile_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
      const sessionIds = sessions.map((item: { id: string }) => item.id);
      const [studentResult, attendanceResult] = await Promise.all([
        studentIds.length ? db.from("student_profiles").select("profile_id, student_number, status").eq("organisation_id", organisation.id).in("profile_id", studentIds) : Promise.resolve({ data: [], error: null }),
        sessionIds.length ? db.from("attendance_records").select("id, session_id, student_profile_id, attendance_status, check_in_at, check_out_at").eq("organisation_id", organisation.id).in("session_id", sessionIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (studentResult.error || attendanceResult.error) {
        console.error("Instructor student/attendance lookup failed", studentResult.error?.code ?? attendanceResult.error?.code);
        return fail("STUDENT_DATA_FAILED", "Unable to load your assigned student records.", 500, origin);
      }
      const studentProfiles = studentResult.data ?? [];
      const profileIds = studentProfiles.map((item: { profile_id: string }) => item.profile_id);
      const { data: studentAccounts, error: studentAccountsError } = profileIds.length
        ? await db.from("profiles").select("id, full_name, email, avatar_url, is_active").in("id", profileIds)
        : { data: [], error: null };
      if (studentAccountsError) {
        console.error("Instructor student profile lookup failed", studentAccountsError.code);
        return fail("STUDENT_DATA_FAILED", "Unable to load student profile details.", 500, origin);
      }
      const accountById = new Map((studentAccounts ?? []).map((item: any) => [item.id, item]));
      students = studentProfiles.map((item: any) => ({
        profile_id: item.profile_id,
        student_number: item.student_number,
        status: item.status,
        ...(accountById.get(item.profile_id) ?? {}),
      }));
      attendance = attendanceResult.data ?? [];
    }

    const courseById = new Map(courses.map((item: any) => [item.id, item]));
    const shiftById = new Map(shifts.map((item: any) => [item.id, item]));
    const studentById = new Map(students.map((item: any) => [item.profile_id, item]));
    const batchData = batches.map((batch: any) => ({
      ...batch,
      course: courseById.get(batch.course_id) ?? null,
      shift: shiftById.get(batch.shift_id) ?? null,
      students: enrolments.filter((item: any) => item.batch_id === batch.id)
        .map((item: any) => ({ ...item, student: studentById.get(item.student_profile_id) ?? null })),
      timetable: timetables.filter((item: any) => item.batch_id === batch.id),
      sessions: sessions.filter((item: any) => item.batch_id === batch.id),
    }));

    return respond({
      success: true,
      data: {
        instructor: { full_name: profile.full_name, department: profile.department },
        organisation: { name: organisation.name, timezone: organisation.timezone },
        assignments: assignments ?? [],
        batches: batchData,
        attendance,
      },
    }, 200, origin);
  } catch (error) {
    console.error("Unexpected instructor workspace error", error instanceof Error ? error.message : "unknown");
    return fail("INTERNAL_ERROR", "An unexpected error occurred while loading your workspace.", 500, req.headers.get("Origin"));
  }
});