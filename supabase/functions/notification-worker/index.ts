import { createClient } from "npm:@supabase/supabase-js@2";

type Notification = {
  id: string;
  event_type: "student_approved" | "student_rejected" | "student_absence";
  recipient_email: string;
  payload: Record<string, unknown>;
  attempt_count: number;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
}

function emailContent(item: Notification): { subject: string; html: string; text: string } {
  const name = escapeHtml(item.payload.full_name || "Student");
  if (item.event_type === "student_approved") {
    const studentNumber = escapeHtml(item.payload.student_number || "");
    return {
      subject: "Your OnTels Academy application has been approved",
      text: `Hello ${name}, your application to OnTels Academy has been approved. Your student ID is ${studentNumber}. You can now sign in to your student account.`,
      html: `<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">Your application is approved</h1><p>Hello ${name},</p><p>Your application to OnTels Academy has been approved. Welcome to the academy.</p><p style="margin:24px 0;padding:16px;background:#eef3ff;border-radius:8px">Your student ID<br><strong style="font-size:20px">${studentNumber}</strong></p><p>You can now sign in using the email address you registered with.</p><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>`,
    };
  }
  if (item.event_type === "student_rejected") {
    const reason = escapeHtml(item.payload.rejection_reason || "Please contact the academy for further information.");
    return {
      subject: "An update on your OnTels Academy application",
      text: `Hello ${name}, your application to OnTels Academy was not approved at this time. Reason: ${String(item.payload.rejection_reason || "Please contact the academy for further information.")}`,
      html: `<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">Application update</h1><p>Hello ${name},</p><p>Thank you for applying to OnTels Academy. We are unable to approve your application at this time.</p><p style="padding:16px;background:#f7f8fa;border-radius:8px"><strong>Review note</strong><br>${reason}</p><p>If you need clarification, please contact the academy.</p><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>`,
    };
  }
  throw new Error("UNSUPPORTED_NOTIFICATION_EVENT");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "METHOD_NOT_ALLOWED" }, 405);

  const workerSecret = Deno.env.get("NOTIFICATION_WORKER_SECRET");
  const suppliedSecret = req.headers.get("x-notification-worker-secret");
  if (!workerSecret || !suppliedSecret || suppliedSecret !== workerSecret) {
    return json({ success: false, error: "UNAUTHORISED" }, 401);
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("NOTIFICATION_EMAIL_FROM");
  if (!url || !serviceKey || !resendKey || !from) {
    return json({
      success: false,
      error: "NOTIFICATION_CONFIGURATION_INCOMPLETE",
      message: "Configure the database service key, Resend API key and verified sender address before processing.",
    }, 503);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  let batchSize = 10;
  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body === "object" && "limit" in body) {
      const value = Number((body as Record<string, unknown>).limit);
      if (!Number.isInteger(value) || value < 1 || value > 20) return json({ success: false, error: "INVALID_LIMIT" }, 400);
      batchSize = value;
    }
  } catch {
    return json({ success: false, error: "INVALID_JSON" }, 400);
  }

  const { data: claimed, error: claimError } = await supabase.rpc("claim_notification_outbox", { p_limit: batchSize });
  if (claimError) {
    console.error("Notification queue claim failed", claimError.code);
    return json({ success: false, error: "QUEUE_CLAIM_FAILED" }, 500);
  }

  const items = (claimed ?? []) as Notification[];
  let sent = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const content = emailContent(item);
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": item.id },
        body: JSON.stringify({ from, to: [item.recipient_email], subject: content.subject, html: content.html, text: content.text }),
      });
      const data = await response.json().catch(() => ({})) as Record<string, unknown>;
      if (!response.ok) {
        const code = typeof data.name === "string" ? data.name : `RESEND_HTTP_${response.status}`;
        throw new Error(code);
      }

      const { error: updateError } = await supabase.from("notification_outbox")
        .update({ status: "sent", updated_at: new Date().toISOString(), sent_at: new Date().toISOString(), provider_message_id: typeof data.id === "string" ? data.id : null, processing_started_at: null, last_error_code: null })
        .eq("id", item.id).eq("status", "processing");
      if (updateError) throw new Error("DELIVERY_STATE_UPDATE_FAILED");
      sent++;
    } catch (error) {
      const code = error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN_SEND_ERROR";
      const terminal = item.attempt_count >= 6;
      const delayMinutes = Math.min(360, 2 ** Math.min(item.attempt_count, 8));
      const nextAttemptAt = new Date(Date.now() + delayMinutes * 60_000).toISOString();
      const { error: updateError } = await supabase.from("notification_outbox")
        .update({ status: terminal ? "failed" : "queued", updated_at: new Date().toISOString(), next_attempt_at: nextAttemptAt, processing_started_at: null, last_error_code: code })
        .eq("id", item.id).eq("status", "processing");
      if (updateError) console.error("Notification failure state update failed", updateError.code);
      failed++;
    }
  }

  return json({ success: true, claimed: items.length, sent, failed });
});
