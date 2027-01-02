import { getSupabaseClient } from "../lib/supabase";

export type AnnouncementAudience = "all_students" | "all_instructors" | "all_learners" | "selected";
export type AnnouncementChannel = "in_app" | "email" | "both";
export type AnnouncementRecipient = {
  profile_id: string;
  full_name: string;
  email: string;
  role: "student" | "instructor";
};
export type SentAnnouncement = {
  announcement_id: string;
  subject: string;
  body: string;
  audience: AnnouncementAudience;
  channel: AnnouncementChannel;
  created_at: string;
  recipient_count: number;
  in_app_count: number;
  email_queued: number;
  email_sent: number;
  email_failed: number;
};
export type AnnouncementInboxItem = {
  recipient_id: string;
  announcement_id: string;
  subject: string;
  body: string;
  sender_name: string;
  created_at: string;
  read_at: string | null;
};

export async function listAnnouncementAudience(role: "all" | "student" | "instructor" = "all") {
  const { data, error } = await getSupabaseClient().rpc("list_announcement_audience", { p_role: role });
  if (error) throw error;
  return (data ?? []) as AnnouncementRecipient[];
}

export async function sendInstitutionAnnouncement(input: {
  subject: string;
  body: string;
  audience: AnnouncementAudience;
  recipientIds: string[];
  channel: AnnouncementChannel;
}) {
  const { data, error } = await getSupabaseClient().rpc("send_institution_announcement", {
    p_subject: input.subject,
    p_body: input.body,
    p_audience: input.audience,
    p_recipient_ids: input.recipientIds,
    p_channel: input.channel,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.announcement_id) throw new Error("The announcement was not confirmed by the server.");
  return { announcementId: result.announcement_id as string, recipientCount: Number(result.recipient_count) };
}

export async function listSentAnnouncements() {
  const { data, error } = await getSupabaseClient().rpc("list_my_sent_announcements");
  if (error) throw error;
  return (data ?? []) as SentAnnouncement[];
}

export async function listMyAnnouncementInbox() {
  const { data, error } = await getSupabaseClient().rpc("list_my_announcement_inbox");
  if (error) throw error;
  return (data ?? []) as AnnouncementInboxItem[];
}

export async function markAnnouncementRead(recipientId: string) {
  const { error } = await getSupabaseClient()
    .from("institution_announcement_recipients")
    .update({ read_at: new Date().toISOString() })
    .eq("id", recipientId)
    .is("read_at", null);
  if (error) throw error;
}

export async function markAllAnnouncementsRead(): Promise<void> {
  const { error } = await getSupabaseClient()
    .from("institution_announcement_recipients")
    .update({ read_at: new Date().toISOString() })
    .is("read_at", null);
  if (error) throw error;
}
