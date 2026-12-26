import { getSupabaseClient } from "../lib/supabase";

export type MyTimetableSession = {
  id: string; session_date: string; starts_at: string; ends_at: string; closeout_due_at: string; status: string;
};
export type MyTimetableEntry = {
  id: string; organisation_id: string; batch_id: string; title: string; schedule_type: "weekly" | "one_time";
  weekday_numbers: number[] | null; one_time_date: string | null; starts_on: string | null; ends_on: string | null;
  start_time: string; end_time: string; room: string | null; meeting_url: string | null; delivery_mode: string;
  status: string; instructor_profile_id: string | null; section_name: string; course_code: string;
  course_title: string; academic_period_name: string | null; instructor_name: string | null;
  timezone: string; sessions: MyTimetableSession[];
};

export async function listMyTimetable(): Promise<MyTimetableEntry[]> {
  const { data, error } = await getSupabaseClient().rpc("list_my_timetable");
  if (error) throw error;
  return (data ?? []) as MyTimetableEntry[];
}
