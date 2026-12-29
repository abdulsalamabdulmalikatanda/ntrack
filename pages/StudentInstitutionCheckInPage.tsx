import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import { getCurrentDeviceInstallationHash } from "../src/services/deviceManagementService";

type AssignedShift = {
  id: string;
  name: string;
  sort_order: number;
  suggested_start_time: string | null;
  suggested_end_time: string | null;
};
type Props = { institutionSlug?: string };

function displayTime(value: string | null) {
  if (!value) return "Not configured";
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour = hours % 12 || 12;
  return `${hour}:${String(minutes).padStart(2, "0")} ${suffix}`;
}

function getBrowserLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location services. Try another supported browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, error => {
      if (error.code === error.PERMISSION_DENIED) reject(new Error("Location permission was denied. Enable location access for NTrack, then try again."));
      else if (error.code === error.TIMEOUT) reject(new Error("Your location request timed out. Move to an open area and try again."));
      else reject(new Error("Your current GPS location could not be found. Turn on device location and try again."));
    }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

function friendlyCheckInError(cause: unknown) {
  const message = cause instanceof Error ? cause.message : "";
  if (/outside the approved institution attendance area/i.test(message)) return "You appear to be outside the institution's approved attendance area. Move to the institution and try again.";
  if (/approved device|registered device/i.test(message)) return "This device is not approved for your account. Open My Devices or contact the institution administrator for help.";
  if (/already been recorded/i.test(message)) return "Your attendance for this section has already been recorded today.";
  if (/GPS|location|accuracy/i.test(message)) return message;
  if (/not assigned to this shift/i.test(message)) return "You are not currently assigned to this section. Contact the institution administrator.";
  if (/active, approved student account/i.test(message)) return "Your student account is not yet active and approved for attendance.";
  return message || "We could not record your attendance. Please try again or ask your instructor for assistance.";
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
      if (!auth.user) throw new Error("Please sign in with your approved student account before checking in.");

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
        .select("id,name,sort_order,suggested_start_time,suggested_end_time")
        .in("id", ids)
        .eq("is_active", true)
        .order("sort_order");
      if (shiftsError) throw shiftsError;

      const available = (shiftRows ?? []) as AssignedShift[];
      setShifts(available);
      setSelectedShiftId(current => available.some(item => item.id === current) ? current : available.length === 1 ? available[0].id : "");
    } catch (cause) {
      setError(friendlyCheckInError(cause));
    } finally {
      setLoading(false);
    }
  }, [institutionSlug]);

  useEffect(() => { void load(); }, [load]);

  const selectedShift = useMemo(() => shifts.find(item => item.id === selectedShiftId) ?? null, [shifts, selectedShiftId]);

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
      setSuccess(`Your ${selectedShift?.name ?? "section"} attendance has been recorded successfully.`);
    } catch (cause) {
      setError(friendlyCheckInError(cause));
    } finally {
      setBusy(false);
    }
  };

  return <div className="live-workspace">
    <div className="hero-row">
      <div>
        <span className="page-title">Student Check In</span>
        <span className="page-subtitle">Confirm your attendance for your assigned section.</span>
      </div>
      <Badge tone={success ? "success" : "info"}>{success ? "Recorded" : "Student attendance"}</Badge>
    </div>

    <div className="card directory-card" style={{ maxWidth: 760, margin: "20px auto", padding: 24 }}>
      {loading ? <StateBlock icon="clock" title="Loading your assigned sections" detail="NTrack is checking the active sections linked to your student account." /> :
        error && shifts.length === 0 ? <StateBlock icon="alert" title="Unable to load check-in" detail={error} /> :
        shifts.length === 0 ? <StateBlock icon="calendar" title="No active section assigned" detail="Your account does not currently have an active section assignment. Please contact the institution administrator." /> :
        <>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div>
              <span className="page-subtitle" style={{ display: "block", marginBottom: 5 }}>YOUR ASSIGNED SECTION{shifts.length > 1 ? "S" : ""}</span>
              <strong style={{ fontSize: 20 }}>{selectedShift?.name ?? "Select your section"}</strong>
            </div>
            <Badge tone="success">{shifts.length === 1 ? "Automatically selected" : `${shifts.length} active assignments`}</Badge>
          </div>

          {shifts.length > 1 && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 18 }}>
            {shifts.map(shift => <button type="button" key={shift.id} onClick={() => { setSelectedShiftId(shift.id); setSuccess(""); setError(""); }}
              aria-pressed={selectedShiftId === shift.id}
              style={{ textAlign: "left", padding: 15, borderRadius: 12, border: selectedShiftId === shift.id ? "2px solid var(--color-primary, #2563eb)" : "1px solid var(--border, #e5e7eb)", background: "var(--surface, #fff)", cursor: "pointer" }}>
              <strong>{shift.name}</strong>
              {selectedShiftId === shift.id && <span style={{ display: "block", marginTop: 5 }}><Badge tone="info">Selected</Badge></span>}
            </button>)}
          </div>}

          {selectedShift && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: 20 }}>
            <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}>
              <span className="page-subtitle" style={{ display: "block" }}>Section starts</span>
              <strong>{displayTime(selectedShift.suggested_start_time)}</strong>
            </div>
            <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}>
              <span className="page-subtitle" style={{ display: "block" }}>Section ends</span>
              <strong>{displayTime(selectedShift.suggested_end_time)}</strong>
            </div>
          </div>}

          <div className="security-note" style={{ marginTop: 18 }}>
            <span>
              <strong>Before marking attendance</strong>
              <span>Use your approved registered device, turn on precise location and make sure you have an internet connection. Your phone camera is only needed to scan the institution QR code; NTrack does not need camera access for this check-in.</span>
            </span>
          </div>

          {success && <div className="form-message success" role="status" style={{ marginTop: 18 }}>{success}</div>}
          {error && <div className="form-message error" role="alert" style={{ marginTop: 18 }}>{error}</div>}

          {!success && <div style={{ marginTop: 20 }}>
            <Action disabled={!selectedShiftId || busy} onClick={() => void checkIn()}>
              {busy ? "Checking your device and location…" : "Mark My Attendance"}
            </Action>
          </div>}
        </>
      }

      <div style={{ marginTop: 18, display: "flex", gap: 10, flexWrap: "wrap" }}>
        <Action variant="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh sections</Action>
      </div>
    </div>
    <div className="security-note">
      <span>
        <strong>Secure attendance verification</strong>
        <span>NTrack checks your approved student account, active section assignment, registered device and GPS distance from an approved institution location before saving attendance.</span>
      </span>
    </div>
  </div>;
}
