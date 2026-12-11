import { getSupabaseClient } from "../lib/supabase";

export type AttendanceSessionOption = {
  session_id: string;
  batch_id: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  status: "scheduled" | "open" | "closed" | "finalized" | "cancelled";
  attendance_finalized_at: string | null;
  course_code: string;
  course_title: string;
  section_name: string;
  instructor_name: string | null;
};

export type AttendanceRosterRow = {
  student_profile_id: string;
  student_number: string;
  full_name: string;
  attendance_record_id: string | null;
  attendance_status: "present" | "late" | "absent" | "excused" | null;
  check_in_at: string | null;
  check_out_at: string | null;
  check_in_method: string | null;
  correction_reason: string | null;
  finalized_at: string | null;
  recorded_by_name: string | null;
  recorded_by_role: string | null;
};

export async function listAttendanceSessions(): Promise<AttendanceSessionOption[]> {
  const { data, error } = await getSupabaseClient().rpc("list_attendance_session_options");
  if (error) throw error;
  return (data ?? []) as AttendanceSessionOption[];
}

export async function listAttendanceRoster(sessionId: string): Promise<AttendanceRosterRow[]> {
  const { data, error } = await getSupabaseClient().rpc("list_attendance_session_roster", {
    p_session_id: sessionId,
  });
  if (error) throw error;
  return (data ?? []) as AttendanceRosterRow[];
}

export async function staffCheckInWithStudentQr(input: {
  sessionId: string;
  studentProfileId: string;
  qrToken: string;
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc("staff_check_in_student", {
    p_session_id: input.sessionId,
    p_student_profile_id: input.studentProfileId,
    p_method: "student_id_qr",
    p_student_qr_token: input.qrToken,
  });
  if (error) throw error;
}

export async function recordManualAttendance(input: {
  sessionId: string;
  studentProfileId: string;
  status: "present" | "late" | "absent" | "excused";
  reason?: string;
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc("record_manual_attendance", {
    p_session_id: input.sessionId,
    p_student_profile_id: input.studentProfileId,
    p_status: input.status,
    p_reason: input.reason?.trim() || null,
  });
  if (error) throw error;
}


export type AttendanceReportRow = {
  attendance_record_id: string;
  session_id: string;
  session_date: string;
  session_status: string;
  course_id: string;
  course_code: string;
  course_title: string;
  programme_name: string | null;
  batch_id: string;
  section_name: string;
  student_profile_id: string;
  student_number: string;
  student_name: string;
  attendance_status: "present" | "late" | "absent" | "excused";
  check_in_at: string | null;
  check_in_method: string | null;
  recorded_by_name: string | null;
  finalized_at: string | null;
};

export async function listAttendanceReportRows(input: {
  fromDate: string;
  throughDate: string;
  batchId?: string;
  courseId?: string;
  studentSearch?: string;
}): Promise<AttendanceReportRow[]> {
  const { data, error } = await getSupabaseClient().rpc("list_attendance_report_rows", {
    p_from_date: input.fromDate,
    p_through_date: input.throughDate,
    p_batch_id: input.batchId || null,
    p_course_id: input.courseId || null,
    p_student_search: input.studentSearch?.trim() || null,
  });
  if (error) throw error;
  return (data ?? []) as AttendanceReportRow[];
}
