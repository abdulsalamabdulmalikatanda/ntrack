import { getSupabaseClient } from "../lib/supabase";

export type ProgrammeRecord = {
  id: string;
  organisation_id: string;
  name: string;
  code: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type CourseRecord = {
  id: string;
  organisation_id: string;
  programme_id: string;
  default_period_id: string | null;
  code: string;
  title: string;
  description: string | null;
  duration_weeks: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type AcademicPeriodOption = {
  id: string;
  name: string;
  code: string;
  status: "planned" | "active" | "completed" | "archived";
};

export type AcademicCatalogueData = {
  programmes: ProgrammeRecord[];
  courses: CourseRecord[];
  periods: AcademicPeriodOption[];
};

export async function listAcademicCatalogue(): Promise<AcademicCatalogueData> {
  const supabase = getSupabaseClient();
  const [programmeResult, courseResult, periodResult] = await Promise.all([
    supabase.from("programmes").select("id,organisation_id,name,code,description,is_active,created_at,updated_at").order("name"),
    supabase.from("courses").select("id,organisation_id,programme_id,default_period_id,code,title,description,duration_weeks,is_active,created_at,updated_at").order("title"),
    supabase.from("academic_periods").select("id,name,code,status").order("starts_on", { ascending: false }),
  ]);
  if (programmeResult.error) throw programmeResult.error;
  if (courseResult.error) throw courseResult.error;
  if (periodResult.error) throw periodResult.error;
  return {
    programmes: (programmeResult.data ?? []) as ProgrammeRecord[],
    courses: (courseResult.data ?? []) as CourseRecord[],
    periods: (periodResult.data ?? []) as AcademicPeriodOption[],
  };
}

export type AcademicCatalogueMutation = {
  p_action: "create" | "update" | "set_status";
  p_entity: "programme" | "course";
  p_record_id?: string;
  p_name?: string;
  p_code?: string;
  p_description?: string | null;
  p_programme_id?: string | null;
  p_default_period_id?: string | null;
  p_duration_weeks?: number | null;
  p_is_active?: boolean;
};

export async function manageAcademicCatalogue(input: AcademicCatalogueMutation): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("manage_academic_catalogue", input);
  if (error) throw error;
  if (typeof data !== "string") throw new Error("The academic catalogue operation did not return a valid record ID.");
  return data;
}
