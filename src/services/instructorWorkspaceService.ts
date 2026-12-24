export type InstructorStudent = {
  profile_id: string;
  student_number: string;
  status: string;
  full_name?: string;
  email?: string;
  avatar_url?: string | null;
  is_active?: boolean;
};
export type InstructorBatch = {
  id: string;
  batch_code: string;
  display_name: string;
  status: string;
  capacity: number | null;
  starts_on: string | null;
  ends_on: string | null;
  course: { id: string; code: string; title: string } | null;
  shift: { id: string; name: string } | null;
  students: Array<{ student_profile_id: string; student: InstructorStudent | null }>;
  timetable: Array<{ id: string; title: string; weekday_numbers: number[]; one_time_date: string | null; starts_on: string; ends_on: string | null; start_time: string; end_time: string; room: string | null; delivery_mode: "in_person" | "online" | "hybrid"; meeting_url: string | null; status: string }>;
  sessions: Array<{ id: string; session_date: string; starts_at: string; ends_at: string; status: string; attendance_finalized_at: string | null }>;
};
export type InstructorWorkspaceData = {
  instructor: { full_name: string; department: string | null };
  organisation: { name: string; timezone: string };
  assignments: Array<{ id: string; batch_id: string; assignment_role: string; starts_on: string; ends_on: string | null; status: string }>;
  batches: InstructorBatch[];
  attendance: Array<{ id: string; session_id: string; student_profile_id: string; attendance_status: string; check_in_at: string | null; check_out_at: string | null }>;
};

type ApiFailure = { success: false; error?: { message?: string } };
export async function getInstructorWorkspace(accessToken: string): Promise<InstructorWorkspaceData> {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!baseUrl) throw new Error("VITE_SUPABASE_URL is not configured.");
  if (!accessToken.trim()) throw new Error("A signed-in session is required.");
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/functions/v1/instructor-workspace`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    cache: "no-store",
  });
  const payload = await response.json().catch(() => null) as { success: true; data: InstructorWorkspaceData } | ApiFailure | null;
  if (!response.ok || !payload || payload.success !== true) {
    throw new Error((payload as ApiFailure | null)?.error?.message ?? `Instructor workspace request failed (${response.status}).`);
  }
  return payload.data;
}
