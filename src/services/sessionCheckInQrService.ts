import { getSupabaseClient } from "../lib/supabase";

export type SessionCheckInQr = {
  svg: string;
  expires_at: string;
};

export async function issueSessionCheckInQr(sessionId: string): Promise<SessionCheckInQr> {
  const { data, error } = await getSupabaseClient().functions.invoke("session-checkin-qr", {
    body: { session_id: sessionId },
  });
  if (error) throw error;
  if (!data || typeof data.svg !== "string" || typeof data.expires_at !== "string") {
    throw new Error(data?.error || "The session QR could not be generated.");
  }
  return data as SessionCheckInQr;
}
