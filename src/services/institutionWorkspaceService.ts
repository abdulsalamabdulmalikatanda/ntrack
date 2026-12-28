export type InstitutionOverview = {
  organisation: { id: string; name: string };
  active_students: number;
  active_instructors: number;
  active_admins: number | null;
  total_programmes: number;
  total_courses: number;
  active_enrolments: number;
  active_classes: number;
  sessions_today: number;
  pending_approvals: number;
  attendance_today: { present: number; late: number; absent: number; excused: number; recorded: number };
  upcoming_sessions: number;
};

export type InstitutionStudent = {
  id: string;
  student_number: string;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  is_active: boolean;
  status: string;
  approval_status: string;
  admission_date: string | null;
  programme: string;
  courses: string[];
  batches: string[];
};

export type InstitutionInstructor = {
  id: string;
  employee_number: string | null;
  full_name: string;
  email: string;
  department: string;
  avatar_url: string | null;
  is_active: boolean;
};

type ApiFailure = { success: false; error?: { message?: string } };
type ApiSuccess<T> = { success: true; data: T };

async function request<T>(accessToken: string, resource: string): Promise<T> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!baseUrl) throw new Error("VITE_SUPABASE_URL is not configured.");
  if (!accessToken.trim()) throw new Error("A signed-in session is required.");
  const normalizedBaseUrl = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const url = new URL(`${normalizedBaseUrl}/functions/v1/institution-workspace`);
  url.searchParams.set("resource", resource);
  const response = await fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as ApiSuccess<T> | ApiFailure | null;
  if (!response.ok || !payload || payload.success !== true) {
    const failure = payload as ApiFailure | null;
    throw new Error(failure?.error?.message ?? `Institution workspace request failed (${response.status}).`);
  }
  return payload.data;
}

export const getInstitutionOverview = (token: string) => request<InstitutionOverview>(token, "overview");
export const listInstitutionStudents = (token: string) => request<InstitutionStudent[]>(token, "students");
export const listInstitutionInstructors = (token: string) => request<InstitutionInstructor[]>(token, "instructors");


export type InstitutionActivity = {
  id: string;
  action: string;
  entity_type: string;
  outcome: string;
  created_at: string;
  actor_name: string;
  summary: string;
};

export const listInstitutionActivity = (token: string) => request<InstitutionActivity[]>(token, "activity");
