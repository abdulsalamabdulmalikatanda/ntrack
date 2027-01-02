import { getSupabaseClient } from "../lib/supabase";

export type TrainingShiftRecord = {
  id: string;
  organisation_id: string;
  name: string;
  sort_order: number;
  suggested_start_time: string | null;
  suggested_end_time: string | null;
  operating_days: number[] | null;
  on_time_grace_minutes: number | null;
  late_window_minutes: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

const SHIFT_FIELDS = "id,organisation_id,name,sort_order,suggested_start_time,suggested_end_time,operating_days,on_time_grace_minutes,late_window_minutes,is_active,created_at,updated_at";

export async function listTrainingShifts(): Promise<TrainingShiftRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from("training_shifts")
    .select(SHIFT_FIELDS)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as TrainingShiftRecord[];
}

export async function manageTrainingShift(input: {
  action: "create" | "update" | "set_status";
  shiftId?: string;
  name?: string;
  startTime?: string | null;
  endTime?: string | null;
  sortOrder?: number;
  isActive?: boolean;
  operatingDays?: number[];
  onTimeGraceMinutes?: number | null;
  lateWindowMinutes?: number | null;
}): Promise<TrainingShiftRecord> {
  const { data, error } = await getSupabaseClient().rpc("manage_training_shift", {
    p_action: input.action,
    p_shift_id: input.shiftId ?? null,
    p_name: input.name ?? null,
    p_suggested_start_time: input.startTime || null,
    p_suggested_end_time: input.endTime || null,
    p_sort_order: input.sortOrder ?? 0,
    p_is_active: input.isActive ?? true,
    p_operating_days: input.operatingDays ?? null,
    p_on_time_grace_minutes: input.onTimeGraceMinutes ?? null,
    p_late_window_minutes: input.lateWindowMinutes ?? null,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The training shift update returned no record.");
  return record as TrainingShiftRecord;
}
