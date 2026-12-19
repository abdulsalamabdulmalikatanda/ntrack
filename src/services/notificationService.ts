import { getSupabaseClient } from "../lib/supabase";

export type AwardAdminNotification = {
  id: string;
  organisation_id: string;
  recipient_profile_id: string;
  batch_id: string;
  calculation_run_id: string;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
};

export async function listMyNotifications(): Promise<AwardAdminNotification[]> {
  const { data, error } = await getSupabaseClient()
    .from("award_admin_notifications")
    .select("id,organisation_id,recipient_profile_id,batch_id,calculation_run_id,title,message,created_at,read_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as AwardAdminNotification[];
}

export async function markNotificationRead(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("award_admin_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
  if (error) throw error;
}

export async function markAllNotificationsRead(): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("award_admin_notifications")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) throw error;
}
