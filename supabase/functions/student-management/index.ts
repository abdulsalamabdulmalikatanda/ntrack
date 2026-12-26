import { createClient } from "npm:@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app";
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin === APP_URL ? origin : APP_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
});
const reply = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: headers(origin) });
const fail = (code: string, message: string, status: number, origin: string | null) =>
  reply({ success: false, error: { code, message } }, status, origin);

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (origin && origin !== APP_URL && !/^https:\/\/ntrack-[a-z0-9-]+-matech2\.vercel\.app$/.test(origin))
    return fail("ORIGIN_NOT_ALLOWED", "This application origin is not allowed.", 403, origin);
  if (req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use POST.", 405, origin);

  try {
    const token = (req.headers.get("Authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return fail("UNAUTHENTICATED", "A signed-in session is required.", 401, origin);
    const authClient = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return fail("UNAUTHENTICATED", "Please sign in again.", 401, origin);

    const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: actor, error: actorError } = await admin.from("profiles")
      .select("id, role, organisation_id, is_active").eq("id", authData.user.id).maybeSingle();
    if (actorError || !actor || actor.is_active !== true || !["admin", "super_admin"].includes(actor.role))
      return fail("FORBIDDEN", "An active Admin or Super Admin account is required.", 403, origin);

    const { data: org, error: orgError } = await admin.from("organisations")
      .select("id").eq("slug", "ontels-academy").eq("is_active", true).single();
    if (orgError || !org) return fail("ORG_NOT_FOUND", "OnTels Academy is not configured.", 500, origin);
    if (actor.organisation_id !== org.id)
      return fail("FORBIDDEN", "You are not assigned to this institution.", 403, origin);

    const body = await req.json().catch(() => null) as {
      action?: string; student_id?: string; full_name?: string; phone?: string; status?: string; reason?: string;
    } | null;
    if (!body?.action || !body.student_id) return fail("INVALID_BODY", "A valid student action and student ID are required.", 400, origin);

    const { data: target, error: targetError } = await admin.from("student_profiles")
      .select("profile_id, student_number, status, organisation_id")
      .eq("profile_id", body.student_id).eq("organisation_id", org.id).maybeSingle();
    if (targetError || !target) return fail("STUDENT_NOT_FOUND", "The student record could not be found.", 404, origin);

    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("id, full_name, phone, email, is_active, role, deleted_at")
      .eq("id", target.profile_id).eq("role", "student").maybeSingle();
    if (profileError || !profile) return fail("STUDENT_NOT_FOUND", "The student profile could not be found.", 404, origin);

    if (body.action === "delete_student_account") {
      if (actor.role !== "super_admin")
        return fail("FORBIDDEN", "Only a Super Admin can permanently delete a student account.", 403, origin);

      const placeholderEmail = "deleted+" + profile.id + "@deleted.invalid";
      const now = new Date().toISOString();

      const { error: banError } = await admin.auth.admin.updateUserById(profile.id, { ban_duration: "876000h" });
      if (banError) {
        console.error("Student sign-in block failed", banError.message);
        return fail("ACCESS_BLOCK_FAILED", "Student sign-in could not be blocked, so no deletion was performed.", 502, origin);
      }

      // Disable access and anonymise the retained academic identity first.
      // Keep deleted_at null until Auth deletion succeeds so a failed attempt can be retried.
      const { error: profileAnonymiseError } = await admin.from("profiles").update({
        full_name: "Deleted Student", email: placeholderEmail, phone: null, avatar_url: null, department: null,
        is_active: false, approval_status: "rejected",
        approval_rejection_reason: "Account deleted by institution administrator.", updated_at: now,
      }).eq("id", profile.id).eq("organisation_id", org.id);
      if (profileAnonymiseError) {
        console.error("Student anonymisation failed", profileAnonymiseError.code);
        return fail("ANONYMISATION_FAILED", "Student details could not be anonymised. No login was removed.", 500, origin);
      }

      const { error: studentStatusError } = await admin.from("student_profiles").update({ status: "withdrawn" })
        .eq("profile_id", profile.id).eq("organisation_id", org.id);
      if (studentStatusError) {
        console.error("Student withdrawal status update failed", studentStatusError.code);
        return fail("STUDENT_STATUS_FAILED", "Student details were anonymised, but the academic status needs a retry.", 500, origin);
      }

      const { error: qrError } = await admin.from("qr_tokens").update({ revoked_at: now })
        .eq("student_profile_id", profile.id).is("revoked_at", null);
      if (qrError) console.error("Student QR token revocation failed", qrError.code);
      const { error: deviceError } = await admin.from("device_registrations").delete().eq("profile_id", profile.id);
      if (deviceError) console.error("Student device cleanup failed", deviceError.code);
      const { error: notificationEmailError } = await admin.from("absence_notifications").update({
        recipient_email: placeholderEmail, updated_at: now,
      }).eq("student_profile_id", profile.id);
      if (notificationEmailError) console.error("Student notification email anonymisation failed", notificationEmailError.code);
      const { error: notificationCancelError } = await admin.from("absence_notifications").update({
        status: "cancelled", processing_started_at: null, updated_at: now,
      }).eq("student_profile_id", profile.id).in("status", ["queued", "processing"]);
      if (notificationCancelError) console.error("Student pending notification cancellation failed", notificationCancelError.code);

      // The migration detaches profiles from auth.users, allowing Auth removal without deleting academic history.
      const { data: authTarget, error: authLookupError } = await admin.auth.admin.getUserById(profile.id);
      if (authLookupError)
        return fail("AUTH_LOOKUP_FAILED", "Student details are anonymised and access is disabled, but login removal needs to be retried.", 502, origin);
      if (authTarget.user) {
        const { error: authDeleteError } = await admin.auth.admin.deleteUser(profile.id);
        if (authDeleteError) {
          console.error("Student Auth deletion failed", authDeleteError.message);
          return fail("AUTH_DELETE_PENDING", "Student details are anonymised and access is disabled, but login removal needs to be retried.", 502, origin);
        }
      }

      const { error: markDeletedError } = await admin.from("profiles").update({
        deleted_at: now, deleted_by: actor.id, updated_at: now,
      }).eq("id", profile.id).eq("organisation_id", org.id);
      if (markDeletedError) {
        console.error("Student deleted marker update failed", markDeletedError.code);
        return fail("DELETION_MARKER_PENDING", "The login was removed and academic history was preserved, but the final deletion marker needs review.", 500, origin);
      }

      const { error: auditError } = await admin.from("audit_logs").insert({
        organisation_id: org.id, actor_profile_id: actor.id, actor_role: actor.role,
        action: "student_account.deleted", entity_type: "profile", entity_id: profile.id,
        outcome: "success", reason: (body.reason ?? "").trim() || null,
        metadata: { student_number: target.student_number, academic_history_retained: true },
      });
      if (auditError) console.error("Student deletion audit failed", auditError.code);
      return reply({ success: true, data: { student_id: profile.id, status: "deleted" } }, 200, origin);
    }

    if (body.action === "update_student") {
      const fullName = (body.full_name ?? "").trim();
      const phone = (body.phone ?? "").trim();
      if (fullName.length < 2 || fullName.length > 160) return fail("INVALID_NAME", "Enter a full name between 2 and 160 characters.", 400, origin);
      if (phone.length > 30) return fail("INVALID_PHONE", "Phone number must be 30 characters or fewer.", 400, origin);
      const { error } = await admin.from("profiles").update({
        full_name: fullName, phone: phone || null, updated_at: new Date().toISOString(),
      }).eq("id", profile.id).eq("organisation_id", org.id);
      if (error) return fail("UPDATE_FAILED", "Unable to save student details.", 500, origin);
      const { error: auditError } = await admin.from("audit_logs").insert({
        organisation_id: org.id, actor_profile_id: actor.id, actor_role: actor.role,
        action: "student_account.updated", entity_type: "profile", entity_id: profile.id,
        outcome: "success", metadata: { changed_fields: ["full_name", "phone"] },
      });
      if (auditError) console.error("Student update audit failed", auditError.code);
      return reply({ success: true, data: { student_id: profile.id, full_name: fullName, phone } }, 200, origin);
    }

    if (body.action === "set_student_status") {
      if (!["active", "suspended"].includes(body.status ?? ""))
        return fail("INVALID_STATUS", "Choose Active or Suspended.", 400, origin);
      const active = body.status === "active";
      if (target.status === "graduated" || target.status === "withdrawn")
        return fail("STATUS_LOCKED", "Graduated or withdrawn student records cannot be reactivated here.", 409, origin);
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(profile.id, {
        ban_duration: active ? "none" : "876000h",
      });
      if (authUpdateError) return fail("ACCESS_UPDATE_FAILED", "Unable to update student sign-in access.", 502, origin);
      const { error: studentUpdateError } = await admin.from("student_profiles")
        .update({ status: active ? "active" : "suspended" })
        .eq("profile_id", profile.id).eq("organisation_id", org.id);
      if (studentUpdateError) {
        await admin.auth.admin.updateUserById(profile.id, { ban_duration: active ? "876000h" : "none" });
        return fail("STATUS_UPDATE_FAILED", "The student status could not be saved.", 500, origin);
      }
      const { error: profileUpdateError } = await admin.from("profiles")
        .update({ is_active: active, updated_at: new Date().toISOString() })
        .eq("id", profile.id).eq("organisation_id", org.id);
      if (profileUpdateError) {
        console.error("Student profile active flag update failed", profileUpdateError.code);
        return fail("STATUS_SYNC_WARNING", "Student status changed, but the profile access flag needs review.", 500, origin);
      }
      const { error: auditError } = await admin.from("audit_logs").insert({
        organisation_id: org.id, actor_profile_id: actor.id, actor_role: actor.role,
        action: active ? "student_account.reactivated" : "student_account.suspended",
        entity_type: "profile", entity_id: profile.id, outcome: "success",
        reason: (body.reason ?? "").trim() || null,
        metadata: { student_number: target.student_number },
      });
      if (auditError) console.error("Student status audit failed", auditError.code);
      return reply({ success: true, data: { student_id: profile.id, status: active ? "active" : "suspended" } }, 200, origin);
    }
    return fail("INVALID_ACTION", "This student management action is not supported.", 400, origin);
  } catch (error) {
    console.error("Student management request failed", error instanceof Error ? error.name : "unknown");
    return fail("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});