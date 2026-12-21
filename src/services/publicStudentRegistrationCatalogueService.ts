import { getSupabaseClient } from "../lib/supabase";

export type PublicProgramme = { id: string; name: string; code: string };
export type PublicCourse = { id: string; programme_id: string; title: string; code: string };
export type PublicStudentRegistrationCatalogue = {
  programmes: PublicProgramme[];
  courses: PublicCourse[];
};

export async function getPublicStudentRegistrationCatalogue(): Promise<PublicStudentRegistrationCatalogue> {
  const { data, error } = await getSupabaseClient().rpc("get_public_student_registration_catalogue");
  if (error) throw error;
  if (!data || typeof data !== "object") throw new Error("The programme and course catalogue is unavailable.");
  const catalogue = data as Partial<PublicStudentRegistrationCatalogue>;
  const programmes = Array.isArray(catalogue.programmes) ? catalogue.programmes : [];
  const courses = Array.isArray(catalogue.courses) ? catalogue.courses : [];
  return { programmes, courses };
}
