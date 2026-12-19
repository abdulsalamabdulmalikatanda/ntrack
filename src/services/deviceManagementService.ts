import { getSupabaseClient } from "../lib/supabase";

export type RegisteredDevice = {
  id: string;
  platform: string;
  device_label: string | null;
  app_version: string | null;
  last_seen_at: string;
  revoked_at: string | null;
  created_at: string;
};

export async function listMyRegisteredDevices(): Promise<RegisteredDevice[]> {
  const { data, error } = await getSupabaseClient()
    .from("device_registrations")
    .select("id,platform,device_label,app_version,last_seen_at,revoked_at,created_at")
    .order("last_seen_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as RegisteredDevice[];
}
