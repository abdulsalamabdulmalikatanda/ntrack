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
  isAssigned: boolean;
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
function getInstitutionDate(timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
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
  // Supabase/PostgREST errors are plain objects, not always native Error instances.
  const message = cause instanceof Error
    ? cause.message
    : cause && typeof cause === "object" && "message" in cause && typeof (cause as { message?: unknown }).message === "string"
      ? (cause as { message: string }).message
      : "";
  if (/outside the approved institution attendance area/i.test(message)) return "You are outside the approved attendance location. Move to the correct branch and try again.";
  if (/device is not registered|not registered.*device/i.test(message)) return "This device has not been registered. Open My Devices and complete device registration before checking in.";
  if (/device.*not active|pending reactivation|not approved|approved device/i.test(message)) return "This device is not approved for attendance. Open My Devices or contact the institution administrator.";
  if (/already been recorded/i.test(message)) return "Your attendance for this section has already been recorded today.";
  if (/permission.*denied|location permission/i.test(message)) return "Location permission is turned off. Allow location access for NTrack in your phone settings, then try again.";
  if (/does not support location/i.test(message)) return "This browser does not support location services. Try a supported browser or device.";
  if (/timed out/i.test(message)) return "Your phone took too long to provide its location. Move to an open area, check that Location is turned on, and try again.";
  if (/GPS signal is too weak|GPS accuracy is not sufficient|precise location/i.test(message)) return "Your GPS reading is not accurate enough yet. Turn on Precise Location, move to an open area and try again.";
  if (/current GPS location could not be found|location.*unavailable|position unavailable/i.test(message)) return "We couldn't determine your current location. Turn on your phone's Location setting and try again.";
  if (/turn on location permission/i.test(message)) return "Location permission is required for physical attendance. Allow location access and try again.";
  if (/not assigned to this shift|not assigned to this section/i.test(message)) return "You are not assigned to this section. Contact the institution administrator if this is unexpected.";
  if (/active, approved student account/i.test(message)) return "Your student account is not active and approved for attendance yet. Contact the institution administrator.";
  if (/student profile is not active/i.test(message)) return "Your student profile is inactive. Contact the institution administrator.";
  if (/does not operate today/i.test(message)) return "This section is not scheduled to operate today.";
  if (/not open yet/i.test(message)) return "Check-in is not open yet. Please return when the scheduled check-in window begins.";
  if (/window.*closed/i.test(message)) return "The check-in window for this section has closed for today.";
  if (/not been fully configured|no active student attendance location is configured/i.test(message)) return "Attendance location settings are incomplete for this institution. Please contact the administrator.";
  if (/institution QR is invalid|QR code does not match your institution/i.test(message)) return "This check-in link does not match your institution. Open Student Check In from your NTrack account.";
  if (/selected shift is not available/i.test(message)) return "This section is currently unavailable for check-in. Refresh your sections or contact the administrator.";
  if (/not linked to an institution/i.test(message)) return "Your student account is not linked to an institution. Contact the administrator.";
  if (/sign in|session.*expired/i.test(message)) return "Your sign-in session has expired. Sign in again and retry your check-in.";
  if (/network|fetch failed|failed to fetch|timeout/i.test(message)) return "We couldn't reach the attendance service. Check your internet connection and try again.";
  return "We couldn't record your attendance because of an unexpected verification issue. Please try again. If it continues, contact your instructor or institution administrator.";
}

export default function StudentInstitutionCheckInPage({ institutionSlug }: Props) {
  const [shifts, setShifts] = useState<AssignedShift[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyShiftId, setBusyShiftId] = useState("");
  const [error, setError] = useState("");
  const [attendanceByShift, setAttendanceByShift] = useState<Record<string, { status: string; message: string }>>({});
  const [resolvedSlug, setResolvedSlug] = useState(institutionSlug?.trim() ?? "");
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [earlyMinutes, setEarlyMinutes] = useState(0);
  const [clockTick, setClockTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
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
      const assignedIds = new Set((assignments ?? []).map(row => row.shift_id));
      const { data: shiftRows, error: shiftsError } = await supabase
        .from("training_shifts")
        .select("id,name,sort_order,suggested_start_time,suggested_end_time,operating_days,on_time_grace_minutes,late_window_minutes")
        .eq("organisation_id", profile.organisation_id).eq("is_active", true).order("sort_order");
      if (shiftsError) throw shiftsError;

      // Only render sections the student is actively assigned to.
      // Also load today's saved attendance so refreshing cannot re-enable a completed check-in.
      const assignedShifts = (shiftRows ?? []).filter(row => assignedIds.has(row.id));
      const attendanceDate = getInstitutionDate(org.timezone || "Africa/Lagos");
      const { data: todayRecords, error: attendanceError } = assignedShifts.length
        ? await supabase.from("shift_attendance_records")
            .select("shift_id,attendance_status")
            .eq("student_profile_id", auth.user.id)
            .eq("attendance_date", attendanceDate)
            .in("shift_id", assignedShifts.map(row => row.id))
        : { data: [], error: null };
      if (attendanceError) throw attendanceError;
      const attendanceState: Record<string, { status: string; message: string }> = {};
      for (const record of todayRecords ?? []) {
        const status = String(record.attendance_status || "").toLowerCase();
        const label = status === "late" ? "Late" : status === "present" ? "Present" : status === "absent" ? "Absent" : status === "excused" ? "Excused" : status;
        attendanceState[record.shift_id] = {
          status,
          message: status === "absent"
            ? "Your attendance has been finalised as absent for this section today."
            : status === "excused"
              ? "This section has been marked as excused for you today."
              : `Attendance recorded: ${label}. Your ${assignedShifts.find(row => row.id === record.shift_id)?.name || "section"} check-in is saved.`,
        };
      }
      setAttendanceByShift(attendanceState);
      setShifts(assignedShifts.map(row => ({ ...row, isAssigned: true })) as AssignedShift[]);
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

  const orderedShifts = useMemo(() => [...shifts].sort((a, b) => a.sort_order - b.sort_order), [shifts]);

  const checkIn = async (shift: AssignedShift) => {
    const schedule = getScheduleState(shift, timezone, earlyMinutes);
    if (!shift.isAssigned || busyShiftId || !schedule.canCheckIn || attendanceByShift[shift.id]) return;
    setBusyShiftId(shift.id);
    setError("");
    try {
      const [installationIdHash, position] = await Promise.all([getCurrentDeviceInstallationHash(), getBrowserLocation()]);
      const { data: recordId, error: checkInError } = await getSupabaseClient().rpc("student_check_in_with_institution_qr", {
        p_organisation_slug: resolvedSlug,
        p_shift_id: shift.id,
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
      setAttendanceByShift(current => ({ ...current, [shift.id]: { status: attendance.attendance_status, message: `Attendance recorded: ${result}. Your ${shift.name} check-in was saved successfully.` } }));
    } catch (cause) {
      setError(`${shift.name}: ${friendlyCheckInError(cause)}`);
    } finally {
      setBusyShiftId("");
    }
  };

  return <div className="live-workspace student-checkin-page">
    <div className="hero-row">
      <div><span className="page-title">Student Check In</span><span className="page-subtitle">View your registered sections and mark your attendance.</span></div>
      <Badge tone="info">Student attendance</Badge>
    </div>

    {loading ? <div className="card student-checkin-loading"><StateBlock icon="clock" title="Loading your assigned sections" detail="NTrack is checking the active sections linked to your student account." /></div> :
      error && shifts.length === 0 ? <div className="card student-checkin-loading"><StateBlock icon="alert" title="Unable to load check-in" detail={error} /></div> :
      shifts.length === 0 ? <div className="card student-checkin-loading"><StateBlock icon="calendar" title="No active section assigned" detail="Your account does not currently have an active section assignment. Please contact the institution administrator." /></div> :
      <div className="student-checkin-sections">
        {orderedShifts.map(shift => {
          const schedule = getScheduleState(shift, timezone, earlyMinutes);
          const recorded = attendanceByShift[shift.id];
          const isAbsent = recorded?.status === "absent";
          const isExcused = recorded?.status === "excused";
          const isBusy = busyShiftId === shift.id;
          return <section className="card student-checkin-section-card" key={shift.id}>
            <div className="student-checkin-section-top">
              <div>
                <span className="student-checkin-eyebrow">YOUR ASSIGNED SECTION</span>
                <h2>{shift.name}</h2>
              </div>
              <Badge tone={recorded ? (isAbsent ? "danger" : isExcused ? "neutral" : "success") : !shift.isAssigned ? "neutral" : schedule.tone}>{recorded ? (isAbsent ? "Absent" : isExcused ? "Excused" : recorded.status === "late" ? "Late attendance recorded" : "Attendance recorded") : !shift.isAssigned ? "Not assigned" : schedule.label}</Badge>
            </div>
            <div className="student-checkin-section-facts">
              <div><span>Section hours</span><strong>{displayTime(shift.suggested_start_time)} – {displayTime(shift.suggested_end_time)}</strong></div>
              <div><span>Operating days</span><strong>{shift.operating_days?.length ? WEEKDAYS.filter((_, index) => shift.operating_days?.includes(index + 1)).map(day => day.slice(0, 3)).join(", ") : "Not configured"}</strong></div>
              <div><span>On-time grace</span><strong>{shift.on_time_grace_minutes == null ? "Not set" : `${shift.on_time_grace_minutes} minutes`}</strong></div>
              <div><span>Late window after closing</span><strong>{shift.late_window_minutes == null ? "Not set" : `${shift.late_window_minutes} minutes`}</strong></div>
            </div>
            <div className={`student-checkin-schedule student-checkin-schedule--${schedule.tone}`}>
              <strong>{recorded ? (isAbsent ? "Attendance finalised as absent" : isExcused ? "Attendance excused" : "Successfully recorded") : !shift.isAssigned ? "This section is not assigned to your account" : schedule.label}</strong>
              <span>{recorded?.message || (!shift.isAssigned ? "You can view this section, but only students assigned to it can mark attendance." : schedule.detail)} {!recorded && `Times shown in institution timezone: ${timezone}.`}</span>
            </div>
            {recorded && <div className={`form-message ${isAbsent ? "error" : "success"}`} role="status">{recorded.message}</div>}
            <Action disabled={!shift.isAssigned || !schedule.canCheckIn || Boolean(busyShiftId) || Boolean(recorded)} onClick={() => void checkIn(shift)}>
              {isBusy ? "Checking your device and location…" : recorded ? (isAbsent ? "Attendance Finalised" : isExcused ? "Excused" : "Attendance Recorded") : !shift.isAssigned ? "Not Assigned" : `Mark ${shift.name} Attendance`}
            </Action>
          </section>;
        })}
      </div>
    }

    {error && <div className="student-checkin-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setError("");
    }}>
      <section className="student-checkin-error-modal" role="alertdialog" aria-modal="true" aria-labelledby="student-checkin-error-title" aria-describedby="student-checkin-error-description">
        <div className="student-checkin-error-icon" aria-hidden="true">!</div>
        <h2 id="student-checkin-error-title">Check-in unsuccessful</h2>
        <p id="student-checkin-error-description">{error}</p>
        <div className="student-checkin-error-actions">
          <button type="button" className="student-checkin-error-secondary" onClick={() => { setError(""); void load(); }}>Refresh sections</button>
          <button type="button" className="student-checkin-error-primary" autoFocus onClick={() => setError("")}>Got it</button>
        </div>
      </section>
    </div>}
    <div className="student-checkin-footer-actions">
      <Action variant="secondary" disabled={loading || Boolean(busyShiftId)} onClick={() => void load()}>Refresh sections</Action>
    </div>
    <div className="security-note student-checkin-security-note"><span><strong>Secure attendance verification</strong><span>The database rechecks your approved student account, operating day, attendance window, active section assignment, registered device and GPS distance from an approved institution location before saving Present or Late.</span></span></div>
  </div>;
}
