export type RegistrationStatus = "pending" | "approved" | "rejected" | "review_required";

export type StudentRegistration = {
  profile_id: string;
  full_name: string;
  email: string;
  registered_at: string;
  approval_status: RegistrationStatus;
  registration_id?: string;
  programme?: string | null;
  courses?: string[];
  registration_status?: RegistrationStatus;
  rejection_reason?: string | null;
};

export type RegistrationPage = {
  data: StudentRegistration[];
  pagination: { page: number; limit: number; total: number; total_pages: number };
};

export type ReviewDecision = "approved" | "rejected";

export type ReviewResult = {
  student_profile_id: string;
  student_id: string | null;
  approval_status: ReviewDecision;
};

type ApiError = { success: false; error: { code: string; message: string } };

function getSupabaseUrl(): string {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) throw new Error("VITE_SUPABASE_URL is not configured.");
  return url.replace(/\/$/, "");
}

function authHeaders(accessToken: string): HeadersInit {
  if (!accessToken.trim()) throw new Error("A valid access token is required.");
  return { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };
}

async function parseResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const apiError = payload as ApiError | null;
    throw new Error(apiError?.error?.message ?? `Registration request failed (${response.status}).`);
  }
  return payload as T;
}

export async function listStudentRegistrations(options: {
  accessToken: string;
  page?: number;
  limit?: number;
  organisationId?: string;
}): Promise<RegistrationPage> {
  const url = new URL(`${getSupabaseUrl()}/functions/v1/list-student-registrations`);
  url.searchParams.set("status", "pending");
  url.searchParams.set("page", String(options.page ?? 1));
  url.searchParams.set("limit", String(options.limit ?? 20));
  if (options.organisationId) url.searchParams.set("organisation_id", options.organisationId);

  const response = await fetch(url, { method: "GET", headers: authHeaders(options.accessToken) });
  const payload = await parseResponse<{
    success: true;
    data: StudentRegistration[];
    pagination: RegistrationPage["pagination"];
  }>(response);
  return { data: payload.data, pagination: payload.pagination };
}

export async function reviewStudentRegistration(options: {
  accessToken: string;
  studentProfileId: string;
  decision: ReviewDecision;
  rejectionReason?: string;
}): Promise<ReviewResult> {
  const body: Record<string, string> = {
    student_profile_id: options.studentProfileId,
    decision: options.decision,
  };
  if (options.decision === "rejected") body.rejection_reason = options.rejectionReason ?? "";

  const response = await fetch(`${getSupabaseUrl()}/functions/v1/review-student-registration`, {
    method: "POST",
    headers: authHeaders(options.accessToken),
    body: JSON.stringify(body),
  });
  const payload = await parseResponse<{ success: true; data: ReviewResult }>(response);
  return payload.data;
}
