import { getSupabaseClient } from "../lib/supabase";

export type TimetableStatus = "draft" | "published" | "paused" | "archived";
export type TimetableScheduleType = "weekly" | "one_time";
export type TimetableEntry = {
  id: string;
  organisation_id: string;
  batch_id: string;
  schedule_type: TimetableScheduleType;
  title: string;
  weekday_numbers: number[] | null;
  one_time_date: string | null;
  starts_on: string | null;
  ends_on: string | null;
  start_time: string;
  end_time: string;
  room: string | null;
  meeting_url: string | null;
  closeout_minutes: number;
  status: TimetableStatus;
  created_at: string;
  published_at: string | null;
};
export type TimetableSectionOption = {
  id: string;
  batch_code: string;
  display_name: string;
  course_id: string;
  academic_period_id: string;
  status: string;
};
export type TimetableCourseOption = { id: string; code: string; title: string };
export type TimetablePeriodOption = { id: string; name: string; code: string };
export type TimetableWorkspace = {
  entries: TimetableEntry[];
  sections: TimetableSectionOption[];
  courses: TimetableCourseOption[];
  periods: TimetablePeriodOption[];
};

export async function listTimetableWorkspace(): Promise<TimetableWorkspace> {
  const supabase = getSupabaseClient();
  const [entries, sections, courses, periods] = await Promise.all([
    supabase.from("batch_timetables").select("id,organisation_id,batch_id,schedule_type,title,weekday_numbers,one_time_date,starts_on,ends_on,start_time,end_time,room,meeting_url,closeout_minutes,status,created_at,published_at").order("created_at", { ascending: false }),
    supabase.from("training_batches").select("id,batch_code,display_name,course_id,academic_period_id,status").order("created_at", { ascending: false }),
    supabase.from("courses").select("id,code,title").order("title"),
    supabase.from("academic_periods").select("id,name,code").order("starts_on", { ascending: false }),
  ]);
  if (entries.error) throw entries.error;
  if (sections.error) throw sections.error;
  if (courses.error) throw courses.error;
  if (periods.error) throw periods.error;
  return {
    entries: (entries.data ?? []) as TimetableEntry[],
    sections: (sections.data ?? []) as TimetableSectionOption[],
    courses: (courses.data ?? []) as TimetableCourseOption[],
    periods: (periods.data ?? []) as TimetablePeriodOption[],
  };
}

export type ManageTimetableInput = {
  p_action: "create" | "update";
  p_timetable_id?: string | null;
  p_batch_id: string;
  p_schedule_type: TimetableScheduleType;
  p_title: string;
  p_weekday_numbers?: number[] | null;
  p_one_time_date?: string | null;
  p_starts_on?: string | null;
  p_ends_on?: string | null;
  p_start_time: string;
  p_end_time: string;
  p_room?: string | null;
  p_meeting_url?: string | null;
  p_closeout_minutes: number;
};

export async function manageTimetable(input: ManageTimetableInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_batch_timetable", input);
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The timetable operation did not return a valid record ID.");
  return data;
}

export async function publishTimetable(timetableId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc("publish_batch_timetable", { p_timetable_id: timetableId });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function pauseTimetable(timetableId: string, reason: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc("pause_batch_timetable", { p_timetable_id: timetableId, p_reason: reason });
  if (error) throw error;
  return Number(data ?? 0);
}
