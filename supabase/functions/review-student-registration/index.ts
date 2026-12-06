import { requireAdmin } from "../_shared/auth.ts";
import { errorResponse, handlePreflight, isUuid, jsonResponse, rejectDisallowedOrigin } from "../_shared/http.ts";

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

    const { supabaseAdmin, reviewer } = auth.value;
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
    const { data: result, error: reviewError } = await supabaseAdmin.rpc("review_student_registration", {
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
    if (decision === "approve" && (!studentNumber || !/^ONT-\\d{2}-\\d{3,}$/.test(studentNumber))) {
      console.error("Registration RPC returned no valid student number for an approval");
      return errorResponse("INVALID_REVIEW_RESULT", "The approval result could not be confirmed.", 500, origin);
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
