import { useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import { getCurrentDeviceInstallationHash } from "../src/services/deviceManagementService";

type Props = { sessionId: string; token: string };

export default function StudentSessionCheckInPage({ sessionId, token }: Props) {
  const [busy, setBusy] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState("");

  const checkIn = async () => {
    if (busy || complete) return;
    setBusy(true);
    setError("");
    try {
      const { data: auth } = await getSupabaseClient().auth.getUser();
      if (!auth.user) throw new Error("Please sign in with your approved student account, then return to this page.");
      const installationIdHash = await getCurrentDeviceInstallationHash();
      const { error: checkInError } = await getSupabaseClient().rpc("student_check_in_with_session_qr", {
        p_session_id: sessionId,
        p_raw_token: token,
        p_installation_id_hash: installationIdHash,
      });
      if (checkInError) throw checkInError;
      setComplete(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to complete attendance check-in.");
    } finally {
      setBusy(false);
    }
  };

  if (!sessionId || !token || token.length > 64) {
    return <StateBlock icon="alert" title="Invalid attendance link" detail="Scan the current QR code displayed by your instructor or contact the institution." />;
  }

  return <div className="live-workspace">
    <div className="hero-row"><div><span className="page-title">Class attendance check-in</span><span className="page-subtitle">OnTells Academy · Secure session verification</span></div><Badge tone={complete ? "success" : "warning"}>{complete ? "Recorded" : "Confirmation required"}</Badge></div>
    {complete ? <StateBlock icon="check" title="Attendance recorded successfully" detail="Your check-in has been saved for this class session. You can return to your student workspace." /> :
      <div className="card directory-card" style={{maxWidth:620,margin:"24px auto",padding:24}}>
        <StateBlock icon="scan" title="Confirm your attendance" detail="Only continue if you are physically present for this class. The system will verify that your student account is approved, actively enrolled and that this session is open." />
        {error && <div className="form-message error" role="alert">{error}</div>}
        <Action disabled={busy} onClick={() => void checkIn()}>{busy ? "Verifying…" : "Confirm check-in"}</Action>
      </div>}
  </div>;
}
