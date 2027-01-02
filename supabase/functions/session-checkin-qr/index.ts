import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import QRCode from "npm:qrcode@1.5.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization) return jsonResponse({ error: "Sign in with an authorised staff account." }, 401);

  const origin = req.headers.get("Origin");
  if (!origin) return jsonResponse({ error: "The app origin could not be verified." }, 400);
  let appUrl: URL;
  try {
    appUrl = new URL(origin);
    if (appUrl.protocol !== "https:" && appUrl.hostname !== "localhost") throw new Error("HTTPS required.");
  } catch {
    return jsonResponse({ error: "The app origin is not a valid secure address." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return jsonResponse({ error: "QR service is not configured." }, 500);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) return jsonResponse({ error: "Your sign-in session is invalid. Please sign in again." }, 401);

  let body: { session_id?: unknown };
  try { body = await req.json(); } catch { return jsonResponse({ error: "Invalid request body." }, 400); }
  if (typeof body.session_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.session_id)) {
    return jsonResponse({ error: "A valid class session is required." }, 400);
  }

  const { data, error } = await supabase.rpc("issue_session_checkin_qr", { p_session_id: body.session_id });
  const issued = Array.isArray(data) ? data[0] : data;
  if (error || !issued?.token || !issued?.expires_at) {
    return jsonResponse({ error: error?.message ?? "A session QR is not available." }, 403);
  }

  const target = new URL("/", appUrl.origin);
  target.searchParams.set("session_id", body.session_id);
  target.searchParams.set("token", issued.token);

  try {
    const svg = await QRCode.toString(target.toString(), {
      type: "svg",
      errorCorrectionLevel: "Q",
      margin: 2,
      width: 420,
      color: { dark: "#102A43", light: "#FFFFFF" },
    });
    return jsonResponse({ svg, expires_at: issued.expires_at });
  } catch {
    return jsonResponse({ error: "Unable to render the session QR." }, 500);
  }
});
