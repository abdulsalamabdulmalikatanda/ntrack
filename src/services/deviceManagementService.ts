import { getSupabaseClient } from "../lib/supabase";

export type RegisteredDevice = {
  id: string;
  profile_id: string;
  full_name: string;
  email: string;
  role: string;
  platform: string;
  device_label: string | null;
  app_version: string | null;
  last_seen_at: string;
  revoked_at: string | null;
  created_at: string;
};

export async function listInstitutionRegisteredDevices(): Promise<RegisteredDevice[]> {
  const { data, error } = await getSupabaseClient()
    .rpc("list_institution_device_registrations");
  if (error) throw error;
  return (data ?? []) as RegisteredDevice[];
}

export async function revokeInstitutionDevice(deviceId: string): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .rpc("revoke_institution_device", { p_device_id: deviceId });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.revoked_at) throw new Error("The device revocation was not confirmed by the database.");
  return result.revoked_at as string;
}
