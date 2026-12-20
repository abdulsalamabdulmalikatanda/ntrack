import { getSupabaseClient } from "../lib/supabase";

export type OrganisationProfileSettings = {
  id: string;
  name: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
  student_id_prefix: string;
  staff_id_prefix: string;
  id_sequence_digits: number;
  updated_at: string;
};

export async function getOrganisationProfileSettings(): Promise<OrganisationProfileSettings> {
  const { data, error } = await getSupabaseClient()
    .from("organisations")
    .select("id,name,timezone,contact_email,contact_phone,student_id_prefix,staff_id_prefix,id_sequence_digits,updated_at")
    .single();
  if (error) throw error;
  return data as OrganisationProfileSettings;
}

export async function saveOrganisationProfileSettings(input: {
  name: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
}): Promise<OrganisationProfileSettings> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_profile_settings", {
    p_name: input.name,
    p_timezone: input.timezone,
    p_contact_email: input.contact_email,
    p_contact_phone: input.contact_phone,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution settings update returned no record.");
  return record as OrganisationProfileSettings;
}

export async function saveOrganisationIdSettings(input: {
  student_id_prefix: string;
  staff_id_prefix: string;
  id_sequence_digits: number;
}): Promise<Pick<OrganisationProfileSettings, "id" | "student_id_prefix" | "staff_id_prefix" | "id_sequence_digits" | "updated_at">> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_id_settings", {
    p_student_prefix: input.student_id_prefix,
    p_staff_prefix: input.staff_id_prefix,
    p_sequence_digits: input.id_sequence_digits,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The identity format update returned no record.");
  return record;
}
