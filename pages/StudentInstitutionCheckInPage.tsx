import { useCallback, useEffect, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import { getCurrentDeviceInstallationHash } from "../src/services/deviceManagementService";

type AssignedShift = { id: string; name: string; sort_order: number };
type Props = { institutionSlug?: string };

function getBrowserLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location services."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, error => {
      if (error.code === error.PERMISSION_DENIED) reject(new Error("Location permission was denied. Enable location access for NTrack and try again."));
      else if (error.code === error.TIMEOUT) reject(new Error("Your location request timed out. Move to an open area and try again."));
      else reject(new Error("Unable to get your current GPS location. Turn on device location and try again."));
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

export default function StudentInstitutionCheckInPage({ institutionSlug }: Props) {
  const [shifts, setShifts] = useState<AssignedShift[]>([]);
  const [selectedShiftId, setSelectedShiftId] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [resolvedSlug, setResolvedSlug] = useState(institutionSlug?.trim() ?? "");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Please sign in with your student account before checking in.");
      let slug = institutionSlug?.trim() ?? "";
      if (!slug) {
        const { data: profile, error: profileError } = await supabase.from("profiles").select("organisation_id").eq("id", auth.user.id).single();
        if (profileError) throw profileError;
        if (!profile?.organisation_id) throw new Error("Your account is not linked to an institution.");
        const { data: org, error: orgError } = await supabase.from("organisations").select("slug").eq("id", profile.organisation_id).single();
        if (orgError) throw orgError;
        slug = org.slug;
      }
      setResolvedSlug(slug);
      const { data: assignments, error: assignmentError } = await supabase
        .from("student_shift_assignments")
        .select("shift_id")
        .eq("student_profile_id", auth.user.id)
        .is("ended_at", null);
      if (assignmentError) throw assignmentError;
      const ids = [...new Set((assignments ?? []).map(row => row.shift_id))];
      if (!ids.length) {
        setShifts([]);
        setSelectedShiftId("");
        return;
      }
      const { data: shiftRows, error: shiftsError } = await supabase
        .from("training_shifts")
        .select("id,name,sort_order")
        .in("id", ids)
        .eq("is_active", true)
        .order("sort_order");
      if (shiftsError) throw shiftsError;
      const available = (shiftRows ?? []) as AssignedShift[];
      setShifts(available);
      setSelectedShiftId(current => available.some(item => item.id === current) ? current : available.length === 1 ? available[0].id : "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your assigned shifts.");
    } finally {
      setLoading(false);
    }
  }, [institutionSlug]);

  useEffect(() => { void load(); }, [load]);

  const checkIn = async () => {
    if (!selectedShiftId || busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const [installationIdHash, position] = await Promise.all([
        getCurrentDeviceInstallationHash(),
        getBrowserLocation(),
      ]);
      const { error: checkInError } = await getSupabaseClient().rpc("student_check_in_with_institution_qr", {
        p_organisation_slug: resolvedSlug,
        p_shift_id: selectedShiftId,
        p_installation_id_hash: installationIdHash,
        p_latitude: position.coords.latitude,
        p_longitude: position.coords.longitude,
        p_location_accuracy_meters: position.coords.accuracy,
      });
      if (checkInError) throw checkInError;
      const shiftName = shifts.find(item => item.id === selectedShiftId)?.name ?? "selected shift";
      setSuccess("Your " + shiftName + " attendance has been recorded successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to record your attendance.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">Student attendance check-in</span><span className="page-subtitle">Scan the institution QR, choose your assigned shift and verify your current location.</span></div>
      <Badge tone={success ? "success" : "info"}>{success ? "Recorded" : "Institution QR"}</Badge>
    </div>
    <div className="card directory-card" style={{ maxWidth: 720, margin: "20px auto", padding: 22 }}>
      {loading ? <StateBlock icon="clock" title="Loading your assigned shifts" detail="Checking the shifts linked to your student account." /> :
        error && shifts.length === 0 ? <StateBlock icon="alert" title="Unable to continue" detail={error} /> :
        shifts.length === 0 ? <StateBlock icon="calendar" title="No active shift assignment" detail="Your account does not have an active shift assignment. Please contact the institution administrator." /> :
        <>
          <StateBlock icon="scan" title="Choose the shift you are attending" detail="Only shifts assigned to your account are available. Each shift is recorded separately." />
          <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
            {shifts.map(shift => <button type="button" key={shift.id} onClick={() => { setSelectedShiftId(shift.id); setSuccess(""); }}
              aria-pressed={selectedShiftId === shift.id}
              style={{ textAlign: "left", padding: 16, borderRadius: 12, border: selectedShiftId === shift.id ? "2px solid var(--color-primary, #2563eb)" : "1px solid var(--border, #e5e7eb)", background: "var(--surface, #fff)", cursor: "pointer" }}>
              <strong>{shift.name}</strong>{selectedShiftId === shift.id && <Badge tone="info">Selected</Badge>}
            </button>)}
          </div>
          {success && <div className="form-message success" role="status">{success}</div>}
          {selectedShiftId && !success && <div style={{ marginTop: 18 }}>
            <Action disabled={busy} onClick={() => void checkIn()}>{busy ? "Verifying device and location…" : "Verify location and check in"}</Action>
          </div>}
        </>
      }
      {error && shifts.length > 0 && <div className="form-message error" role="alert">{error}</div>}
      <div style={{ marginTop: 16 }}><Action variant="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh shifts</Action></div>
    </div>
    <div className="security-note"><span><strong>Attendance verification</strong><span>NTrack checks your approved account, registered device, shift assignment and GPS distance from an active institution location. Allow precise location access when prompted.</span></span></div>
  </div>;
}
