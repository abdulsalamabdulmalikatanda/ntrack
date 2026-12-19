import { useEffect, useState } from "react";
import { Action, Badge, Icon, SectionTitle, StateBlock } from "../components/ui";
import { getInstitutionAttendanceQr, type InstitutionAttendanceQr } from "../src/services/institutionAttendanceQrService";

type Props = { role: "Admin" | "Super Admin" | "Instructor"; notify: (message: string) => void };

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
    const dataUrl = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(qr.svg)));
    window.open(dataUrl, "_blank", "noopener,noreferrer");
  };

  if (role !== "Admin" && role !== "Super Admin" && role !== "Instructor") {
    return <StateBlock icon="shield" title="Access restricted" detail="Only authorised institutional staff can access the attendance QR poster." />;
  }

  return <>
    <div className="hero-row">
      <div><span className="page-title">Institution QR Poster</span><span className="page-subtitle">One permanent attendance QR for all OnTells Academy classes.</span></div>
      <Action variant="secondary" icon="refresh-cw" disabled={loading} onClick={() => void load()}>{loading ? "Loading…" : "Refresh QR"}</Action>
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
