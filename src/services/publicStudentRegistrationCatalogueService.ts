import { getSupabaseClient } from "../lib/supabase";

export type PublicTrainingShift = { id: string; name: string; sort_order: number };

export async function getPublicActiveTrainingShifts(): Promise<PublicTrainingShift[]> {
  const { data, error } = await getSupabaseClient().rpc("get_public_active_training_shifts");
  if (error) throw error;
  return (data ?? []) as PublicTrainingShift[];
}
