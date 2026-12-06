export type StaffAccount = {
  id: string;
  full_name: string;
  email: string;
  department: string;
  is_active: boolean;
  status: "Active" | "Invited" | "Suspended" | "Invitation expired";
  created_at: string;
  invitation_id: string | null;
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
  department: string;
  role: "admin" | "instructor";
}): Promise<{ invitation_id: string; email: string; invited_role: string; status: string; expires_at: string }> {
  const response = await fetch(endpoint(), {
    method: "POST",
    headers: headers(options.accessToken),
    body: JSON.stringify({
      email: options.email,
      full_name: options.fullName,
      department: options.department,
      invited_role: options.role,
    }),
  });
  return parse(response);
}
