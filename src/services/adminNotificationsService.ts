import { getSupabaseClient } from "../lib/supabase";

export type AwardInboxNotification = {
  id: string;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
  batch_id: string;
};

export type AbsenceEmailDelivery = {
  id: string;
  status: "queued" | "processing" | "sent" | "failed" | "cancelled";
  attempt_count: number;
  created_at: string;
  sent_at: string | null;
  updated_at: string;
};

export async function listAdminNotifications() {
  const supabase = getSupabaseClient();
  const [inbox, deliveries] = await Promise.all([
    supabase.from("award_admin_notifications")
      .select("id,title,message,created_at,read_at,batch_id")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("absence_notifications")
      .select("id,status,attempt_count,created_at,sent_at,updated_at")
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  if (inbox.error) throw inbox.error;
  if (deliveries.error) throw deliveries.error;
  return {
    inbox: (inbox.data ?? []) as AwardInboxNotification[],
    deliveries: (deliveries.data ?? []) as AbsenceEmailDelivery[],
  };
}

export async function markAdminNotificationRead(id: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("award_admin_notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null);
  if (error) throw error;
}
