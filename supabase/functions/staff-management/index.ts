import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_URL = "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app";
const allowedOrigins = new Set([APP_URL]);
const isAllowedOrigin = (origin: string | null) => !origin || allowedOrigins.has(origin) || /^https:\/\/ntrack-[a-z0-9-]+-matech2\.vercel\.app$/.test(origin);
const headers = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && isAllowedOrigin(origin) ? origin : APP_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
});
function reply(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}
function fail(code: string, message: string, status: number, origin: string | null) {
  return reply({ success: false, error: { code, message } }, status, origin);
}
async function audit(admin: ReturnType<typeof createClient>, orgId: string, actor: { id: string; role: string }, action: string, entityType: string, entityId: string, metadata: Record<string, unknown> = {}) {
  const { error } = await admin.from("audit_logs").insert({
    organisation_id: orgId, actor_profile_id: actor.id, actor_role: actor.role,
    action, entity_type: entityType, entity_id: entityId, outcome: "success", metadata,
  });
  if (error) console.error("Staff audit insert failed", error.code);
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (origin && !isAllowedOrigin(origin)) return fail("ORIGIN_NOT_ALLOWED", "This application origin is not allowed.", 403, origin);
  if (req.method !== "GET" && req.method !== "POST") return fail("METHOD_NOT_ALLOWED", "Use GET or POST.", 405, origin);
  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return fail("UNAUTHENTICATED", "A valid signed-in session is required.", 401, origin);
    const authClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await authClient.auth.getUser(match[1]);
    if (authError || !authData.user || !authData.user.email_confirmed_at) return fail("UNAUTHENTICATED", "Please sign in with a verified email address.", 401, origin);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: actor, error: actorError } = await admin.from("profiles").select("id, role, organisation_id, is_active").eq("id", authData.user.id).maybeSingle();
    if (actorError || !actor || actor.is_active !== true || !["super_admin", "admin"].includes(actor.role)) return fail("FORBIDDEN", "An active institutional administrator account is required.", 403, origin);
    const { data: org, error: orgError } = await admin.from("organisations").select("id").eq("slug", "ontels-academy").eq("is_active", true).single();
    if (orgError || !org) return fail("ORG_NOT_FOUND", "OnTels Academy is not configured.", 500, origin);
    if (actor.role === "admin" && actor.organisation_id !== org.id) return fail("FORBIDDEN", "You are not assigned to this institution.", 403, origin);

    if (req.method === "GET") {
      const requestedRole = new URL(req.url).searchParams.get("role") ?? "admin";
      if (!["admin", "instructor"].includes(requestedRole)) return fail("INVALID_ROLE", "Only Admin and Instructor directories are supported.", 400, origin);
      if (requestedRole === "admin" && actor.role !== "super_admin") return fail("FORBIDDEN", "Only Super Admins can view the Admin directory.", 403, origin);
      const { data: profiles, error: profileError } = await admin.from("profiles").select("id, full_name, email, phone, department, is_active, created_at").eq("organisation_id", org.id).eq("role", requestedRole).order("created_at", { ascending: false }).limit(200);
      if (profileError) return fail("DIRECTORY_FAILED", "Unable to load staff accounts.", 500, origin);
      const emails = (profiles ?? []).map((p: { email: string }) => p.email);
      const profileIds = (profiles ?? []).map((p: { id: string }) => p.id);
      const { data: digitalIds, error: digitalIdError } = profileIds.length
        ? await admin.from("digital_id_cards").select("profile_id, id_number, status").in("profile_id", profileIds)
        : { data: [], error: null };
      if (digitalIdError) return fail("DIGITAL_ID_LOOKUP_FAILED", "Unable to load instructor identity numbers.", 500, origin);
      const digitalIdByProfile = new Map((digitalIds ?? []).map((item: { profile_id: string; id_number: string; status: string }) => [item.profile_id, item]));
      const { data: invitations, error: invitationError } = emails.length
        ? await admin.from("account_invitations").select("id, email, status, expires_at, accepted_at, created_at").eq("organisation_id", org.id).eq("invited_role", requestedRole).in("email", emails).order("created_at", { ascending: false })
        : { data: [], error: null };
      if (invitationError) return fail("INVITATION_LOOKUP_FAILED", "Unable to load invitation states.", 500, origin);
      const latestByEmail = new Map<string, { id: string; status: string; expires_at: string }>();
      for (const item of invitations ?? []) if (!latestByEmail.has(item.email)) latestByEmail.set(item.email, item);
      const assignedBatchesByInstructor = new Map<string, string[]>();
      if (requestedRole === "instructor" && profileIds.length) {
        const { data: assignments, error: assignmentError } = await admin
          .from("batch_instructors")
          .select("instructor_profile_id, batch_id, assignment_role, status")
          .eq("organisation_id", org.id)
          .eq("status", "active")
          .in("instructor_profile_id", profileIds);
        if (assignmentError) return fail("ASSIGNMENT_LOOKUP_FAILED", "Unable to load instructor teaching assignments.", 500, origin);
        const batchIds = [...new Set((assignments ?? []).map((item: { batch_id: string }) => item.batch_id))];
        const { data: batches, error: batchError } = batchIds.length
          ? await admin.from("training_batches").select("id, display_name, batch_code, course_id, status").eq("organisation_id", org.id).in("id", batchIds)
          : { data: [], error: null };
        if (batchError) return fail("BATCH_LOOKUP_FAILED", "Unable to load assigned training batches.", 500, origin);
        const courseIds = [...new Set((batches ?? []).map((item: { course_id: string }) => item.course_id))];
        const { data: courses, error: courseError } = courseIds.length
          ? await admin.from("courses").select("id, code, title").eq("organisation_id", org.id).in("id", courseIds)
          : { data: [], error: null };
        if (courseError) return fail("COURSE_LOOKUP_FAILED", "Unable to load assigned course details.", 500, origin);
        const batchById = new Map((batches ?? []).map((item: { id: string; display_name: string; batch_code: string; course_id: string; status: string }) => [item.id, item]));
        const courseById = new Map((courses ?? []).map((item: { id: string; code: string; title: string }) => [item.id, item]));
        for (const assignment of assignments ?? []) {
          const batch = batchById.get(assignment.batch_id);
          if (!batch || batch.status !== "active") continue;
          const course = courseById.get(batch.course_id);
          const label = [batch.display_name || batch.batch_code, course ? course.code + " · " + course.title : null].filter(Boolean).join(" — ");
          const current = assignedBatchesByInstructor.get(assignment.instructor_profile_id) ?? [];
          current.push(label);
          assignedBatchesByInstructor.set(assignment.instructor_profile_id, current);
        }
      }
      const data = (profiles ?? []).map((p: { id: string; full_name: string; email: string; phone: string | null; department: string | null; is_active: boolean; created_at: string }) => {
        const invitation = latestByEmail.get(p.email);
        const expired = invitation?.status === "pending" && new Date(invitation.expires_at).getTime() <= Date.now();
        const status = !p.is_active ? "Suspended" : invitation?.status === "pending" && !expired ? "Invited" : invitation?.status === "revoked" || expired ? "Invitation expired" : "Active";
        const digitalId = digitalIdByProfile.get(p.id);
        const assignedBatches = assignedBatchesByInstructor.get(p.id) ?? [];
        return {
          id: p.id,
          staff_id: requestedRole === "instructor" ? digitalId?.id_number ?? null : null,
          full_name: p.full_name,
          email: p.email,
          phone: p.phone ?? "",
          department: p.department ?? "",
          is_active: p.is_active,
          status,
          created_at: p.created_at,
          invitation_id: invitation?.id ?? null,
          assigned_batches: assignedBatches,
          assigned_batch_count: assignedBatches.length,
        };
      });
      return reply({ success: true, data }, 200, origin);
    }

    const body = await req.json().catch(() => null) as { action?: string; email?: string; full_name?: string; phone?: string; department?: string; invited_role?: string; profile_id?: string; status?: string; invitation_id?: string } | null;
    if (!body) return fail("INVALID_BODY", "A valid JSON request body is required.", 400, origin);
    const action = body.action ?? "invite";
    if (action !== "invite") {
      const targetRole = body.invited_role ?? "admin";
      if (targetRole === "admin" && actor.role !== "super_admin") return fail("FORBIDDEN", "Only a Super Admin can manage Admin accounts.", 403, origin);
      if (targetRole === "instructor" && !["admin", "super_admin"].includes(actor.role)) return fail("FORBIDDEN", "Only institutional administrators can manage instructors.", 403, origin);
      if (!["admin", "instructor"].includes(targetRole)) return fail("INVALID_ROLE", "Choose a valid staff role.", 400, origin);
    }

    if (action === "update_instructor") {
      const profileId = (body.profile_id ?? "").trim();
      const fullName = (body.full_name ?? "").trim();
      const email = (body.email ?? "").trim().toLowerCase();
      const phone = (body.phone ?? "").trim();
      const department = (body.department ?? "").trim();
      if (!profileId || fullName.length < 2 || fullName.length > 160) return fail("INVALID_DETAILS", "Enter a valid full name.", 400, origin);
      if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 254) return fail("INVALID_EMAIL", "Enter a valid email address.", 400, origin);
      if (phone && (phone.length < 7 || phone.length > 30)) return fail("INVALID_PHONE", "Enter a valid phone number.", 400, origin);
      if (department.length < 2 || department.length > 120) return fail("INVALID_DEPARTMENT", "Enter a valid department.", 400, origin);
      const { data: target } = await admin.from("profiles").select("id, email").eq("id", profileId).eq("organisation_id", org.id).eq("role", "instructor").maybeSingle();
      if (!target) return fail("ACCOUNT_NOT_FOUND", "The instructor account could not be found.", 404, origin);
      const { data: duplicate } = await admin.from("profiles").select("id").eq("email", email).neq("id", profileId).maybeSingle();
      if (duplicate) return fail("EMAIL_IN_USE", "Another account already uses this email address.", 409, origin);
      if (email !== target.email) {
        const { error: authUpdateError } = await admin.auth.admin.updateUserById(profileId, { email });
        if (authUpdateError) return fail("EMAIL_UPDATE_FAILED", "The email address could not be updated. No profile changes were saved.", 502, origin);
      }
      const { error: updateError } = await admin.from("profiles").update({ full_name: fullName, phone: phone || null, department, updated_at: new Date().toISOString() }).eq("id", profileId).eq("organisation_id", org.id).eq("role", "instructor");
      if (updateError) return fail("UPDATE_FAILED", "Unable to save instructor details.", 500, origin);
      await audit(admin, org.id, actor, "instructor_account.updated", "profile", profileId, { changed_fields: ["full_name", "email", "phone", "department"] });
      return reply({ success: true, data: { profile_id: profileId, email_change_pending: email !== target.email } }, 200, origin);
    }

    if (action === "set_instructor_status") {
      const profileId = (body.profile_id ?? "").trim();
      const status = body.status;
      if (!profileId || !["active", "suspended"].includes(status ?? "")) return fail("INVALID_STATUS", "Choose a valid account status.", 400, origin);
      const { data: target } = await admin.from("profiles").select("id").eq("id", profileId).eq("organisation_id", org.id).eq("role", "instructor").maybeSingle();
      if (!target) return fail("ACCOUNT_NOT_FOUND", "The instructor account could not be found.", 404, origin);
      const active = status === "active";
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(profileId, { ban_duration: active ? "none" : "876000h" });
      if (authUpdateError) return fail("STATUS_UPDATE_FAILED", "Unable to update the instructor's sign-in access.", 502, origin);
      const { error: profileUpdateError } = await admin.from("profiles").update({ is_active: active, updated_at: new Date().toISOString() }).eq("id", profileId).eq("organisation_id", org.id).eq("role", "instructor");
      if (profileUpdateError) return fail("STATUS_UPDATE_FAILED", "Sign-in access changed, but instructor status could not be saved. Contact support.", 500, origin);
      await audit(admin, org.id, actor, active ? "instructor_account.reactivated" : "instructor_account.suspended", "profile", profileId, {});
      return reply({ success: true, data: { profile_id: profileId, status } }, 200, origin);
    }

    if (action === "update_admin") {
      const profileId = (body.profile_id ?? "").trim();
      const fullName = (body.full_name ?? "").trim();
      const email = (body.email ?? "").trim().toLowerCase();
      const phone = (body.phone ?? "").trim();
      if (!profileId || fullName.length < 2 || fullName.length > 160) return fail("INVALID_DETAILS", "Enter a valid full name.", 400, origin);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail("INVALID_EMAIL", "Enter a valid email address.", 400, origin);
      if (phone.length < 7 || phone.length > 30) return fail("INVALID_PHONE", "Enter a valid phone number.", 400, origin);
      const { data: target } = await admin.from("profiles").select("id, email, role, organisation_id").eq("id", profileId).eq("organisation_id", org.id).eq("role", "admin").maybeSingle();
      if (!target) return fail("ACCOUNT_NOT_FOUND", "The Admin account could not be found.", 404, origin);
      const { data: duplicate } = await admin.from("profiles").select("id").eq("email", email).neq("id", profileId).maybeSingle();
      if (duplicate) return fail("EMAIL_IN_USE", "Another account already uses this email address.", 409, origin);
      if (email !== target.email) {
        const { error: authUpdateError } = await admin.auth.admin.updateUserById(profileId, { email });
        if (authUpdateError) return fail("EMAIL_UPDATE_FAILED", "The email address could not be updated. No profile changes were saved.", 502, origin);
      }
      const { error: updateError } = await admin.from("profiles").update({ full_name: fullName, phone, updated_at: new Date().toISOString() }).eq("id", profileId).eq("organisation_id", org.id).eq("role", "admin");
      if (updateError) return fail("UPDATE_FAILED", "Unable to save the Admin details.", 500, origin);
      await audit(admin, org.id, actor, "admin_account.updated", "profile", profileId, { changed_fields: ["full_name", "email", "phone"] });
      return reply({ success: true, data: { profile_id: profileId, email_change_pending: email !== target.email } }, 200, origin);
    }

    if (action === "set_admin_status") {
      const profileId = (body.profile_id ?? "").trim();
      const status = body.status;
      if (!profileId || !["active", "suspended"].includes(status ?? "")) return fail("INVALID_STATUS", "Choose a valid account status.", 400, origin);
      const { data: target } = await admin.from("profiles").select("id, is_active").eq("id", profileId).eq("organisation_id", org.id).eq("role", "admin").maybeSingle();
      if (!target) return fail("ACCOUNT_NOT_FOUND", "The Admin account could not be found.", 404, origin);
      const active = status === "active";
      const { error: authUpdateError } = await admin.auth.admin.updateUserById(profileId, { ban_duration: active ? "none" : "876000h" });
      if (authUpdateError) return fail("STATUS_UPDATE_FAILED", "Unable to update the account's sign-in access.", 502, origin);
      const { error: profileUpdateError } = await admin.from("profiles").update({ is_active: active, updated_at: new Date().toISOString() }).eq("id", profileId).eq("organisation_id", org.id).eq("role", "admin");
      if (profileUpdateError) return fail("STATUS_UPDATE_FAILED", "Sign-in access changed, but the account status could not be saved. Contact support.", 500, origin);
      await audit(admin, org.id, actor, active ? "admin_account.reactivated" : "admin_account.suspended", "profile", profileId, {});
      return reply({ success: true, data: { profile_id: profileId, status } }, 200, origin);
    }

    if (action === "resend_invitation" || action === "cancel_invitation") {
      const invitedRole = body.invited_role ?? "admin";
      const invitationId = (body.invitation_id ?? "").trim();
      if (!invitationId) return fail("INVALID_INVITATION", "The invitation could not be identified.", 400, origin);
      const { data: invitation } = await admin.from("account_invitations").select("id, email, status, invited_role, expires_at, invited_full_name, invited_phone, department").eq("id", invitationId).eq("organisation_id", org.id).eq("invited_role", invitedRole).maybeSingle();
      if (!invitation || invitation.status !== "pending") return fail("INVITATION_NOT_PENDING", "This invitation is no longer pending.", 409, origin);
      if (action === "resend_invitation") {
        const { data: profile } = await admin.from("profiles").select("id").eq("email", invitation.email).eq("organisation_id", org.id).eq("role", invitedRole).maybeSingle();
        if (!profile?.id) return fail("INVITATION_ACCOUNT_MISSING", "The pending staff account could not be found. Cancel this invitation and create a new one.", 409, origin);
        const { data: priorDigitalId } = invitedRole === "instructor"
          ? await admin.from("digital_id_cards").select("id_number").eq("profile_id", profile.id).maybeSingle()
          : { data: null };
        const { data: authUser, error: authUserError } = await admin.auth.admin.getUserById(profile.id);
        if (authUserError || !authUser.user || authUser.user.email_confirmed_at) return fail("INVITATION_NOT_RESENDABLE", "This invitation can no longer be resent. Refresh the directory and check the account status.", 409, origin);
        const rawToken = crypto.randomUUID() + crypto.randomUUID();
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
        const tokenHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        const { data: replacement, error: replacementError } = await admin.from("account_invitations").insert({
          organisation_id: org.id, email: invitation.email, invited_role: invitedRole, token_hash: tokenHash,
          invited_by: actor.id, expires_at: expiresAt, invited_full_name: invitation.invited_full_name,
          invited_phone: invitation.invited_phone, department: invitation.department,
        }).select("id").single();
        if (replacementError || !replacement) return fail("RESEND_FAILED", "A replacement invitation could not be prepared.", 500, origin);
        const { error: deleteError } = await admin.auth.admin.deleteUser(profile.id);
        if (deleteError) {
          await admin.from("account_invitations").delete().eq("id", replacement.id);
          return fail("RESEND_FAILED", "The previous pending invitation could not be replaced.", 502, origin);
        }
        const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(invitation.email, {
          data: { full_name: invitation.invited_full_name, phone: invitation.invited_phone },
          redirectTo: APP_URL,
        });
        if (inviteError || !invited.user) {
          await admin.from("account_invitations").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", replacement.id);
          await admin.from("account_invitations").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", invitation.id);
          return fail("RESEND_FAILED", "The replacement invitation email could not be sent. Create a new Admin invitation.", 502, origin);
        }
        const { data: replacementProfile, error: replacementProfileError } = await admin.from("profiles").select("id, role").eq("id", invited.user.id).maybeSingle();
        if (replacementProfileError || !replacementProfile || replacementProfile.role !== invitedRole) {
          return fail("PROFILE_PROVISIONING_FAILED", "The replacement invitation was sent, but the staff profile needs administrator attention. Do not resend it.", 500, origin);
        }
        let replacementStaffId: string | null = null;
        if (invitedRole === "instructor") {
          const { data: allocatedId, error: idError } = await admin.rpc("provision_instructor_digital_id", {
            p_profile_id: replacementProfile.id,
            p_preferred_id_number: priorDigitalId?.id_number ?? null,
          });
          if (idError || !allocatedId) return fail("STAFF_ID_PROVISIONING_FAILED", "The replacement invitation was sent, but the instructor's official staff ID needs administrator attention.", 500, origin);
          replacementStaffId = allocatedId;
        }
        await admin.from("account_invitations").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", invitation.id);
        await audit(admin, org.id, actor, "account_invitation.resent", "account_invitation", replacement.id, { invited_role: invitedRole });
        return reply({ success: true, data: { invitation_id: replacement.id, status: "resent", expires_at: expiresAt, staff_id: replacementStaffId } }, 200, origin);
      }
      const { data: profile } = await admin.from("profiles").select("id").eq("email", invitation.email).eq("organisation_id", org.id).eq("role", invitedRole).maybeSingle();
      if (profile?.id) {
        const { data: authUser } = await admin.auth.admin.getUserById(profile.id);
        if (authUser.user && !authUser.user.email_confirmed_at) {
          const { error: deleteError } = await admin.auth.admin.deleteUser(profile.id);
          if (deleteError) return fail("CANCEL_FAILED", "Unable to revoke the pending account. Try again later.", 502, origin);
        }
      }
      const { error: revokeError } = await admin.from("account_invitations").update({ status: "revoked", revoked_at: new Date().toISOString() }).eq("id", invitation.id).eq("status", "pending");
      if (revokeError) return fail("CANCEL_FAILED", "Unable to cancel the invitation.", 500, origin);
      await audit(admin, org.id, actor, "account_invitation.cancelled", "account_invitation", invitation.id, { invited_role: invitedRole });
      return reply({ success: true, data: { invitation_id: invitation.id, status: "revoked" } }, 200, origin);
    }

    if (action !== "invite") return fail("INVALID_ACTION", "This staff management action is not supported.", 400, origin);
    const invitedRole = body.invited_role;
    if (invitedRole !== "admin" && invitedRole !== "instructor") return fail("INVALID_ROLE", "Only Admin or Instructor invitations are supported.", 400, origin);
    if (invitedRole === "admin" && actor.role !== "super_admin") return fail("FORBIDDEN", "Only a Super Admin can invite an Admin.", 403, origin);
    if (invitedRole === "instructor" && !["admin", "super_admin"].includes(actor.role)) return fail("FORBIDDEN", "Only an Admin or Super Admin can invite an Instructor.", 403, origin);
    const email = (body.email ?? "").trim().toLowerCase();
    const fullName = (body.full_name ?? "").trim();
    const phone = (body.phone ?? "").trim();
    const department = (body.department ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail("INVALID_EMAIL", "Enter a valid email address.", 400, origin);
    if (fullName.length < 2 || fullName.length > 160) return fail("INVALID_NAME", "Enter a full name between 2 and 160 characters.", 400, origin);
    if (invitedRole === "admin" && (phone.length < 7 || phone.length > 30)) return fail("INVALID_PHONE", "Enter a valid phone number.", 400, origin);
    if (invitedRole === "instructor" && (department.length < 2 || department.length > 120)) return fail("INVALID_DEPARTMENT", "Enter a department between 2 and 120 characters.", 400, origin);
    const { data: existing } = await admin.from("profiles").select("id, role").eq("email", email).maybeSingle();
    if (existing) return fail("ACCOUNT_EXISTS", "An account with this email already exists. Do not create a duplicate invitation.", 409, origin);
    const rawToken = crypto.randomUUID() + crypto.randomUUID();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawToken));
    const tokenHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: invitation, error: insertError } = await admin.from("account_invitations").insert({
      organisation_id: org.id, email, invited_role: invitedRole, token_hash: tokenHash, invited_by: actor.id,
      expires_at: expiresAt, invited_full_name: fullName, invited_phone: phone || null,
      department: invitedRole === "instructor" ? department : null,
    }).select("id").single();
    if (insertError || !invitation) return fail("INVITATION_CREATE_FAILED", "Unable to create the staff invitation.", 500, origin);
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName, phone: phone || undefined }, redirectTo: APP_URL });
    if (inviteError || !invited.user) {
      await admin.from("account_invitations").delete().eq("id", invitation.id);
      console.error("Supabase Auth invitation failed", inviteError?.message ?? "no user returned");
      return fail("EMAIL_INVITATION_FAILED", "The invitation email could not be sent. Check the address and try again.", 502, origin);
    }
    const { data: createdProfile, error: createdProfileError } = await admin.from("profiles").select("id, role").eq("id", invited.user.id).maybeSingle();
    if (createdProfileError || !createdProfile || createdProfile.role !== invitedRole) {
      console.error("Invited profile role did not match invitation", createdProfileError?.code ?? "role_mismatch");
      return fail("PROFILE_PROVISIONING_FAILED", "The invitation was sent, but account provisioning needs administrator attention. Do not resend it.", 500, origin);
    }
    if (phone) {
      const { error: phoneError } = await admin.from("profiles").update({ phone }).eq("id", invited.user.id).eq("organisation_id", org.id);
      if (phoneError) return fail("PROFILE_UPDATE_FAILED", "The invitation was sent, but the staff phone number needs administrator attention.", 500, origin);
    }
    let staffId: string | null = null;
    if (invitedRole === "instructor") {
      const { data: allocatedId, error: idError } = await admin.rpc("provision_instructor_digital_id", {
        p_profile_id: invited.user.id,
        p_preferred_id_number: null,
      });
      if (idError || !allocatedId) return fail("STAFF_ID_PROVISIONING_FAILED", "The invitation was sent, but the instructor's official staff ID could not be assigned. Contact an administrator before resending.", 500, origin);
      staffId = allocatedId;
    }
    await audit(admin, org.id, actor, "account_invitation.created", "account_invitation", invitation.id, { invited_role: invitedRole, invited_email: email, staff_id: staffId });
    return reply({ success: true, data: { invitation_id: invitation.id, email, invited_role: invitedRole, status: "pending", expires_at: expiresAt, staff_id: staffId } }, 201, origin);
  } catch (error) {
    console.error("Staff management request failed", error instanceof Error ? error.name : "unknown");
    return fail("INTERNAL_ERROR", "An unexpected error occurred.", 500, origin);
  }
});
