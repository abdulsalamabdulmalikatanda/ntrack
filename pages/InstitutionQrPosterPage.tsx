import { useEffect, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, SectionTitle, StateBlock } from "../components/ui";
import { getInstitutionAttendanceQr, type InstitutionAttendanceQr } from "../src/services/institutionAttendanceQrService";

type Props = { role: Role; notify: (message: string) => void };

export default function InstitutionQrPosterPage({ role, notify }: Props) {
  const [qr, setQr] = useState<InstitutionAttendanceQr | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      setQr(await getInstitutionAttendanceQr());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the institution QR.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const openForPrinting = () => {
    if (!qr) return;

    // Open the print window directly inside the button click so mobile browsers
    // do not treat it as a delayed popup. Render the SVG inline instead of
    // navigating to a data: URL, which many Android browsers block.
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      notify("Your browser blocked the print window. Allow pop-ups for this site, then try again.");
      return;
    }

    printWindow.document.open();
    printWindow.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>nTells - Scan to Enter</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: Arial, sans-serif; color: #102a43; background: #fff; }
    main { width: 100%; text-align: center; padding: 20px; }
    .logo { font-size: 42px; line-height: 1; font-weight: 800; letter-spacing: -2px; color: #102a43; margin: 0 0 30px; }
    .logo span { color: #1686c9; }
    .qr { width: min(100%, 470px); height: auto; display: block; margin: 0 auto 30px; }
    h2 { font-size: 30px; letter-spacing: 2px; margin: 0; font-weight: 800; }
    .print { margin-top: 24px; padding: 12px 24px; border: 0; border-radius: 8px; background: #102a43; color: white; font-size: 16px; cursor: pointer; }
    @media print { body { min-height: auto; } main { padding: 0; } .print { display: none; } }
  </style>
</head>
<body>
  <main>
    <div class="logo">n<span>Tells</span></div>
    ${qr.svg}
    <h2>SCAN TO ENTER</h2>
    <button class="print" onclick="window.print()">Print poster</button>
  </main>
</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
  };
    printWindow.document.write(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeName} - Attendance QR Poster</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: Arial, sans-serif; color: #102a43; background: #fff; }
    main { width: 100%; max-width: 720px; text-align: center; padding: 24px; }
    h1 { font-size: 30px; margin: 0 0 12px; }
    .eyebrow { font-size: 13px; letter-spacing: 2px; font-weight: 700; margin-bottom: 18px; }
    .qr { width: min(100%, 430px); height: auto; display: block; margin: 24px auto; }
    h2 { font-size: 25px; letter-spacing: 1px; margin: 18px 0 12px; }
    p { font-size: 16px; line-height: 1.6; margin: 8px auto; max-width: 540px; }
    .brand { margin-top: 28px; font-size: 13px; color: #52606d; }
    .print { margin-top: 24px; padding: 12px 24px; border: 0; border-radius: 8px; background: #102a43; color: white; font-size: 16px; cursor: pointer; }
    @media print { body { min-height: auto; } main { max-width: none; padding: 0; } .print { display: none; } }
  </style>
</head>
<body>
  <main>
    <div class="eyebrow">OFFICIAL INSTITUTION ATTENDANCE</div>
    <h1>${safeName}</h1>
    ${qr.svg}
    <h2>SCAN TO MARK ATTENDANCE</h2>
    <p>Sign in with your approved student account. Your active class sessions will appear automatically.</p>
    <p>One QR code for every class.</p>
    <div class="brand">Powered by N-Tels · OnTells Academy</div>
    <button class="print" onclick="window.print()">Print poster</button>
  </main>
</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
  };

  if (role !== "Admin" && role !== "Super Admin" && role !== "Instructor") {
    return <StateBlock icon="shield" title="Access restricted" detail="Only authorised institutional staff can access the attendance QR poster." />;
  }

  return <>
    <div className="hero-row">
      <div><span className="page-title">Institution QR Poster</span><span className="page-subtitle">One permanent attendance QR for all OnTells Academy classes.</span></div>
      <Action variant="secondary" icon="scan" disabled={loading} onClick={() => void load()}>{loading ? "Loading…" : "Refresh QR"}</Action>
    </div>
    <div className="status-banner"><Icon name="scan" /><div><strong>One QR. Every class.</strong><span>Display this same QR at the institution's attendance point. Students scan it, sign in and select an eligible open class if more than one is available.</span></div><Badge tone="success">Institution-wide</Badge></div>
    <div className="card directory-card" style={{ maxWidth: 760, padding: 24 }}>
      {loading ? <StateBlock icon="clock" title="Preparing institution QR" detail="Loading the official QR poster for your organisation." /> :
        error ? <><StateBlock icon="alert" title="QR poster unavailable" detail={error} /><Action onClick={() => void load()}>Try again</Action></> :
        qr ? <>
          <SectionTitle title={qr.organisation_name} subtitle="Official institution attendance QR · Keep this poster at the school entrance or designated attendance point." />
          <div style={{ display: "grid", justifyItems: "center", gap: 14, padding: 20 }}>
            <img alt="Permanent OnTells Academy institution attendance QR code" src={"data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(qr.svg)))} style={{ width: "min(100%, 360px)", background: "#fff", padding: 12, border: "1px solid #e5e7eb", borderRadius: 12 }} />
            <strong>SCAN TO MARK ATTENDANCE</strong>
            <span className="page-subtitle">Students must sign in with their approved account. The system checks their active enrolments and open class sessions.</span>
          </div>
          <div className="session-actions"><Action icon="download" onClick={openForPrinting}>Open QR to print</Action><Action variant="secondary" onClick={() => { void navigator.clipboard?.writeText(window.location.origin + "/?institution_qr=" + qr.organisation_slug); notify("Institution check-in link copied."); }}>Copy check-in link</Action></div>
          <div className="security-note"><Icon name="shield"/><div><strong>Attendance protection</strong><span>The QR identifies the institution; it does not mark attendance by itself. The database verifies the signed-in student's approval, enrolment, open session and duplicate status. Staff manual attendance remains available.</span></div></div>
        </> : null}
    </div>
  </>;
}
