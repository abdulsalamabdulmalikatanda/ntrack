import { getSupabaseClient } from "../lib/supabase";

export type InstitutionAttendanceQr = {
  svg: string;
  organisation_slug: string;
  organisation_name: string;
  timezone: string;
};

export async function getInstitutionAttendanceQr(): Promise<InstitutionAttendanceQr> {
  const { data, error } = await getSupabaseClient().functions.invoke("institution-attendance-qr", {
    body: {},
  });
  if (error) throw error;
  if (
    !data ||
    typeof data.svg !== "string" ||
    typeof data.organisation_slug !== "string" ||
    typeof data.organisation_name !== "string"
  ) {
    throw new Error(data?.error || "The institution QR could not be generated.");
  }
  return data as InstitutionAttendanceQr;
}
