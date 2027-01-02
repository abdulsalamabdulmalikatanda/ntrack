import { getSupabaseClient } from "../lib/supabase";

export type MyAttendanceHistoryRow = {
  attendance_record_id: string; session_id: string; session_date: string; session_starts_at: string; session_ends_at: string;
  session_status: string; course_code: string; course_title: string; section_name: string; student_profile_id: string;
  student_number: string; student_name: string; attendance_status: "present" | "late" | "absent" | "excused";
  check_in_at: string | null; check_in_method: string | null; check_out_at: string | null; check_out_method: string | null;
  recorded_by_name: string | null; finalized_at: string | null; correction_reason: string | null; timezone: string;
};

export async function listMyAttendanceHistory(input: {
  fromDate: string; throughDate: string; status?: string; studentSearch?: string;
}): Promise<MyAttendanceHistoryRow[]> {
  const { data, error } = await getSupabaseClient().rpc("list_my_attendance_history", {
    p_from_date: input.fromDate,
    p_through_date: input.throughDate,
    p_status: input.status && input.status !== "all" ? input.status : null,
    p_student_search: input.studentSearch?.trim() || null,
  });
  if (error) throw error;
  return (data ?? []) as MyAttendanceHistoryRow[];
}
