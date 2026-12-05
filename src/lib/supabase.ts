import { createClient, type SupabaseClient } from "@supabase/supabase-js";
let client: SupabaseClient | null = null;
export function getSupabaseClient(): SupabaseClient {
  if (client) return client;
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  if (!url || !key) throw new Error("Supabase Auth is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to the preview environment.");
  if (!key.startsWith("sb_publishable_") && !key.startsWith("eyJ")) throw new Error("Use a Supabase publishable or legacy anon key. A service-role key must never be used in the browser.");
  client = createClient(url, key, { auth: { autoRefreshToken: true, detectSessionInUrl: true, persistSession: true } });
  return client;
}
