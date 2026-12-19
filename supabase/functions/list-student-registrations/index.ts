import { createClient } from "npm:@supabase/supabase-js@2";

type Reviewer = { id: string; role: "admin" | "super_admin" | "instructor"; organisation_id: string | null };
type AuthResult = { value: { supabaseAdmin: ReturnType<typeof createClient>; reviewer: Reviewer }; response?: never } | { value?: never; response: Response };

const configuredOrigins = (Deno.env.get("CORS_ALLOWED_ORIGINS") ?? "").split(",").map(x => x.trim()).filter(Boolean);
const allowedOrigins = configuredOrigins.length ? configuredOrigins : [
  "https://ntrack-pkwhhxn4z-matech2.vercel.app",
  "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app",
];
function isOriginAllowed(origin: string | null): boolean { return !origin || allowedOrigins.includes(origin); }
function corsHeaders(origin: string | null): Record<string,string> {
  const h: Record<string,string> = { "Vary":"Origin", "Access-Control-Allow-Methods":"GET, POST, OPTIONS", "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info", "Access-Control-Max-Age":"86400" };
  if (origin && isOriginAllowed(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
}
function jsonResponse(body: unknown, status: number, origin: string | null): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" } });
}
function errorResponse(code:string,message:string,status:number,origin:string|null):Response { return jsonResponse({success:false,error:{code,message}},status,origin); }
function handlePreflight(req:Request):Response|null {
  if(req.method!=="OPTIONS") return null;
  const origin=req.headers.get("Origin");
  if(!isOriginAllowed(origin)) return jsonResponse({success:false,error:{code:"ORIGIN_NOT_ALLOWED",message:"Origin is not allowed."}},403,null);
  return new Response(null,{status:204,headers:corsHeaders(origin)});
}
function rejectDisallowedOrigin(req:Request):Response|null {
  const origin=req.headers.get("Origin");
  return isOriginAllowed(origin)?null:jsonResponse({success:false,error:{code:"ORIGIN_NOT_ALLOWED",message:"Origin is not allowed."}},403,null);
}
function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
async function requireAdmin(req: Request, origin: string | null): Promise<AuthResult> {
  const match=(req.headers.get("Authorization")??"").match(/^Bearer\s+(.+)$/i);
  if(!match?.[1]) return {response:errorResponse("UNAUTHENTICATED","A valid signed-in session is required.",401,origin)};
  const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service) { console.error("Registration auth configuration is incomplete"); return {response:errorResponse("AUTH_CONFIGURATION_ERROR","Registration review is temporarily unavailable.",500,origin)}; }
  const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data:userData,error:userError}=await authClient.auth.getUser(match[1]);
  if(userError||!userData.user) { console.error("Registration access-token verification failed",userError?.name??"missing_user"); return {response:errorResponse("UNAUTHENTICATED","Your sign-in session could not be verified. Please sign in again.",401,origin)}; }
  const supabaseAdmin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const {data:profile,error:profileError}=await supabaseAdmin.from("profiles").select("id,role,organisation_id,is_active").eq("id",userData.user.id).maybeSingle();
  if(profileError) { console.error("Registration endpoint profile lookup failed",profileError.code); return {response:errorResponse("AUTHORIZATION_CHECK_FAILED","Unable to verify account permissions.",500,origin)}; }
  if(!profile||profile.is_active!==true) return {response:errorResponse("ACCOUNT_INACTIVE","This account is not active.",403,origin)};
  if(profile.role!=="admin"&&profile.role!=="super_admin"&&profile.role!=="instructor") return {response:errorResponse("FORBIDDEN","You do not have permission to review student registrations.",403,origin)};
  if(profile.role==="admin"||profile.role==="instructor") {
    const {data:organisation,error:organisationError}=await supabaseAdmin.from("organisations").select("id").eq("slug","ontels-academy").maybeSingle();
    if(organisationError||!organisation||profile.organisation_id!==organisation.id) return {response:errorResponse("FORBIDDEN","This account is not assigned to OnTels Academy.",403,origin)};
  }
  return {value:{supabaseAdmin,reviewer:{id:profile.id,role:profile.role,organisation_id:profile.organisation_id}}};
}


function lagosDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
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
    let query = supabaseAdmin.from("student_registrations")
      .select("id, profile_id, organisation_id, programme_name, selected_course_names, status, submitted_at, rejection_reason, created_at", { count: "exact" })
      .in("status", ["pending", "review_required"])
      .order("created_at", { ascending: true });

    if (reviewer.role === "admin" || reviewer.role === "instructor") {
      query = query.eq("organisation_id", reviewer.organisation_id!);
      if (organisationFilter) {
        return errorResponse("FORBIDDEN_FILTER", "Administrators and instructors cannot choose an organisation.", 403, origin);
      }
    } else if (organisationFilter) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organisationFilter)) {
        return errorResponse("INVALID_ORGANISATION", "organisation_id must be a valid UUID.", 400, origin);
      }
      query = query.eq("organisation_id", organisationFilter);
    }

    if (reviewer.role === "instructor") {
      const today = lagosDate();
      const { data: assignments, error: assignmentError } = await supabaseAdmin.from("batch_instructors")
        .select("batch_id")
        .eq("instructor_profile_id", reviewer.id)
        .eq("status", "active")
        .lte("starts_on", today)
        .or(`ends_on.is.null,ends_on.gte.${today}`);
      if (assignmentError) {
        console.error("Instructor assignment lookup failed", assignmentError.code);
        return errorResponse("ASSIGNMENT_LOOKUP_FAILED", "Unable to verify instructor assignments.", 500, origin);
      }
      const batchIds = [...new Set((assignments ?? []).map((row: { batch_id: string }) => row.batch_id))];
      if (batchIds.length === 0) {
        return jsonResponse({ success: true, data: [], pagination: { page, limit, total: 0, total_pages: 0 } }, 200, origin);
      }
      const { data: batches, error: batchError } = await supabaseAdmin.from("training_batches")
        .select("course_id")
        .in("id", batchIds)
        .in("status", ["planned", "active"]);
      if (batchError) {
        console.error("Instructor batch lookup failed", batchError.code);
        return errorResponse("BATCH_LOOKUP_FAILED", "Unable to verify assigned batches.", 500, origin);
      }
      const courseIds = [...new Set((batches ?? []).map((row: { course_id: string }) => row.course_id))];
      if (courseIds.length === 0) {
        return jsonResponse({ success: true, data: [], pagination: { page, limit, total: 0, total_pages: 0 } }, 200, origin);
      }
      const { data: courseRegistrations, error: courseError } = await supabaseAdmin.from("student_registration_courses")
        .select("registration_id")
        .in("course_id", courseIds);
      if (courseError) {
        console.error("Instructor registration course lookup failed", courseError.code);
        return errorResponse("COURSE_REGISTRATION_LOOKUP_FAILED", "Unable to load assigned-course registrations.", 500, origin);
      }
      const registrationIds = [...new Set((courseRegistrations ?? []).map((row: { registration_id: string }) => row.registration_id))];
      if (registrationIds.length === 0) {
        return jsonResponse({ success: true, data: [], pagination: { page, limit, total: 0, total_pages: 0 } }, 200, origin);
      }
      query = query.in("id", registrationIds);
    }

    const from = (page - 1) * limit;
    const { data: registrations, error, count } = await query.range(from, from + limit - 1);
    if (error) {
      console.error("Student registration list query failed", error.code);
      return errorResponse("REGISTRATION_LIST_FAILED", "Unable to load student registrations.", 500, origin);
    }

    const profileIds = (registrations ?? []).map((row: { profile_id: string }) => row.profile_id);
    const { data: profiles, error: profileError } = profileIds.length
      ? await supabaseAdmin.from("profiles")
          .select("id, full_name, email, phone, created_at, approval_status")
          .in("id", profileIds)
      : { data: [], error: null };
    if (profileError) {
      console.error("Student registration profile lookup failed", profileError.code);
      return errorResponse("PROFILE_LOOKUP_FAILED", "Unable to load registration profile details.", 500, origin);
    }
    const profileById = new Map<string, { id: string; full_name: string; email: string; phone: string | null; created_at: string; approval_status: string }>((profiles ?? []).map((profile: {
      id: string; full_name: string; email: string; phone: string | null; created_at: string; approval_status: string;
    }) => [profile.id, profile]));

    const data = (registrations ?? []).flatMap((row: { id: string; profile_id: string; programme_name: string | null; selected_course_names: string[]; status: string; submitted_at: string | null; rejection_reason: string | null }) => {
      const profile = profileById.get(row.profile_id);
      if (!profile) return [];
      return [{
        profile_id: row.profile_id,
        registration_id: row.id,
        programme: row.programme_name,
        courses: row.selected_course_names ?? [],
        registration_status: row.status,
        rejection_reason: row.rejection_reason,
        full_name: profile.full_name,
        email: profile.email,
        registered_at: row.submitted_at ?? profile.created_at,
        approval_status: profile.approval_status === "review_required" && Boolean(profile.phone?.trim() && row.programme_name?.trim() && (row.selected_course_names ?? []).some((course: string) => course.trim())) ? "pending" : profile.approval_status,
      }];
    });

    return jsonResponse({
      success: true,
      data,
      pagination: { page, limit, total: count ?? 0, total_pages: Math.ceil((count ?? 0) / limit) },
    }, 200, origin);
  } catch (error) {
    console.error("Unexpected student registration list error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
