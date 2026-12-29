import { getSupabaseClient } from "../lib/supabase";

export type PublicSection = {
  id: string;
  batch_code: string;
  display_name: string;
  shift_name: string | null;
  capacity: number | null;
  enrolled_count: number;
  remaining_slots: number | null;
  is_full: boolean;
};
export type PublicStudentRegistrationCatalogue = { sections: PublicSection[] };

export async function getPublicStudentRegistrationCatalogue(): Promise<PublicStudentRegistrationCatalogue> {
  const { data, error } = await getSupabaseClient().rpc("get_public_student_registration_catalogue");
  if (error) throw error;
  if (!data || typeof data !== "object") throw new Error("The section catalogue is unavailable.");
  const catalogue = data as Partial<PublicStudentRegistrationCatalogue>;
  return { sections: Array.isArray(catalogue.sections) ? catalogue.sections : [] };
}
