import { getSupabaseClient } from "../lib/supabase";

export type MyTimetableSession = {
  id: string; session_date: string; starts_at: string; ends_at: string; status: string;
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
  const client = getSupabaseClient();
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error("Sign in to view your timetable.");

  const { data: timetableRows, error: timetableError } = await client
    .from("batch_timetables")
    .select("id,organisation_id,batch_id,title,schedule_type,weekday_numbers,one_time_date,starts_on,ends_on,start_time,end_time,room,meeting_url,delivery_mode,status,instructor_profile_id")
    .eq("status", "published")
    .order("start_time", { ascending: true });
  if (timetableError) throw timetableError;
  const timetables = timetableRows ?? [];
  if (!timetables.length) return [];

  const batchIds = [...new Set(timetables.map(row => row.batch_id))];
  const courseIds = [...new Set(timetables.map(row => row.batch_id))];
  const organisationIds = [...new Set(timetables.map(row => row.organisation_id))];
  const instructorIds = [...new Set(timetables.map(row => row.instructor_profile_id).filter((id): id is string => Boolean(id)))];
  const timetableIds = timetables.map(row => row.id);

  const [batchesResult, organisationsResult, instructorsResult, sessionsResult] = await Promise.all([
    client.from("training_batches").select("id,display_name,course_id,academic_period_id").in("id", batchIds),
    client.from("organisations").select("id,name,timezone").in("id", organisationIds),
    instructorIds.length ? client.from("profiles").select("id,full_name").in("id", instructorIds) : Promise.resolve({ data: [], error: null }),
    client.from("batch_sessions").select("id,timetable_id,session_date,starts_at,ends_at,status").in("timetable_id", timetableIds).order("session_date", { ascending: true }),
  ]);
  for (const result of [batchesResult, organisationsResult, instructorsResult, sessionsResult]) if (result.error) throw result.error;

  const batches = batchesResult.data ?? [];
  const batchCourseIds = [...new Set(batches.map(row => row.course_id))];
  const periodIds = [...new Set(batches.map(row => row.academic_period_id).filter((id): id is string => Boolean(id)))];
  const [coursesResult, periodsResult] = await Promise.all([
    batchCourseIds.length ? client.from("courses").select("id,code,title").in("id", batchCourseIds) : Promise.resolve({ data: [], error: null }),
    periodIds.length ? client.from("academic_periods").select("id,name").in("id", periodIds) : Promise.resolve({ data: [], error: null }),
  ]);
  for (const result of [coursesResult, periodsResult]) if (result.error) throw result.error;

  const batchMap = new Map(batches.map(row => [row.id, row]));
  const courseMap = new Map((coursesResult.data ?? []).map(row => [row.id, row]));
  const periodMap = new Map((periodsResult.data ?? []).map(row => [row.id, row.name]));
  const organisationMap = new Map((organisationsResult.data ?? []).map(row => [row.id, row]));
  const instructorMap = new Map((instructorsResult.data ?? []).map(row => [row.id, row.full_name]));
  const sessionsByTimetable = new Map<string, MyTimetableSession[]>();
  for (const session of sessionsResult.data ?? []) {
    const current = sessionsByTimetable.get(session.timetable_id) ?? [];
    current.push({ id: session.id, session_date: session.session_date, starts_at: session.starts_at, ends_at: session.ends_at, status: session.status });
    sessionsByTimetable.set(session.timetable_id, current);
  }

  return timetables.flatMap(row => {
    const batch = batchMap.get(row.batch_id);
    if (!batch) return [];
    const course = courseMap.get(batch.course_id);
    if (!course) return [];
    const organisation = organisationMap.get(row.organisation_id);
    return [{
      id: row.id, organisation_id: row.organisation_id, batch_id: row.batch_id, title: row.title,
      schedule_type: row.schedule_type as "weekly" | "one_time", weekday_numbers: row.weekday_numbers,
      one_time_date: row.one_time_date, starts_on: row.starts_on, ends_on: row.ends_on,
      start_time: row.start_time, end_time: row.end_time, room: row.room, meeting_url: row.meeting_url,
      delivery_mode: row.delivery_mode, status: row.status, instructor_profile_id: row.instructor_profile_id,
      section_name: batch.display_name, course_code: course.code, course_title: course.title,
      academic_period_name: batch.academic_period_id ? periodMap.get(batch.academic_period_id) ?? null : null,
      instructor_name: row.instructor_profile_id ? instructorMap.get(row.instructor_profile_id) ?? null : null,
      timezone: organisation?.timezone ?? "Africa/Lagos",
      sessions: sessionsByTimetable.get(row.id) ?? [],
    }];
  });
}
