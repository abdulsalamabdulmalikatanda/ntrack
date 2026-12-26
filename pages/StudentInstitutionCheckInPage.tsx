import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import { getCurrentDeviceInstallationHash } from "../src/services/deviceManagementService";

type OpenSession = {
  session_id: string;
  course_code: string;
  course_title: string;
  section_code: string;
  section_name: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  already_checked_in: boolean;
};

type Props = { institutionSlug?: string };

function formatTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

export default function StudentInstitutionCheckInPage({ institutionSlug }: Props) {
  const [sessions, setSessions] = useState<OpenSession[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [resolvedInstitutionSlug, setResolvedInstitutionSlug] = useState(institutionSlug?.trim() ?? "");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Please sign in with your approved student account before checking in.");
      let activeInstitutionSlug = institutionSlug?.trim() ?? "";
      if (!activeInstitutionSlug) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles").select("organisation_id").eq("id", auth.user.id).single();
        if (profileError) throw profileError;
        if (!profile?.organisation_id) throw new Error("Your student account is not linked to an institution.");
        const { data: organisation, error: organisationError } = await supabase
          .from("organisations").select("slug").eq("id", profile.organisation_id).single();
        if (organisationError) throw organisationError;
        activeInstitutionSlug = organisation.slug;
      }
      setResolvedInstitutionSlug(activeInstitutionSlug);
      const { data, error: queryError } = await supabase.rpc("list_student_institution_open_sessions", {
        p_organisation_slug: activeInstitutionSlug,
      });
      if (queryError) throw queryError;
      const rows = (data ?? []) as OpenSession[];
      setSessions(rows);
      setSelectedId(current => rows.length === 1 ? rows[0].session_id : rows.some(row => row.session_id === current) ? current : "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to find your current class sessions.");
    } finally {
      setLoading(false);
    }
  }, [institutionSlug]);

  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(() => sessions.find(row => row.session_id === selectedId) ?? null, [sessions, selectedId]);

  const checkIn = async () => {
    if (!selected || selected.already_checked_in || busy) return;
    setBusy(true);
    setError("");
    try {
      const installationIdHash = await getCurrentDeviceInstallationHash();
      const { error: checkInError } = await getSupabaseClient().rpc("student_check_in_via_institution_qr", {
        p_organisation_slug: resolvedInstitutionSlug,
        p_session_id: selected.session_id,
        p_installation_id_hash: installationIdHash,
      });
      if (checkInError) throw checkInError;
      setComplete(true);
      setSessions(rows => rows.map(row => row.session_id === selected.session_id ? { ...row, already_checked_in: true } : row));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to record your attendance.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">Institution attendance check-in</span><span className="page-subtitle">OnTells Academy · One QR for every class</span></div>
      <Badge tone={complete ? "success" : "info"}>{complete ? "Recorded" : "Institution QR"}</Badge>
    </div>
    <div className="card directory-card" style={{ maxWidth: 720, margin: "20px auto", padding: 22 }}>
      {loading ? <StateBlock icon="clock" title="Checking your timetable" detail="Finding class sessions that are open and linked to your active enrolments." /> :
        error && sessions.length === 0 ? <StateBlock icon="alert" title="Unable to continue" detail={error} /> :
        sessions.length === 0 ? <StateBlock icon="calendar" title="No eligible class is open right now" detail="Your attendance can be recorded when one of your enrolled class sessions is open. Please ask your instructor if you believe this is incorrect." /> :
        <>
          <StateBlock icon="scan" title={sessions.length === 1 ? "Your active class is ready" : "Choose your active class"} detail="Only sessions on your approved timetable and active enrolments are shown." />
          <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
            {sessions.map(session => (
              <button
                type="button"
                key={session.session_id}
                className="card"
                onClick={() => setSelectedId(session.session_id)}
                aria-pressed={selectedId === session.session_id}
                style={{ textAlign: "left", padding: 14, border: selectedId === session.session_id ? "2px solid var(--color-primary, #2563eb)" : "1px solid var(--border, #e5e7eb)", cursor: "pointer", background: "var(--surface, #fff)" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <strong>{session.course_code} · {session.course_title}</strong>
                  {session.already_checked_in ? <Badge tone="success">Already recorded</Badge> : <Badge tone="warning">Check-in available</Badge>}
                </div>
                <div className="page-subtitle">{session.section_code} · {session.section_name} · {formatTime(session.starts_at, timezone)}–{formatTime(session.ends_at, timezone)}</div>
              </button>
            ))}
          </div>
          {selected && <div style={{ marginTop: 18 }}>
            {selected.already_checked_in || complete
              ? <StateBlock icon="check" title="Attendance already recorded" detail="Your attendance for this session is safely recorded. You do not need to check in again." />
              : <Action disabled={busy} onClick={() => void checkIn()}>{busy ? "Verifying…" : "Confirm attendance"}</Action>}
          </div>}
        </>
      }
      {error && sessions.length > 0 && <div className="form-message error" role="alert">{error}</div>}
      <div style={{ marginTop: 16 }}><Action variant="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh sessions</Action></div>
    </div>
    <div className="security-note"><span><strong>Attendance checks</strong><span>Your account must be approved and actively enrolled. Attendance is accepted only during an open class session. Staff can still record attendance manually when needed.</span></span></div>
  </div>;
}
