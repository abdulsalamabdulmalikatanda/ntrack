import { getSupabaseClient } from "../lib/supabase";

export type DigitalIdStatus = "pending" | "approved" | "rejected";
export type DigitalIdRole = "student" | "instructor";
export type DigitalIdCard = {
  id: string;
  organisation_id: string;
  profile_id: string;
  person_role: DigitalIdRole;
  id_number: string;
  status: DigitalIdStatus;
  requested_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  rejection_reason: string | null;
  profile?: {
    full_name: string;
    email: string;
    avatar_url: string | null;
    department: string | null;
  };
};

export async function listDigitalIdCards(): Promise<DigitalIdCard[]> {
  const supabase = getSupabaseClient();
  const { data: cards, error } = await supabase
    .from("digital_id_cards")
    .select("id,organisation_id,profile_id,person_role,id_number,status,requested_at,reviewed_at,reviewed_by,rejection_reason")
    .order("requested_at", { ascending: false });
  if (error) throw error;
  const rows = (cards ?? []) as Omit<DigitalIdCard, "profile">[];
  if (!rows.length) return [];
  const ids = [...new Set(rows.map((row) => row.profile_id))];
  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id,full_name,email,avatar_url,department")
    .in("id", ids);
  if (profileError) throw profileError;
  const byId = new Map((profiles ?? []).map((profile) => [profile.id, profile]));
  return rows.map((row) => ({ ...row, profile: byId.get(row.profile_id) }));
}

export async function getMyDigitalIdCard(): Promise<DigitalIdCard | null> {
  const supabase = getSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!user) throw new Error("Please sign in again to view your digital ID.");
  const { data, error } = await supabase
    .from("digital_id_cards")
    .select("id,organisation_id,profile_id,person_role,id_number,status,requested_at,reviewed_at,reviewed_by,rejection_reason")
    .eq("profile_id", user.id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("full_name,email,avatar_url,department")
    .eq("id", user.id)
    .single();
  if (profileError) throw profileError;
  return { ...(data as Omit<DigitalIdCard, "profile">), profile } as DigitalIdCard;
}

export async function getMyStudentIdQrSvg(): Promise<string> {
  const { data, error } = await getSupabaseClient().functions.invoke("student-id-qr", {
    body: {},
  });
  if (error) throw error;
  const svg = (data as { svg?: string } | null)?.svg;
  if (!svg || !svg.trimStart().startsWith("<svg")) {
    throw new Error("The secure student ID QR could not be generated.");
  }
  return svg;
}

export async function requestMyDigitalIdCard(): Promise<DigitalIdCard> {
  const supabase = getSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!user) throw new Error("Please sign in again to request your digital ID.");
  const { error } = await supabase.rpc("request_digital_id_card", { p_profile_id: user.id });
  if (error) throw error;
  const card = await getMyDigitalIdCard();
  if (!card) throw new Error("The request was submitted, but the ID record could not be reloaded.");
  return card;
}

export async function reviewDigitalIdCard(
  cardId: string,
  decision: "approved" | "rejected",
  reason?: string,
): Promise<DigitalIdCard> {
  const { data, error } = await getSupabaseClient().rpc("review_digital_id_card", {
    p_card_id: cardId,
    p_decision: decision,
    p_reason: decision === "rejected" ? reason?.trim() ?? null : null,
  });
  if (error) throw error;
  return data as DigitalIdCard;
}
export async function generateMissingDigitalIdRequests(): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc("generate_missing_digital_id_requests");
  if (error) throw error;
  const result = data as { created?: number; message?: string } | null;
  return Number(result?.created ?? 0);
}
