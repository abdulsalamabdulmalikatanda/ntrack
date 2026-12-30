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

export type InstitutionNotification = {
  id: string;
  organisation_id: string;
  recipient_profile_id: string;
  source_audit_log_id: string;
  title: string;
  message: string;
  category: "Applications" | "Security" | "Academic operations" | "Accounts" | "System" | "Attendance" | "Support" | "Awards";
  priority: "info" | "warning" | "critical";
  created_at: string;
  read_at: string | null;
  popup_dismissed_at: string | null;
};

export async function listMyInstitutionNotifications(): Promise<InstitutionNotification[]> {
  const { data, error } = await getSupabaseClient()
    .from("institution_notifications")
    .select("id,organisation_id,recipient_profile_id,source_audit_log_id,title,message,category,priority,created_at,read_at,popup_dismissed_at")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw error;
  return (data ?? []) as InstitutionNotification[];
}

export async function markInstitutionNotificationRead(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("institution_notifications")
    .update({ read_at: new Date().toISOString(), popup_dismissed_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
  if (error) throw error;
}

export async function dismissInstitutionNotificationPopup(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("institution_notifications")
    .update({ popup_dismissed_at: new Date().toISOString() })
    .eq("id", id)
    .is("popup_dismissed_at", null);
  if (error) throw error;
}

export async function markAllInstitutionNotificationsRead(): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("institution_notifications")
    .update({ read_at: new Date().toISOString(), popup_dismissed_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) throw error;
}

export async function markAllSupportNotificationsRead(): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("institution_notifications")
    .update({ read_at: new Date().toISOString(), popup_dismissed_at: new Date().toISOString() })
    .eq("category", "Support")
    .is("read_at", null);
  if (error) throw error;
}
