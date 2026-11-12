import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "https://gimfkmqogsypepjeqldq.supabase.co";
export const SUPABASE_KEY = "sb_publishable_qzFnbNyfuXQEGpJYlG-1Fw__pW91UlS";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: "pkce"
  }
});