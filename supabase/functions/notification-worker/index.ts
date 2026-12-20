import { createClient } from "npm:@supabase/supabase-js@2";

type Notification = {
  id: string;
  event_type: "student_approved" | "student_rejected" | "student_absence" | "announcement";
  recipient_email: string;
  payload: Record<string, unknown>;
  attempt_count: number;
};
type SmtpConnection = {
  read(buffer: Uint8Array): Promise<number | null>;
  write(buffer: Uint8Array): Promise<number>;
  close(): void;
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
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
      text: "Hello " + name + ", your application to OnTels Academy has been approved. Your student ID is " + studentNumber + ". You can now sign in to your student account.",
      html: '<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">Your application is approved</h1><p>Hello ' + name + ',</p><p>Your application to OnTels Academy has been approved. Welcome to the academy.</p><p style="margin:24px 0;padding:16px;background:#eef3ff;border-radius:8px">Your student ID<br><strong style="font-size:20px">' + studentNumber + '</strong></p><p>You can now sign in using the email address you registered with.</p><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>',
    };
  }
  if (item.event_type === "student_rejected") {
    const rawReason = String(item.payload.rejection_reason || "Please contact the academy for further information.");
    const reason = escapeHtml(rawReason);
    return {
      subject: "An update on your OnTels Academy application",
      text: "Hello " + name + ", your application to OnTels Academy was not approved at this time. Reason: " + rawReason,
      html: '<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">Application update</h1><p>Hello ' + name + ',</p><p>Thank you for applying to OnTels Academy. We are unable to approve your application at this time.</p><p style="padding:16px;background:#f7f8fa;border-radius:8px"><strong>Review note</strong><br>' + reason + '</p><p>If you need clarification, please contact the academy.</p><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>',
    };
  }
  if (item.event_type === "student_absence") {
    const studentNumber = escapeHtml(item.payload.student_number || "");
    const courseTitle = escapeHtml(item.payload.course_title || "your scheduled class");
    const sectionName = escapeHtml(item.payload.section_name || "");
    const sessionDate = escapeHtml(item.payload.session_date || "");
    const dateText = sessionDate ? " on " + sessionDate : "";
    const sectionText = sectionName ? " (" + sectionName + ")" : "";
    return {
      subject: "Attendance notice from OnTels Academy",
      text: "Hello " + name + ", an absence has been recorded for your " + courseTitle + sectionText + dateText + ". Student ID: " + studentNumber + ". If you believe this record is incorrect, please contact your instructor or the academy office.",
      html: '<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">Attendance notice</h1><p>Hello ' + name + ',</p><p>An absence has been recorded for one of your scheduled class sessions.</p><p style="margin:24px 0;padding:16px;background:#eef3ff;border-radius:8px"><strong>' + courseTitle + '</strong><br>' + sectionName + '<br>' + sessionDate + '</p><p>Student ID: <strong>' + studentNumber + '</strong></p><p>If you believe this record is incorrect, please contact your instructor or the academy office.</p><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>',
    };
  }
  if (item.event_type === "announcement") {
    const subject = String(item.payload.subject || "OnTels Academy announcement").replace(/[\\r\\n]/g, " ").slice(0, 180);
    const rawBody = String(item.payload.body || "");
    const safeBody = escapeHtml(rawBody).replace(/\\r?\\n/g, "<br>");
    return {
      subject,
      text: rawBody,
      html: '<div style="margin:0;background:#f4f7fb;padding:32px 16px;font-family:Arial,sans-serif;color:#172033"><div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:32px"><p style="font-size:13px;font-weight:700;letter-spacing:1px;color:#3157a4">ONTELS ACADEMY</p><h1 style="font-size:24px">' + escapeHtml(subject) + '</h1><div style="font-size:15px;line-height:1.7">' + safeBody + '</div><p style="font-size:12px;color:#667085;margin-top:32px">OnTels Academy · Powered by N-Tels</p></div></div>',
    };
  }
  throw new Error("UNSUPPORTED_NOTIFICATION_EVENT");
}
const encoder = new TextEncoder();
function base64(value: string): string {
  const bytes = encoder.encode(value); let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}
function base64Lines(value: string): string { return base64(value).match(/.{1,76}/g)?.join("\r\n") ?? ""; }
async function writeAll(conn: SmtpConnection, value: string): Promise<void> {
  const bytes = encoder.encode(value); let offset = 0;
  while (offset < bytes.length) offset += await conn.write(bytes.subarray(offset));
}
async function readSmtpLine(conn: SmtpConnection): Promise<string> {
  const byte = new Uint8Array(1); let line = "";
  while (true) {
    const count = await conn.read(byte);
    if (count === null) throw new Error("SMTP_CONNECTION_CLOSED");
    if (byte[0] === 10) return line;
    if (byte[0] !== 13) line += String.fromCharCode(byte[0]);
    if (line.length > 2048) throw new Error("SMTP_RESPONSE_TOO_LONG");
  }
}
async function readSmtpResponse(conn: SmtpConnection): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = []; let line = await readSmtpLine(conn);
  const match = /^(\d{3})([ -])/.exec(line);
  if (!match) throw new Error("SMTP_INVALID_RESPONSE");
  const code = Number(match[1]); lines.push(line);
  while (line[3] === "-") {
    line = await readSmtpLine(conn); lines.push(line);
    if (lines.length > 30) throw new Error("SMTP_RESPONSE_TOO_LONG");
  }
  return { code, lines };
}
async function expectSmtp(conn: SmtpConnection, allowed: number[]): Promise<string> {
  const response = await readSmtpResponse(conn);
  if (!allowed.includes(response.code)) throw new Error("SMTP_REJECTED_" + response.code);
  return response.lines.join(" ");
}
async function smtpCommand(conn: SmtpConnection, command: string, allowed: number[]): Promise<string> {
  await writeAll(conn, command + "\r\n"); return await expectSmtp(conn, allowed);
}
async function sendGmailSmtp(item: Notification, content: { subject: string; html: string; text: string }, username: string, appPassword: string, fromAddress: string): Promise<string> {
  const host = "smtp.gmail.com"; let conn: SmtpConnection | undefined;
  try {
    const rawConn = await Deno.connect({ hostname: host, port: 587 }); conn = rawConn;
    await expectSmtp(conn, [220]);
    await smtpCommand(conn, "EHLO ontells-academy.local", [250]);
    await smtpCommand(conn, "STARTTLS", [220]);
    conn = await Deno.startTls(rawConn, { hostname: host });
    await smtpCommand(conn, "EHLO ontells-academy.local", [250]);
    await smtpCommand(conn, "AUTH LOGIN", [334]);
    await smtpCommand(conn, base64(username), [334]);
    await smtpCommand(conn, base64(appPassword.replace(/\s/g, "")), [235]);
    await smtpCommand(conn, "MAIL FROM:<" + fromAddress + ">", [250]);
    await smtpCommand(conn, "RCPT TO:<" + item.recipient_email + ">", [250, 251]);
    await smtpCommand(conn, "DATA", [354]);
    const boundary = "ontels-" + item.id.replace(/[^a-zA-Z0-9]/g, "");
    const messageId = "<notification-" + item.id + "@ontells.academy>";
    const message = [
      "From: OnTels Academy <" + fromAddress + ">",
      "To: <" + item.recipient_email + ">",
      "Subject: " + content.subject, "Date: " + new Date().toUTCString(),
      "Message-ID: " + messageId, "MIME-Version: 1.0",
      'Content-Type: multipart/alternative; boundary="' + boundary + '"', "",
      "--" + boundary, "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64", "", base64Lines(content.text),
      "--" + boundary, "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: base64", "", base64Lines(content.html),
      "--" + boundary + "--", "",
    ].join("\r\n").replace(/(^|\r\n)\./g, "$1..");
    await writeAll(conn, message + ".\r\n");
    const accepted = await expectSmtp(conn, [250]);
    await smtpCommand(conn, "QUIT", [221]).catch(() => undefined);
    return accepted.slice(0, 180);
  } finally { try { conn?.close(); } catch { /* already closed */ } }
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ success: false, error: "METHOD_NOT_ALLOWED" }, 405);
  // Only trusted server-side functions know the service-role key. Never expose it to clients.
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const suppliedKey = req.headers.get("x-internal-worker-key");
  if (!serviceKey || !suppliedKey || suppliedKey !== serviceKey) return json({ success: false, error: "UNAUTHORISED" }, 401);
  const url = Deno.env.get("SUPABASE_URL");
  const smtpUser = Deno.env.get("GMAIL_SMTP_USER");
  const smtpPassword = Deno.env.get("GMAIL_SMTP_APP_PASSWORD");
  const fromAddress = (Deno.env.get("NOTIFICATION_EMAIL_FROM") || smtpUser || "").trim();
  if (!url || !serviceKey || !smtpUser || !smtpPassword || !fromAddress || /[\r\n<>]/.test(fromAddress)) {
    console.error("Notification configuration missing flags", JSON.stringify({ hasSupabaseUrl: !!url, hasServiceRoleKey: !!serviceKey, hasGmailSmtpUser: !!smtpUser, hasGmailSmtpAppPassword: !!smtpPassword, hasFromAddress: !!fromAddress, fromAddressFormatValid: !!fromAddress && !/[\\r\\n<>]/.test(fromAddress) }));
    return json({ success: false, error: "NOTIFICATION_CONFIGURATION_INCOMPLETE", message: "Configure the Supabase service credentials and Gmail SMTP secrets before processing." }, 503);
  }
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  let batchSize = 10;
  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body === "object" && "limit" in body) {
      const value = Number((body as Record<string, unknown>).limit);
      if (!Number.isInteger(value) || value < 1 || value > 20) return json({ success: false, error: "INVALID_LIMIT" }, 400);
      batchSize = value;
    }
  } catch { return json({ success: false, error: "INVALID_JSON" }, 400); }
  const { data: claimed, error: claimError } = await supabase.rpc("claim_notification_outbox", { p_limit: batchSize });
  if (claimError) { console.error("Notification queue claim failed", claimError.code); return json({ success: false, error: "QUEUE_CLAIM_FAILED" }, 500); }
  const items = (claimed ?? []) as Notification[]; let sent = 0; let failed = 0;
  for (const item of items) {
    try {
      if (!/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(item.recipient_email) || /[\r\n]/.test(item.recipient_email)) throw new Error("INVALID_RECIPIENT_EMAIL");
      const content = emailContent(item);
      const providerMessageId = await sendGmailSmtp(item, content, smtpUser, smtpPassword, fromAddress);
      const now = new Date().toISOString();
      const { error: updateError } = await supabase.from("notification_outbox").update({
        status: "sent", updated_at: now, sent_at: now, provider_message_id: providerMessageId,
        processing_started_at: null, last_error_code: null,
      }).eq("id", item.id).eq("status", "processing");
      if (updateError) throw new Error("DELIVERY_STATE_UPDATE_FAILED");
      sent++;
    } catch (error) {
      const code = error instanceof Error ? error.message.slice(0, 80) : "UNKNOWN_SEND_ERROR";
      const terminal = item.attempt_count >= 6;
      const delayMinutes = Math.min(360, 2 ** Math.min(item.attempt_count, 8));
      const nextAttemptAt = new Date(Date.now() + delayMinutes * 60_000).toISOString();
      const { error: updateError } = await supabase.from("notification_outbox").update({
        status: terminal ? "failed" : "queued", updated_at: new Date().toISOString(),
        next_attempt_at: nextAttemptAt, processing_started_at: null, last_error_code: code,
      }).eq("id", item.id).eq("status", "processing");
      if (updateError) console.error("Notification failure state update failed", updateError.code);
      failed++;
    }
  }
  return json({ success: true, claimed: items.length, sent, failed });
});