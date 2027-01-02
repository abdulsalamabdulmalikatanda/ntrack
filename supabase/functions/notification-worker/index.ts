import { createClient } from "npm:@supabase/supabase-js@2";

type Notification = {
  id: string;
  event_type: "student_approved" | "student_rejected" | "student_absence" | "announcement" | "shift_awards_ready" | "shift_award_approved";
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
function brandedEmail(title: string, body: string): string {
  const appUrl = (Deno.env.get("PUBLIC_APP_URL") || "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app").replace(/\/$/, "");
  const logoUrl = appUrl + "/ntells-logo.svg";
  return `
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f2f5f9;font-family:Arial,Helvetica,sans-serif;color:#172033">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">An official update from nTells.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f2f5f9;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#fff;border:1px solid #e6eaf0;border-radius:14px;overflow:hidden">
<tr><td style="height:6px;background:#ed2638;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td align="center" style="padding:26px 28px 18px"><img src="${logoUrl}" width="210" alt="nTells" style="display:block;width:210px;max-width:80%;height:auto;border:0;outline:none;text-decoration:none"></td></tr>
<tr><td style="padding:8px 32px 32px"><div style="height:3px;width:52px;background:#ed2638;border-radius:3px;margin:0 0 20px"></div>
<h1 style="margin:0 0 18px;font-size:24px;line-height:1.3;color:#102b52;font-weight:700">${title}</h1>
<div style="font-size:15px;line-height:1.75;color:#344054">${body}</div></td></tr>
<tr><td style="padding:20px 28px;background:#f7f9fc;border-top:1px solid #e8edf3;text-align:center">
<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:#667085">This is an official email from nTells.</p>
<p style="margin:0;font-size:11px;line-height:1.5;color:#98a2b3">NTrack is the platform powering the institution's academic services.</p></td></tr>
<tr><td style="height:4px;background:#102b52;font-size:0;line-height:0">&nbsp;</td></tr></table></td></tr></table></body></html>`;
}
function emailContent(item: Notification): { subject: string; html: string; text: string } {
  const name = escapeHtml(item.payload.full_name || "Student");
  if (item.event_type === "student_approved") {
    const studentNumber = escapeHtml(item.payload.student_number || "");
    const subject = "Your nTells Academy application has been approved";
    const text = "Hello " + name + ", your application has been approved. Your student ID is " + studentNumber + ". You can now sign in to your student account.";
    const body = '<p>Hello ' + name + ',</p><p>Your application to nTells Academy has been approved. Welcome to the academy.</p><div style="margin:24px 0;padding:18px 20px;background:#f0f5fb;border-left:4px solid #ed2638;border-radius:8px"><span style="font-size:12px;color:#667085">YOUR STUDENT ID</span><br><strong style="font-size:21px;color:#102b52">' + studentNumber + '</strong></div><p>You can now sign in using the email address you registered with.</p>';
    return { subject, text, html: brandedEmail("Your application is approved", body) };
  }
  if (item.event_type === "student_rejected") {
    const rawReason = String(item.payload.rejection_reason || "Please contact the academy for further information.");
    const reason = escapeHtml(rawReason);
    const subject = "An update on your nTells Academy application";
    const text = "Hello " + name + ", your application was not approved at this time. Reason: " + rawReason;
    const body = '<p>Hello ' + name + ',</p><p>Thank you for applying to nTells Academy. We are unable to approve your application at this time.</p><div style="padding:16px 18px;background:#f7f9fc;border-left:4px solid #102b52;border-radius:8px"><strong style="color:#102b52">Review note</strong><br>' + reason + '</div><p>If you need clarification, please contact the academy.</p>';
    return { subject, text, html: brandedEmail("Application update", body) };
  }
  if (item.event_type === "student_absence") {
    const studentNumber = escapeHtml(item.payload.student_number || "");
    const courseTitle = escapeHtml(item.payload.course_title || "your scheduled class");
    const sectionName = escapeHtml(item.payload.section_name || "");
    const sessionDate = escapeHtml(item.payload.session_date || "");
    const subject = "Attendance notice from nTells Academy";
    const text = "Hello " + name + ", an absence has been recorded for your " + courseTitle + (sectionName ? " (" + sectionName + ")" : "") + (sessionDate ? " on " + sessionDate : "") + ". Student ID: " + studentNumber + ". If you believe this record is incorrect, please contact your instructor or the academy office.";
    const body = '<p>Hello ' + name + ',</p><p>An absence has been recorded for one of your scheduled class sessions.</p><div style="margin:22px 0;padding:18px 20px;background:#f0f5fb;border-left:4px solid #ed2638;border-radius:8px"><strong style="color:#102b52">' + courseTitle + '</strong><br>' + sectionName + '<br>' + sessionDate + '</div><p>Student ID: <strong>' + studentNumber + '</strong></p><p>If you believe this record is incorrect, please contact your instructor or the academy office.</p>';
    return { subject, text, html: brandedEmail("Attendance notice", body) };
  }
  if (item.event_type === "shift_awards_ready") {
    const periodName = escapeHtml(item.payload.period_name || "the completed award period");
    const winnerCount = Number(item.payload.winner_count || 0);
    const subject = "Action required: attendance awards ready for review";
    const text = "Hello " + name + ", attendance award results for " + String(item.payload.period_name || "the completed period") + " are ready for your institution to review. " + winnerCount + " award position(s) were calculated. Sign in to NTrack to review and approve eligible winners.";
    const body = '<p>Hello ' + name + ',</p><p>The attendance award period <strong>' + periodName + '</strong> has ended, and NTrack has completed the automatic attendance ranking.</p><div style="margin:22px 0;padding:18px 20px;background:#f0f5fb;border-left:4px solid #ed2638;border-radius:8px"><span style="font-size:12px;color:#667085">AWARD POSITIONS READY FOR REVIEW</span><br><strong style="font-size:25px;color:#102b52">' + winnerCount + '</strong></div><p>Please sign in to NTrack and review the results. Certificates will only become available to students after an administrator approves the award and issues the certificate.</p><p style="margin:24px 0"><a href="' + escapeHtml((Deno.env.get("PUBLIC_APP_URL") || "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app").replace(/\\/$/, "")) + '" style="display:inline-block;padding:12px 20px;background:#102b52;color:#fff;text-decoration:none;border-radius:7px;font-weight:700">Review awards in NTrack</a></p>';
    return { subject, text, html: brandedEmail("Attendance awards are ready for review", body) };
  }
  if (item.event_type === "shift_award_approved") {
    const awardTitle = escapeHtml(item.payload.award_title || "Attendance Award");
    const shiftName = escapeHtml(item.payload.shift_name || "your assigned shift");
    const periodName = escapeHtml(item.payload.period_name || "the award period");
    const subject = "Congratulations! Your NTrack attendance award is ready";
    const text = "Congratulations " + name + "! Your " + String(item.payload.award_title || "Attendance Award") + " for " + String(item.payload.shift_name || "your shift") + " during " + String(item.payload.period_name || "the award period") + " has been approved. Your certificate is now available in Awards & Certificates.";
    const body = '<p>Hello ' + name + ',</p><p>Congratulations! Your attendance award has been approved by the institution.</p><div style="margin:22px 0;padding:18px 20px;background:#f0f5fb;border-left:4px solid #ed2638;border-radius:8px"><span style="font-size:12px;color:#667085">YOUR AWARD</span><br><strong style="font-size:20px;color:#102b52">' + awardTitle + '</strong><p style="margin:8px 0 0;color:#475467">Shift: ' + shiftName + '<br>Period: ' + periodName + '</p></div><p>Your certificate is now available in the Awards &amp; Certificates section of your NTrack student dashboard.</p><p style="margin:24px 0"><a href="' + escapeHtml((Deno.env.get("PUBLIC_APP_URL") || "https://ntrack-git-ontells-implementation-phase-1-matech2.vercel.app").replace(/\\/$/, "")) + '" style="display:inline-block;padding:12px 20px;background:#102b52;color:#fff;text-decoration:none;border-radius:7px;font-weight:700">View my certificate</a></p>';
    return { subject, text, html: brandedEmail("Congratulations on your attendance award", body) };
  }
  if (item.event_type === "announcement") {
    const subject = String(item.payload.subject || "nTells Academy announcement").replace(/[\r\n]/g, " ").slice(0, 180);
    const rawBody = String(item.payload.body || "");
    const safeBody = escapeHtml(rawBody).replace(/\r?\n/g, "<br>");
    return { subject, text: rawBody, html: brandedEmail(escapeHtml(subject), '<div style="font-size:15px;line-height:1.75">' + safeBody + '</div>') };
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
      "From: nTells | NTrack <" + fromAddress + ">",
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