import { getSupabaseClient } from "../lib/supabase";

export type AttendanceAuditEntry = {
  audit_id: string;
  created_at: string;
  action: string;
  method: string | null;
  actor_profile_id: string | null;
  actor_name: string;
  actor_role: string;
  student_profile_id: string;
  student_name: string;
  student_number: string | null;
  course_code: string;
  course_title: string;
  section_name: string;
  session_date: string;
  previous_status: string | null;
  new_status: string | null;
  reason: string | null;
  total_count: number;
};

export async function listAttendanceAuditHistory(input: {
  search?: string;
  fromDate?: string;
  throughDate?: string;
  limit?: number;
  offset?: number;
} = {}): Promise<AttendanceAuditEntry[]> {
  const { data, error } = await getSupabaseClient().rpc("list_attendance_audit_history", {
    p_search: input.search?.trim() || null,
    p_from_date: input.fromDate || null,
    p_through_date: input.throughDate || null,
    p_limit: input.limit ?? 50,
    p_offset: input.offset ?? 0,
  });
  if (error) throw error;
  return (data ?? []) as AttendanceAuditEntry[];
}
