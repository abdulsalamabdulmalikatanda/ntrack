export type StaffAccount = {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  department: string;
  is_active: boolean;
  status: "Active" | "Invited" | "Suspended" | "Invitation expired";
  created_at: string;
  invitation_id: string | null;
  staff_id?: string | null;
  assigned_batches?: string[];
  assigned_batch_count?: number;
};

type ApiFailure = { success: false; error?: { message?: string } };

function endpoint(): string {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!base) throw new Error("VITE_SUPABASE_URL is not configured.");
  return base.replace(/\/$/, "") + "/functions/v1/staff-management";
}

function headers(accessToken: string): HeadersInit {
  if (!accessToken.trim()) throw new Error("A signed-in session is required.");
  return { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };
}

async function parse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    const failure = payload as ApiFailure | null;
    throw new Error(failure?.error?.message ?? `Staff management request failed (${response.status}).`);
  }
  return payload.data as T;
}

async function post<T>(accessToken: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(endpoint(), { method: "POST", headers: headers(accessToken), body: JSON.stringify(body) });
  return parse<T>(response);
}

export async function listStaffAccounts(accessToken: string, role: "admin" | "instructor" = "admin"): Promise<StaffAccount[]> {
  const url = new URL(endpoint());
  url.searchParams.set("role", role);
  const response = await fetch(url, { method: "GET", headers: headers(accessToken), cache: "no-store" });
  return parse<StaffAccount[]>(response);
}

export async function createStaffInvitation(options: {
  accessToken: string;
  email: string;
  fullName: string;
  phone?: string;
  department?: string;
  role: "admin" | "instructor";
}): Promise<{ invitation_id: string; email: string; invited_role: string; status: string; expires_at: string; staff_id?: string | null }> {
  return post(options.accessToken, {
    email: options.email,
    full_name: options.fullName,
    phone: options.phone ?? "",
    department: options.department ?? "",
    invited_role: options.role,
  });
}

export async function updateAdminAccount(options: {
  accessToken: string; profileId: string; fullName: string; email: string; phone: string;
}): Promise<{ email_change_pending: boolean }> {
  return post(options.accessToken, { action: "update_admin", profile_id: options.profileId, full_name: options.fullName, email: options.email, phone: options.phone });
}

export async function setAdminAccountStatus(options: {
  accessToken: string; profileId: string; status: "active" | "suspended";
}): Promise<void> {
  await post(options.accessToken, { action: "set_admin_status", profile_id: options.profileId, status: options.status });
}

export async function resendStaffInvitation(options: { accessToken: string; invitationId: string; role?: "admin" | "instructor" }): Promise<void> {
  await post(options.accessToken, { action: "resend_invitation", invitation_id: options.invitationId, invited_role: options.role ?? "admin" });
}

export async function cancelStaffInvitation(options: { accessToken: string; invitationId: string; role?: "admin" | "instructor" }): Promise<void> {
  await post(options.accessToken, { action: "cancel_invitation", invitation_id: options.invitationId, invited_role: options.role ?? "admin" });
}

export async function updateInstructorAccount(options: {
  accessToken: string; profileId: string; fullName: string; email: string; phone: string; department: string;
}): Promise<{ email_change_pending: boolean }> {
  return post(options.accessToken, {
    action: "update_instructor", invited_role: "instructor", profile_id: options.profileId,
    full_name: options.fullName, email: options.email, phone: options.phone, department: options.department,
  });
}

export async function setInstructorAccountStatus(options: {
  accessToken: string; profileId: string; status: "active" | "suspended";
}): Promise<void> {
  await post(options.accessToken, {
    action: "set_instructor_status", invited_role: "instructor", profile_id: options.profileId, status: options.status,
  });
}
