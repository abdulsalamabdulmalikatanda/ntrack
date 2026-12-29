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
  operating_days: number[] | null;
  on_time_grace_minutes: number | null;
  late_window_minutes: number | null;
};
type Props = { institutionSlug?: string };
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function displayTime(value: string | null) {
  if (!value) return "Not configured";
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}
function minutesFromTime(value: string | null) {
  if (!value) return null;
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return hours * 60 + minutes;
}
function formatMinute(value: number) {
  const normalized = ((value % 1440) + 1440) % 1440;
  return displayTime(`${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`);
}
function getInstitutionClock(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = WEEKDAYS.indexOf(values.weekday) + 1;
  return { day, minute: Number(values.hour) * 60 + Number(values.minute) };
}
function getScheduleState(shift: AssignedShift, timezone: string, earlyMinutes: number) {
  const start = minutesFromTime(shift.suggested_start_time);
  const end = minutesFromTime(shift.suggested_end_time);
  if (start == null || end == null || shift.on_time_grace_minutes == null || shift.late_window_minutes == null || !shift.operating_days?.length) {
    return { label: "Needs configuration", detail: "The institution administrator must finish setting this section's attendance rules.", tone: "warning" as const, canCheckIn: false };
  }
  const clock = getInstitutionClock(timezone);
  if (!shift.operating_days.includes(clock.day)) {
    return { label: "Not operating today", detail: "This section does not operate today.", tone: "neutral" as const, canCheckIn: false };
  }
  const open = start - earlyMinutes;
  const onTimeEnd = start + shift.on_time_grace_minutes;
  const lateEnd = end + shift.late_window_minutes;
  if (clock.minute < open) {
    return { label: "Not open yet", detail: `Check-in opens at ${formatMinute(open)} (${timezone}).`, tone: "info" as const, canCheckIn: false };
  }
  if (clock.minute <= onTimeEnd) {
    return { label: "On-time check-in open", detail: `On-time check-in closes at ${formatMinute(onTimeEnd)}. Late check-in closes at ${formatMinute(lateEnd)}.`, tone: "success" as const, canCheckIn: true };
  }
  if (clock.minute < lateEnd) {
    return { label: "Late check-in open", detail: `On-time check-in ended at ${formatMinute(onTimeEnd)}. Late check-in remains open until ${formatMinute(lateEnd)}, 30 minutes after section closing.`, tone: "warning" as const, canCheckIn: true };
  }
  return { label: "Check-in closed", detail: `Today's check-in window closed at ${formatMinute(lateEnd)}.`, tone: "neutral" as const, canCheckIn: false };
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
  if (/not assigned to this shift|not assigned to this section/i.test(message)) return "You are not currently assigned to this section. Contact the institution administrator.";
  if (/active, approved student account/i.test(message)) return "Your student account is not yet active and approved for attendance.";
  if (/does not operate today/i.test(message)) return "This section is not scheduled to operate today.";
  if (/not open yet/i.test(message)) return message;
  if (/window.*closed/i.test(message)) return "The check-in window for this section has closed for today.";
  if (/not been fully configured/i.test(message)) return "This section's attendance rules have not been configured yet. Please contact the institution administrator.";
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
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [earlyMinutes, setEarlyMinutes] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setSuccess("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Please sign in with your approved student account before checking in.");

      const { data: profile, error: profileError } = await supabase.from("profiles").select("organisation_id").eq("id", auth.user.id).single();
      if (profileError) throw profileError;
      if (!profile?.organisation_id) throw new Error("Your account is not linked to an institution.");
      const { data: org, error: orgError } = await supabase.from("organisations")
        .select("slug,timezone,qr_checkin_early_minutes").eq("id", profile.organisation_id).single();
      if (orgError) throw orgError;
      const slug = institutionSlug?.trim() || org.slug;
      if (slug !== org.slug) throw new Error("This QR code does not match your institution.");
      setResolvedSlug(slug);
      setTimezone(org.timezone || "Africa/Lagos");
      setEarlyMinutes(org.qr_checkin_early_minutes ?? 0);

      const { data: assignments, error: assignmentError } = await supabase
        .from("student_shift_assignments").select("shift_id")
        .eq("student_profile_id", auth.user.id).is("ended_at", null);
      if (assignmentError) throw assignmentError;
      const ids = [...new Set((assignments ?? []).map(row => row.shift_id))];
      if (!ids.length) {
        setShifts([]); setSelectedShiftId(""); return;
      }

      const { data: shiftRows, error: shiftsError } = await supabase
        .from("training_shifts")
        .select("id,name,sort_order,suggested_start_time,suggested_end_time,operating_days,on_time_grace_minutes,late_window_minutes")
        .in("id", ids).eq("is_active", true).order("sort_order");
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
  useEffect(() => {
    const timer = window.setInterval(() => setClockTick(value => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedShift = useMemo(() => shifts.find(item => item.id === selectedShiftId) ?? null, [shifts, selectedShiftId]);
  const schedule = useMemo(() => selectedShift ? getScheduleState(selectedShift, timezone, earlyMinutes) : null, [selectedShift, timezone, earlyMinutes, clockTick]);

  const checkIn = async () => {
    if (!selectedShiftId || busy || !schedule?.canCheckIn) return;
    setBusy(true); setError(""); setSuccess("");
    try {
      const [installationIdHash, position] = await Promise.all([getCurrentDeviceInstallationHash(), getBrowserLocation()]);
      const { data: recordId, error: checkInError } = await getSupabaseClient().rpc("student_check_in_with_institution_qr", {
        p_organisation_slug: resolvedSlug,
        p_shift_id: selectedShiftId,
        p_installation_id_hash: installationIdHash,
        p_latitude: position.coords.latitude,
        p_longitude: position.coords.longitude,
        p_location_accuracy_meters: position.coords.accuracy,
      });
      if (checkInError) throw checkInError;
      const { data: attendance, error: attendanceError } = await getSupabaseClient()
        .from("shift_attendance_records").select("attendance_status,check_in_at").eq("id", recordId).single();
      if (attendanceError) throw attendanceError;
      const result = attendance.attendance_status === "late" ? "Late" : "Present";
      setSuccess(`Attendance recorded: ${result}. Your ${selectedShift?.name ?? "section"} check-in was saved successfully.`);
    } catch (cause) {
      setError(friendlyCheckInError(cause));
    } finally {
      setBusy(false);
    }
  };

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">Student Check In</span><span className="page-subtitle">Confirm your attendance for your assigned section.</span></div>
      <Badge tone={success ? "success" : "info"}>{success ? "Recorded" : "Student attendance"}</Badge>
    </div>

    <div className="card directory-card" style={{ maxWidth: 760, margin: "20px auto", padding: 24 }}>
      {loading ? <StateBlock icon="clock" title="Loading your assigned sections" detail="NTrack is checking the active sections linked to your student account." /> :
        error && shifts.length === 0 ? <StateBlock icon="alert" title="Unable to load check-in" detail={error} /> :
        shifts.length === 0 ? <StateBlock icon="calendar" title="No active section assigned" detail="Your account does not currently have an active section assignment. Please contact the institution administrator." /> :
        <>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div><span className="page-subtitle" style={{ display: "block", marginBottom: 5 }}>YOUR ASSIGNED SECTION{shifts.length > 1 ? "S" : ""}</span><strong style={{ fontSize: 20 }}>{selectedShift?.name ?? "Select your section"}</strong></div>
            <Badge tone="success">{shifts.length === 1 ? "Automatically selected" : `${shifts.length} active assignments`}</Badge>
          </div>

          {shifts.length > 1 && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginTop: 18 }}>
            {shifts.map(shift => <button type="button" key={shift.id} onClick={() => { setSelectedShiftId(shift.id); setSuccess(""); setError(""); }}
              aria-pressed={selectedShiftId === shift.id}
              style={{ textAlign: "left", padding: 15, borderRadius: 12, border: selectedShiftId === shift.id ? "2px solid var(--color-primary, #2563eb)" : "1px solid var(--border, #e5e7eb)", background: "var(--surface, #fff)", cursor: "pointer" }}>
              <strong>{shift.name}</strong>{selectedShiftId === shift.id && <span style={{ display: "block", marginTop: 5 }}><Badge tone="info">Selected</Badge></span>}
            </button>)}
          </div>}

          {selectedShift && <>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginTop: 20 }}>
              <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}><span className="page-subtitle" style={{ display: "block" }}>Section hours</span><strong>{displayTime(selectedShift.suggested_start_time)} – {displayTime(selectedShift.suggested_end_time)}</strong></div>
              <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}><span className="page-subtitle" style={{ display: "block" }}>Operating days</span><strong>{selectedShift.operating_days?.length ? WEEKDAYS.filter((_, index) => selectedShift.operating_days?.includes(index + 1)).map(day => day.slice(0, 3)).join(", ") : "Not configured"}</strong></div>
              <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}><span className="page-subtitle" style={{ display: "block" }}>On-time grace</span><strong>{selectedShift.on_time_grace_minutes == null ? "Not set" : `${selectedShift.on_time_grace_minutes} minutes`}</strong></div>
              <div style={{ padding: 14, border: "1px solid var(--border, #e5e7eb)", borderRadius: 12 }}><span className="page-subtitle" style={{ display: "block" }}>Late window after closing</span><strong>{selectedShift.late_window_minutes == null ? "Not set" : `${selectedShift.late_window_minutes} minutes`}</strong></div>
            </div>
            {schedule && <div className="security-note" style={{ marginTop: 18 }}>
              <span><strong>{schedule.label}</strong><span>{schedule.detail} Times shown in institution timezone: {timezone}.</span></span>
            </div>}
          </>}

          <div className="security-note" style={{ marginTop: 18 }}>
            <span><strong>Before marking attendance</strong><span>Use your approved registered device, turn on precise location and make sure you have an internet connection. Your phone camera is only needed to scan the institution QR code; NTrack does not need camera access for this check-in.</span></span>
          </div>

          {success && <div className="form-message success" role="status" style={{ marginTop: 18 }}>{success}</div>}
          {error && <div className="form-message error" role="alert" style={{ marginTop: 18 }}>{error}</div>}
          {!success && <div style={{ marginTop: 20 }}><Action disabled={!selectedShiftId || busy || !schedule?.canCheckIn} onClick={() => void checkIn()}>{busy ? "Checking your device and location…" : "Mark My Attendance"}</Action></div>}
        </>
      }
      <div style={{ marginTop: 18, display: "flex", gap: 10, flexWrap: "wrap" }}><Action variant="secondary" disabled={loading || busy} onClick={() => void load()}>Refresh sections</Action></div>
    </div>
    <div className="security-note"><span><strong>Secure attendance verification</strong><span>The database rechecks your approved student account, operating day, attendance window, active section assignment, registered device and GPS distance from an approved institution location before saving Present or Late.</span></span></div>
  </div>;
}
