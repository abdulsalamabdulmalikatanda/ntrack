import { getSupabaseClient } from "../lib/supabase";

export type StudentCourseEnrolment = {
  id: string;
  course_id: string;
  batch_id: string;
  status: string;
  starts_on: string;
  ends_on: string | null;
  course: { code: string; title: string; description: string | null; duration_weeks: number | null } | null;
  section: { code: string; name: string; status: string; capacity: number | null } | null;
  academic_period: { name: string; code: string } | null;
  shift: { name: string } | null;
};

export async function listMyCourseEnrolments(): Promise<StudentCourseEnrolment[]> {
  const supabase = getSupabaseClient();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!auth.user) throw new Error("Please sign in to view your course enrolments.");

  const { data: enrolments, error: enrolmentError } = await supabase
    .from("batch_enrolments")
    .select("id, course_id, batch_id, status, starts_on, ends_on")
    .eq("student_profile_id", auth.user.id)
    .eq("status", "active")
    .order("starts_on", { ascending: false });
  if (enrolmentError) throw enrolmentError;
  if (!enrolments?.length) return [];

  const batchIds = [...new Set(enrolments.map(item => item.batch_id))];
  const courseIds = [...new Set(enrolments.map(item => item.course_id))];
  const [batchResult, courseResult] = await Promise.all([
    supabase.from("training_batches")
      .select("id, batch_code, display_name, status, capacity, academic_period_id, shift_id")
      .in("id", batchIds),
    supabase.from("courses")
      .select("id, code, title, description, duration_weeks")
      .in("id", courseIds),
  ]);
  if (batchResult.error) throw batchResult.error;
  if (courseResult.error) throw courseResult.error;

  const batches = batchResult.data ?? [];
  const courses = courseResult.data ?? [];
  const periodIds = [...new Set(batches.map(item => item.academic_period_id).filter((id): id is string => Boolean(id)))];
  const shiftIds = [...new Set(batches.map(item => item.shift_id).filter((id): id is string => Boolean(id)))];
  const [periodResult, shiftResult] = await Promise.all([
    periodIds.length
      ? supabase.from("academic_periods").select("id, name, code").in("id", periodIds)
      : Promise.resolve({ data: [], error: null }),
    shiftIds.length
      ? supabase.from("training_shifts").select("id, name").in("id", shiftIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (periodResult.error) throw periodResult.error;
  if (shiftResult.error) throw shiftResult.error;

  const batchById = new Map(batches.map(item => [item.id, item]));
  const courseById = new Map(courses.map(item => [item.id, item]));
  const periodById = new Map((periodResult.data ?? []).map(item => [item.id, item]));
  const shiftById = new Map((shiftResult.data ?? []).map(item => [item.id, item]));

  return enrolments.map(enrolment => {
    const batch = batchById.get(enrolment.batch_id);
    const course = courseById.get(enrolment.course_id);
    const period = batch?.academic_period_id ? periodById.get(batch.academic_period_id) : null;
    const shift = batch?.shift_id ? shiftById.get(batch.shift_id) : null;
    return {
      id: enrolment.id,
      course_id: enrolment.course_id,
      batch_id: enrolment.batch_id,
      status: enrolment.status,
      starts_on: enrolment.starts_on,
      ends_on: enrolment.ends_on,
      course: course ? { code: course.code, title: course.title, description: course.description, duration_weeks: course.duration_weeks } : null,
      section: batch ? { code: batch.batch_code, name: batch.display_name || batch.batch_code, status: batch.status, capacity: batch.capacity } : null,
      academic_period: period ? { name: period.name, code: period.code } : null,
      shift: shift ? { name: shift.name } : null,
    };
  });
}
