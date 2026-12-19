import { getSupabaseClient } from "../lib/supabase";

export type AcademicPeriodStatus = "planned" | "active" | "completed" | "archived";
export type AcademicPeriod = {
  id: string;
  organisation_id: string;
  name: string;
  code: string;
  starts_on: string;
  ends_on: string;
  status: AcademicPeriodStatus;
  created_at: string;
  updated_at: string;
};

export type AcademicPeriodInput = {
  name: string;
  code: string;
  starts_on: string;
  ends_on: string;
};

export async function listAcademicPeriods(): Promise<AcademicPeriod[]> {
  const { data, error } = await getSupabaseClient()
    .from("academic_periods")
    .select("id,organisation_id,name,code,starts_on,ends_on,status,created_at,updated_at")
    .order("starts_on", { ascending: false });
  if (error) throw error;
  return (data ?? []) as AcademicPeriod[];
}

async function manageAcademicPeriod(args: {
  p_action: "create" | "update" | "set_status";
  p_period_id?: string;
  p_name?: string;
  p_code?: string;
  p_starts_on?: string;
  p_ends_on?: string;
  p_status?: AcademicPeriodStatus;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_academic_period", args);
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The academic-period operation did not return a valid record ID.");
  return data;
}

export const createAcademicPeriod = (input: AcademicPeriodInput) =>
  manageAcademicPeriod({ p_action: "create", p_name: input.name, p_code: input.code, p_starts_on: input.starts_on, p_ends_on: input.ends_on });

export const updateAcademicPeriod = (id: string, input: AcademicPeriodInput) =>
  manageAcademicPeriod({ p_action: "update", p_period_id: id, p_name: input.name, p_code: input.code, p_starts_on: input.starts_on, p_ends_on: input.ends_on });

export const changeAcademicPeriodStatus = (id: string, status: AcademicPeriodStatus) =>
  manageAcademicPeriod({ p_action: "set_status", p_period_id: id, p_status: status });
