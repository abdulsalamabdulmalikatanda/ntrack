import { useEffect, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { verifyCertificate } from "../src/services/awardService";

type VerificationResult = {
  is_valid: boolean; status: string; certificate_number: string | null; certificate_title: string | null;
  institution_name: string | null; student_name: string | null; issued_at: string | null;
};

function formatLagosDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

export default function CertificateVerificationPage({ certificateNumber = "" }: { certificateNumber?: string }) {
  const [value, setValue] = useState(certificateNumber);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const verify = async (code = value) => {
    if (!code.trim()) { setError("Enter the certificate verification number."); return; }
    setLoading(true); setError(""); setResult(null);
    try { setResult(await verifyCertificate(code)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to verify this certificate."); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (certificateNumber) void verify(certificateNumber); }, [certificateNumber]);

  return <div className="auth-shell certificate-verification-shell">
    <div className="auth-brand"><div className="brand"><strong>nTells</strong></div><span>nTells · Certificate verification</span></div>
    <div className="auth-panel"><div className="auth-card card">
      <span className="page-title">Verify a certificate</span>
      <span className="page-subtitle">Check whether a certificate from nTells was officially issued and remains valid.</span>
      <label>Certificate verification number<input value={value} onChange={event => setValue(event.target.value)} placeholder="NTL-CERT-2026-XXXXXXXX"/></label>
      <Action onClick={() => void verify()} disabled={loading}>{loading ? "Checking…" : "Verify certificate"}</Action>
      {error && <StateBlock icon="alert" title="Verification could not be completed" detail={error}/>}
      {result && <div className="verification-result">
        <Badge tone={result.is_valid ? "success" : "danger"}>{result.is_valid ? "Valid certificate" : result.status === "revoked" ? "Certificate revoked" : "No matching certificate"}</Badge>
        {result.certificate_number && <><h3>{result.certificate_title}</h3><p><strong>Certificate number:</strong> {result.certificate_number}</p><p><strong>Student:</strong> {result.student_name}</p><p><strong>Institution:</strong> {result.institution_name}</p><p><strong>Issued:</strong> {result.issued_at ? formatLagosDate(result.issued_at) : "—"}</p></>}
        {!result.certificate_number && <p>No certificate record matches the number entered. Check the number and try again.</p>}
      </div>}
      <p className="page-subtitle">This check confirms the certificate record only. It does not display attendance history or private student contact information.</p>
    </div></div>
  </div>;
}
