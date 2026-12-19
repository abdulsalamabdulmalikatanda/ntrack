import { getSupabaseClient } from "../lib/supabase";

export type ClassSessionStatus = "scheduled" | "open" | "closed" | "finalized" | "cancelled";

export type ClassSessionRecord = {
  session_id: string;
  organisation_id: string;
  timetable_id: string;
  batch_id: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  closeout_due_at: string;
  status: ClassSessionStatus;
  opened_at: string | null;
  closed_at: string | null;
  finalized_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  attendance_finalized_at: string | null;
  attendance_finalized_by: string | null;
  section_code: string;
  section_name: string;
  course_code: string;
  course_title: string;
  timetable_title: string;
  instructor_profile_id: string | null;
  instructor_name: string | null;
  delivery_mode: "in_person" | "online" | "hybrid";
  room: string | null;
  meeting_url: string | null;
  enrolled_count: number;
  present_count: number;
  late_count: number;
  absent_count: number;
  excused_count: number;
};

export type ClassSessionWorkspace = {
  sessions: ClassSessionRecord[];
  timezone: string;
};

export async function listClassSessionWorkspace(): Promise<ClassSessionWorkspace> {
  const supabase = getSupabaseClient();
  const { data: authData, error: authError } = await supabase.auth.getSession();
  if (authError) throw authError;
  const userId = authData.session?.user.id;
  if (!userId) throw new Error("Your sign-in session has expired. Please sign in again.");

  const [sessionResult, profileResult] = await Promise.all([
    supabase.rpc("list_class_session_workspace", {
      p_from_date: null,
      p_through_date: null,
    }),
    supabase.from("profiles").select("organisation_id").eq("id", userId).single(),
  ]);

  if (sessionResult.error) throw sessionResult.error;
  if (profileResult.error) throw profileResult.error;

  let timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  if (profileResult.data.organisation_id) {
    const { data: organisation, error } = await supabase
      .from("organisations")
      .select("timezone")
      .eq("id", profileResult.data.organisation_id)
      .single();
    if (error) throw error;
    timezone = organisation.timezone || timezone;
  }

  return {
    sessions: (sessionResult.data ?? []) as ClassSessionRecord[],
    timezone,
  };
}

export async function finalizeClassSessionAttendance(sessionId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc("finalize_session_attendance", {
    p_session_id: sessionId,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function cancelClassSession(sessionId: string, reason: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc("cancel_batch_session", {
    p_session_id: sessionId,
    p_reason: reason,
  });
  if (error) throw error;
}
