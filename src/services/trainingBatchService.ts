import { getSupabaseClient } from "../lib/supabase";

export type LiveBatchStatus = "planned" | "active" | "completed" | "cancelled" | "archived";
export type LiveTrainingBatch = {
  id: string;
  organisation_id: string;
  course_id: string;
  academic_period_id: string;
  shift_id: string | null;
  batch_code: string;
  display_name: string;
  capacity: number | null;
  status: LiveBatchStatus;
  starts_on: string | null;
  ends_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};
export type BatchCourseOption = { id: string; code: string; title: string; is_active: boolean };
export type BatchPeriodOption = { id: string; name: string; code: string; starts_on: string; ends_on: string; status: "planned" | "active" | "completed" | "archived" };
export type BatchShiftOption = { id: string; name: string; suggested_start_time: string | null; suggested_end_time: string | null; is_active: boolean; sort_order: number };
export type TrainingBatchWorkspaceData = {
  batches: LiveTrainingBatch[];
  courses: BatchCourseOption[];
  periods: BatchPeriodOption[];
  shifts: BatchShiftOption[];
};

export async function listTrainingBatchWorkspace(): Promise<TrainingBatchWorkspaceData> {
  const supabase = getSupabaseClient();
  const [batchResult, courseResult, periodResult, shiftResult] = await Promise.all([
    supabase.from("training_batches").select("id,organisation_id,course_id,academic_period_id,shift_id,batch_code,display_name,capacity,status,starts_on,ends_on,notes,created_at,updated_at").order("created_at", { ascending: false }),
    supabase.from("courses").select("id,code,title,is_active").order("title"),
    supabase.from("academic_periods").select("id,name,code,starts_on,ends_on,status").order("starts_on", { ascending: false }),
    supabase.from("training_shifts").select("id,name,suggested_start_time,suggested_end_time,is_active,sort_order").order("sort_order"),
  ]);
  if (batchResult.error) throw batchResult.error;
  if (courseResult.error) throw courseResult.error;
  if (periodResult.error) throw periodResult.error;
  if (shiftResult.error) throw shiftResult.error;
  return {
    batches: (batchResult.data ?? []) as LiveTrainingBatch[],
    courses: (courseResult.data ?? []) as BatchCourseOption[],
    periods: (periodResult.data ?? []) as BatchPeriodOption[],
    shifts: (shiftResult.data ?? []) as BatchShiftOption[],
  };
}

export type ManageTrainingBatchInput = {
  p_action: "create" | "update" | "set_status";
  p_batch_id?: string;
  p_course_id?: string;
  p_academic_period_id?: string;
  p_shift_id?: string | null;
  p_batch_code?: string;
  p_display_name?: string;
  p_capacity?: number | null;
  p_starts_on?: string | null;
  p_ends_on?: string | null;
  p_notes?: string | null;
  p_status?: LiveBatchStatus;
};

export async function manageTrainingBatch(input: ManageTrainingBatchInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_training_batch", input);
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The training-batch operation did not return a valid record ID.");
  return data;
}
