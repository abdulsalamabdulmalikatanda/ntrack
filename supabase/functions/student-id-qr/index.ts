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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization) {
    return jsonResponse({ error: "Sign in to view your student ID QR." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: "QR service is not configured." }, 500);
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError || !authData.user) {
    return jsonResponse({ error: "Your session is invalid. Please sign in again." }, 401);
  }

  // The database enforces that this user is an active, approved student
  // with an approved student ID card. The RPC returns a stable, revocable token.
  const { data: token, error: credentialError } = await supabase.rpc(
    "issue_student_qr_credential",
    { p_student_profile_id: authData.user.id },
  );
  if (credentialError || typeof token !== "string" || !token) {
    return jsonResponse({
      error: credentialError?.message ?? "A student QR credential is not available.",
    }, 403);
  }

  try {
    const svg = await QRCode.toString(token, {
      type: "svg",
      errorCorrectionLevel: "Q",
      margin: 2,
      width: 360,
      color: { dark: "#102A43", light: "#FFFFFF" },
    });
    return jsonResponse({ svg, format: "svg" });
  } catch {
    return jsonResponse({ error: "Unable to render the student ID QR." }, 500);
  }
});
