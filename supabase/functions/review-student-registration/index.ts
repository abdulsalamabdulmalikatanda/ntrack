import { createClient } from "npm:@supabase/supabase-js@2";

type Reviewer = { id: string; role: "admin" | "super_admin" | "instructor"; organisation_id: string | null };
type AuthResult = { value: { supabaseAdmin: ReturnType<typeof createClient>; reviewerClient: ReturnType<typeof createClient>; reviewer: Reviewer }; response?: never } | { value?: never; response: Response };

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
  const reviewerClient=createClient(url,anon,{global:{headers:{Authorization:`Bearer ${match[1]}`}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  return {value:{supabaseAdmin,reviewerClient,reviewer:{id:profile.id,role:profile.role,organisation_id:profile.organisation_id}}};
}


const ALLOWED_KEYS = new Set(["student_profile_id", "decision", "rejection_reason"]);

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  const origin = req.headers.get("Origin");
  const originError = rejectDisallowedOrigin(req);
  if (originError) return originError;
  if (req.method !== "POST") return errorResponse("METHOD_NOT_ALLOWED", "Use POST for this endpoint.", 405, origin);

  try {
    const auth = await requireAdmin(req, origin);
    if (auth.response) return auth.response;

    let body: unknown;
    try { body = await req.json(); }
    catch { return errorResponse("INVALID_JSON", "Request body must be valid JSON.", 400, origin); }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return errorResponse("INVALID_BODY", "Request body must be a JSON object.", 400, origin);
    }
    const input = body as Record<string, unknown>;
    if (Object.keys(input).some((key) => !ALLOWED_KEYS.has(key))) {
      return errorResponse("UNEXPECTED_FIELDS", "Request contains unsupported fields.", 400, origin);
    }
    if (!isUuid(input.student_profile_id)) {
      return errorResponse("INVALID_PROFILE_ID", "student_profile_id must be a valid UUID.", 400, origin);
    }
    if (input.decision !== "approved" && input.decision !== "rejected") {
      return errorResponse("INVALID_DECISION", "decision must be approved or rejected.", 400, origin);
    }

    let rejectionReason: string | null = null;
    if (input.decision === "rejected") {
      if (typeof input.rejection_reason !== "string") {
        return errorResponse("REJECTION_REASON_REQUIRED", "A rejection reason is required.", 400, origin);
      }
      rejectionReason = input.rejection_reason.trim();
      if (rejectionReason.length < 10 || rejectionReason.length > 500) {
        return errorResponse("INVALID_REJECTION_REASON", "Rejection reason must be between 10 and 500 characters.", 400, origin);
      }
    } else if (input.rejection_reason !== undefined && input.rejection_reason !== null) {
      return errorResponse("UNEXPECTED_REJECTION_REASON", "Do not include a rejection reason when approving.", 400, origin);
    }

    const { supabaseAdmin, reviewerClient, reviewer } = auth.value;
    const { data: registration, error: registrationError } = await supabaseAdmin.from("student_registrations")
      .select("id, profile_id, organisation_id, status")
      .eq("profile_id", input.student_profile_id)
      .maybeSingle();
    if (registrationError) {
      console.error("Student registration lookup failed", registrationError.code);
      return errorResponse("REGISTRATION_LOOKUP_FAILED", "Unable to verify the registration.", 500, origin);
    }
    if (!registration || (reviewer.role !== "super_admin" && registration.organisation_id !== reviewer.organisation_id)) {
      return errorResponse("NOT_FOUND", "Student registration was not found.", 404, origin);
    }
    if (registration.status !== "pending" && registration.status !== "review_required") {
      return errorResponse("ALREADY_REVIEWED", "This registration is no longer pending review.", 409, origin);
    }

    const decision = input.decision === "approved" ? "approve" : "reject";
    const { data: result, error: reviewError } = await reviewerClient.rpc("review_student_registration", {
      p_registration_id: registration.id,
      p_decision: decision,
      p_reason: rejectionReason,
    });

    if (reviewError) {
      console.error("Student registration review RPC failed", reviewError.code);
      if (reviewError.code === "55000") return errorResponse("REVIEW_CONFLICT", "The registration changed or is no longer eligible for this decision.", 409, origin);
      if (reviewError.code === "42501") return errorResponse("FORBIDDEN", "You are not authorised to review this registration.", 403, origin);
      if (reviewError.code === "P0002") return errorResponse("NOT_FOUND", "Student registration was not found.", 404, origin);
      if (reviewError.code === "23505") return errorResponse("STUDENT_RECORD_EXISTS", "A student record already exists for this account.", 409, origin);
      if (reviewError.code === "23514" || reviewError.code === "22023") return errorResponse("INVALID_REVIEW_INPUT", "The registration is incomplete or the review input is invalid.", 400, origin);
      return errorResponse("REVIEW_FAILED", "Unable to complete the registration review.", 500, origin);
    }

    const row = Array.isArray(result) ? result[0] : result;
    const studentNumber = row && typeof row === "object" && "student_number" in row
      ? (row as { student_number?: string | null }).student_number ?? null
      : null;
    if (decision === "approve" && (!studentNumber || !/^ONT-\d{2}-\d{3,}$/.test(studentNumber))) {
      console.error("Registration RPC returned no valid student number for an approval");
      return errorResponse("INVALID_REVIEW_RESULT", "The approval result could not be confirmed.", 500, origin);
    }

    // The database trigger has already committed the notification to the outbox.
    // Dispatch a batch immediately; send failures do not roll back the review.
    const internalWorkerKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (internalWorkerKey && supabaseUrl) {
      try {
        const workerResponse = await fetch(`${supabaseUrl}/functions/v1/notification-worker`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-internal-worker-key": internalWorkerKey },
          body: JSON.stringify({ limit: 10 }),
          signal: AbortSignal.timeout(15000),
        });
        if (!workerResponse.ok) { const responseText = await workerResponse.text().catch(() => ""); console.error("Notification worker returned non-success status", workerResponse.status, responseText.slice(0, 500)); }
      } catch (dispatchError) {
        console.error("Notification worker dispatch failed", dispatchError instanceof Error ? dispatchError.name : "unknown");
      }
    } else {
      console.error("Notification worker dispatch credentials or Supabase URL are missing");
    }

    return jsonResponse({
      success: true,
      message: decision === "approve" ? "Student registration approved." : "Student registration rejected.",
      data: {
        student_profile_id: input.student_profile_id,
        student_id: studentNumber,
        approval_status: input.decision,
      },
    }, 200, origin);
  } catch (error) {
    console.error("Unexpected student registration review error", error instanceof Error ? error.name : "unknown");
    return errorResponse("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
