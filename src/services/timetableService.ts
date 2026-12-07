import { getSupabaseClient } from "../lib/supabase";
import { listInstitutionInstructors, type InstitutionInstructor } from "./institutionWorkspaceService";

export type TimetableStatus = "draft" | "published" | "paused" | "archived";
export type TimetableScheduleType = "weekly" | "one_time";
export type TimetableDeliveryMode = "in_person" | "online" | "hybrid";
export type TimetableEntry = {
  id: string; organisation_id: string; batch_id: string;
  instructor_profile_id: string | null; delivery_mode: TimetableDeliveryMode;
  schedule_type: TimetableScheduleType; title: string;
  weekday_numbers: number[] | null; one_time_date: string | null;
  starts_on: string | null; ends_on: string | null;
  start_time: string; end_time: string; room: string | null;
  meeting_url: string | null; closeout_minutes: number; status: TimetableStatus;
  created_at: string; published_at: string | null;
};
export type TimetableSectionOption = {
  id: string; batch_code: string; display_name: string; course_id: string;
  academic_period_id: string; shift_id: string | null; status: string;
};
export type TimetableCourseOption = { id: string; code: string; title: string; programme_id: string | null };\nexport type TimetableProgrammeOption = { id: string; name: string };
export type TimetablePeriodOption = { id: string; name: string; code: string };
export type TimetableShiftOption = { id: string; name: string; suggested_start_time: string | null; suggested_end_time: string | null };
export type TimetableInstructorAssignment = {
  id: string; batch_id: string; instructor_profile_id: string;
  assignment_role: "lead" | "assistant"; status: "active" | "inactive";
  starts_on: string; ends_on: string | null;
};
export type TimetableWorkspace = {
  entries: TimetableEntry[]; sections: TimetableSectionOption[];
  courses: TimetableCourseOption[]; programmes: TimetableProgrammeOption[]; periods: TimetablePeriodOption[];
  shifts: TimetableShiftOption[]; instructors: InstitutionInstructor[];
  assignments: TimetableInstructorAssignment[]; timezone: string;
};

export async function listTimetableWorkspace(): Promise<TimetableWorkspace> {
  const supabase = getSupabaseClient();
  const { data: authData } = await supabase.auth.getSession();
  const token = authData.session?.access_token;
  if (!token) throw new Error("Your sign-in session has expired. Please sign in again.");
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("organisation_id").eq("id", authData.session!.user.id).single();
  if (profileError) throw profileError;
  const [entries, sections, courses, programmes, periods, shifts, assignments, instructors, organisation] = await Promise.all([
    supabase.from("batch_timetables").select("id,organisation_id,batch_id,instructor_profile_id,delivery_mode,schedule_type,title,weekday_numbers,one_time_date,starts_on,ends_on,start_time,end_time,room,meeting_url,closeout_minutes,status,created_at,published_at").order("created_at", { ascending: false }),
    supabase.from("training_batches").select("id,batch_code,display_name,course_id,academic_period_id,shift_id,status").order("created_at", { ascending: false }),
    supabase.from("courses").select("id,code,title,programme_id").order("title"),\n    supabase.from("programmes").select("id,name").order("name"),
    supabase.from("academic_periods").select("id,name,code").order("starts_on", { ascending: false }),
    supabase.from("training_shifts").select("id,name,suggested_start_time,suggested_end_time").eq("is_active", true).order("sort_order"),
    supabase.from("batch_instructors").select("id,batch_id,instructor_profile_id,assignment_role,status,starts_on,ends_on").eq("status", "active"),
    listInstitutionInstructors(token),
    supabase.from("organisations").select("timezone").eq("id", profile.organisation_id).single(),
  ]);
  for (const result of [entries, sections, courses, programmes, periods, shifts, assignments, organisation]) {
    if (result.error) throw result.error;
  }
  return {
    entries: (entries.data ?? []) as TimetableEntry[],
    sections: (sections.data ?? []) as TimetableSectionOption[],
    courses: (courses.data ?? []) as TimetableCourseOption[],\n    programmes: (programmes.data ?? []) as TimetableProgrammeOption[],
    periods: (periods.data ?? []) as TimetablePeriodOption[],
    shifts: (shifts.data ?? []) as TimetableShiftOption[],
    assignments: (assignments.data ?? []) as TimetableInstructorAssignment[],
    instructors,
    timezone: organisation.data?.timezone ?? "UTC",
  };
}

export type ManageTimetableInput = {
  p_action: "create" | "update"; p_timetable_id?: string | null; p_batch_id: string;
  p_schedule_type: TimetableScheduleType; p_title: string;
  p_weekday_numbers?: number[] | null; p_one_time_date?: string | null;
  p_starts_on?: string | null; p_ends_on?: string | null;
  p_start_time: string; p_end_time: string; p_room?: string | null;
  p_meeting_url?: string | null; p_closeout_minutes: number;
  p_instructor_profile_id: string; p_delivery_mode: TimetableDeliveryMode;
};

export async function manageTimetable(input: ManageTimetableInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_batch_timetable_v2", input);
  if (error) throw new Error([error.message, error.details, error.hint].filter(Boolean).join(" · "));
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
