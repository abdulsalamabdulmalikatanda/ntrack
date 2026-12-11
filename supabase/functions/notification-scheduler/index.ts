import { createClient } from "npm:@supabase/supabase-js@2";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
});

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "METHOD_NOT_ALLOWED" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const schedulerToken = req.headers.get("x-notification-scheduler-token");
  if (!url || !serviceKey || !schedulerToken) return json({ success: false, error: "UNAUTHORISED" }, 401);

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: authorised, error: verifyError } = await supabase.rpc(
    "verify_notification_scheduler_token",
    { p_token: schedulerToken },
  );
  if (verifyError || authorised !== true) return json({ success: false, error: "UNAUTHORISED" }, 401);

  let limit = 10;
  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body === "object" && "limit" in body) {
      const requested = Number((body as Record<string, unknown>).limit);
      if (!Number.isInteger(requested) || requested < 1 || requested > 20) {
        return json({ success: false, error: "INVALID_LIMIT" }, 400);
      }
      limit = requested;
    }
  } catch {
    return json({ success: false, error: "INVALID_JSON" }, 400);
  }

  try {
    const response = await fetch(url + "/functions/v1/notification-worker", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-worker-key": serviceKey,
      },
      body: JSON.stringify({ limit }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) return json({ success: false, error: "WORKER_FAILED", status: response.status }, 502);
    return json({ success: true, worker: result });
  } catch (error) {
    console.error("Notification worker dispatch failed", error instanceof Error ? error.name : "unknown");
    return json({ success: false, error: "WORKER_DISPATCH_FAILED" }, 502);
  }
});
