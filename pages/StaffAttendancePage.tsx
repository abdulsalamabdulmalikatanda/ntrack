import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyTimetable, type MyTimetableEntry } from "../src/services/myTimetableService";
import {
  getMyStaffAttendanceStatus,
  listMyStaffSessionAttendance,
  staffSessionCheckIn,
  type StaffAttendanceStatus,
  type StaffSessionAttendanceRecord,
} from "../src/services/staffAttendanceService";

function formatTime(value: string | null, timezone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(value));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
}

function modeLabel(mode: string) {
  if (mode === "online") return "Online class";
  if (mode === "hybrid") return "Hybrid class";
  return "Physical class";
}

export default function StaffAttendancePage() {
  const [status, setStatus] = useState<StaffAttendanceStatus | null>(null);
  const [records, setRecords] = useState<StaffSessionAttendanceRecord[]>([]);
  const [timetables, setTimetables] = useState<MyTimetableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [checkingSessionId, setCheckingSessionId] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [current, attendance, schedules] = await Promise.all([
        getMyStaffAttendanceStatus(),
        listMyStaffSessionAttendance(),
        listMyTimetable(),
      ]);
      setStatus(current);
      setRecords(attendance);
      setTimetables(schedules);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your staff attendance.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const interval = window.setInterval(() => setClockNow(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  const handleCheckIn = async (sessionId: string, deliveryMode: "in_person" | "online") => {
    setCheckingSessionId(sessionId + ":" + deliveryMode);
    setError("");
    setMessage("");
    try {
      let location: { latitude: number; longitude: number; accuracyMeters: number } | undefined;
      if (deliveryMode === "in_person") {
        if (!navigator.geolocation) {
          throw new Error("Location services are not available on this device. Use a supported browser or device.");
        }
        const position = await new Promise<GeolocationPosition>((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0,
          });
        }).catch((cause: GeolocationPositionError) => {
          if (cause.code === 1) throw new Error("Location permission is required for physical class attendance.");
          if (cause.code === 2) throw new Error("Your current location could not be determined. Check your location settings and try again.");
          if (cause.code === 3) throw new Error("Location request timed out. Please try again.");
          throw cause;
        });
        location = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        };
      }

      const record = await staffSessionCheckIn({
        sessionId,
        deliveryMode,
        ...(location ?? {}),
      });
      setRecords(current => [record, ...current.filter(item => item.session_id !== record.session_id)]);
      setMessage(deliveryMode === "in_person"
        ? "Physical class attendance has been recorded successfully."
        : "Online class attendance has been recorded successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to record attendance for this class.");
    } finally {
      setCheckingSessionId(null);
    }
  };

  const scheduledSessions = useMemo(() => {
    if (!status) return [];
    return timetables.flatMap(entry => entry.sessions
      .filter(session => session.session_date >= status.attendance_date && session.status !== "cancelled")
      .map(session => ({
        id: session.id,
        session_date: session.session_date,
        title: entry.title,
        course: entry.course_title,
        section: entry.section_name,
        starts_at: session.starts_at,
        ends_at: session.ends_at,
        closeout_due_at: session.closeout_due_at,
        status: session.status,
        delivery_mode: entry.delivery_mode,
        meeting_url: entry.meeting_url,
        room: entry.room,
      })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }, [status, timetables]);

  const scheduledSessionsCount = scheduledSessions.filter(session => session.session_date === status?.attendance_date).length;

  const recordBySession = useMemo(
    () => new Map(records.map(record => [record.session_id, record])),
    [records],
  );

  const presentCount = records.filter(record => record.attendance_status === "present").length;
  const lateCount = records.filter(record => record.attendance_status === "late").length;



  return <div className="live-workspace staff-attendance-page staff-attendance-redesign">
    <div className="my-attendance-hero">
      <div className="my-attendance-hero__copy">
        <span className="my-attendance-eyebrow">INSTRUCTOR PORTAL</span>
        <h1>My Attendance</h1>
        <p>Check in to your own scheduled teaching sessions and review your verified records.</p>
      </div>
      <div className="my-attendance-hero__status"><span className="my-attendance-status-dot"/><span>Timetable-linked check-in</span></div>
    </div>

    {error && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
    {message && <div className="form-message success" role="status"><Icon name="check" size={16}/>{message}</div>}

    {loading ? <div className="card"><StateBlock icon="clock" title="Loading your attendance" detail="Checking your timetable and saved session attendance."/></div> : <>
      <div className="my-attendance-summary">
        <div className="my-attendance-stat"><span className="my-attendance-stat__icon"><Icon name="calendar" size={18}/></span><div><strong>{scheduledSessionsCount}</strong><span>Classes today</span></div></div>
        <div className="my-attendance-stat"><span className="my-attendance-stat__icon my-attendance-stat__icon--green"><Icon name="check" size={18}/></span><div><strong>{presentCount}</strong><span>Verified check-ins</span></div></div>
        <div className="my-attendance-stat"><span className="my-attendance-stat__icon my-attendance-stat__icon--amber"><Icon name="clock" size={18}/></span><div><strong>{lateCount}</strong><span>Late arrivals</span></div></div>
      </div>

      <section className="card my-attendance-panel">
        <div className="my-attendance-section-head">
          <div><span className="my-attendance-eyebrow">YOUR SCHEDULE</span><h2>Upcoming teaching sessions</h2><p>Choose the check-in method that matches how you are teaching this class.</p></div>
          <Action variant="secondary" icon="arrow" onClick={() => void load()} disabled={loading}>Refresh</Action>
        </div>
        {scheduledSessions.length === 0 ? <StateBlock icon="calendar" title="No upcoming classes" detail="Your next published class sessions will appear here when they are assigned to you."/> :
          <div className="staff-attendance-session-list">
            {scheduledSessions.map(session => {
              const record = recordBySession.get(session.id);
              const isPhysical = session.delivery_mode === "in_person";
              const isOnline = session.delivery_mode === "online";
              const checkInOpensAt = new Date(session.starts_at).getTime() - 15 * 60 * 1000;
              const checkInClosesAt = new Date(session.closeout_due_at).getTime();
              const checkInNotOpen = clockNow < checkInOpensAt;
              const checkInClosed = clockNow > checkInClosesAt;
              return <div className="staff-attendance-session my-attendance-session" key={session.id}>
                <div className="staff-attendance-session__time my-attendance-session__date">
                  <strong>{session.session_date === status?.attendance_date ? "Today" : formatDate(session.session_date)}</strong>
                  <span>{formatTime(session.starts_at, status?.timezone ?? "Africa/Lagos")} – {formatTime(session.ends_at, status?.timezone ?? "Africa/Lagos")}</span>
                </div>
                <div className="staff-attendance-session__main">
                  <strong>{session.course}</strong>
                  <span>{session.section} · {session.title}</span>
                  {session.room && (isPhysical || session.delivery_mode === "hybrid") && <small>{session.room}</small>}
                  {(isOnline || session.delivery_mode === "hybrid") && session.meeting_url && <a href={session.meeting_url} target="_blank" rel="noopener noreferrer">Open online class</a>}
                </div>
                <div className="staff-attendance-session__action">
                  <Badge tone={record?.attendance_status === "present" ? "success" : record?.attendance_status === "late" ? "warning" : isOnline ? "info" : session.delivery_mode === "hybrid" ? "warning" : "secondary"}>
                    {record ? (record.attendance_status === "late" ? "Present · Late" : "Present") : modeLabel(session.delivery_mode)}
                  </Badge>
                  {record ? <span className="settings-help">Verified at {formatTime(record.checked_in_at, status?.timezone ?? "Africa/Lagos")}</span> : <div className="staff-attendance-checkin-actions">
                    {(isPhysical || session.delivery_mode === "hybrid") && <Action
                      variant="primary"
                      icon="check"
                      disabled={checkingSessionId !== null || checkInNotOpen || checkInClosed}
                      onClick={() => void handleCheckIn(session.id, "in_person")}
                    >{checkingSessionId === session.id + ":in_person" ? "Checking location..." : "Check in physically"}</Action>}
                    {(isOnline || session.delivery_mode === "hybrid") && <Action
                      variant="secondary"
                      icon="wifi"
                      disabled={checkingSessionId !== null || checkInNotOpen || checkInClosed}
                      onClick={() => void handleCheckIn(session.id, "online")}
                    >{checkingSessionId === session.id + ":online" ? "Checking in..." : "Check in online"}</Action>}
                    <span className="settings-help">{checkInClosed
                      ? "The attendance window for this class has closed. Check-in is no longer available."
                      : checkInNotOpen
                      ? "Check-in opens 15 minutes before this class starts."
                      : session.delivery_mode === "hybrid"
                        ? "Choose the mode you are actually teaching in. Physical mode requires institution GPS; online mode does not."
                        : isPhysical
                          ? "Check in only when you are at the institution. Your registered device and GPS location will be checked."
                          : "GPS is not required. Your signed-in instructor account, approved device and published timetable will be checked."}</span>
                  </div>}
                </div>
              </div>;
            })}
          </div>
        }
        {!status?.location_configured && scheduledSessions.some(session => session.delivery_mode === "in_person" || session.delivery_mode === "hybrid") &&
          <p className="settings-help">The institution's GPS attendance location has not been configured yet. Ask the Super Admin to set it up.</p>}
      </section>

      <section className="card my-attendance-panel my-attendance-history-panel">
        <div className="my-attendance-section-head">
          <div><span className="my-attendance-eyebrow">YOUR RECORDS</span><h2>Check-in history</h2><p>Your saved attendance for completed teaching sessions.</p></div>
          <Badge tone="secondary">{records.length} records</Badge>
        </div>
        {records.length === 0 ? <StateBlock icon="calendar" title="No session attendance yet" detail="Your verified physical and online class attendance will appear here."/> :
          <div className="staff-attendance-history my-attendance-history">
            {records.slice(0, 30).map(record => <div className="staff-attendance-history__row" key={record.session_id}>
              <div>
                <strong>{formatDate(record.checked_in_at.slice(0, 10))}</strong>
                <span>{formatTime(record.checked_in_at, status?.timezone ?? "Africa/Lagos")}</span>
              </div>
              <Badge tone={record.attendance_status === "late" ? "warning" : "success"}>{record.attendance_status === "late" ? "Present · Late" : "Present"}</Badge>
              <small>{record.verification_method === "gps"
                ? `Legacy GPS-only record · ${record.distance_from_institution_meters == null ? "distance unavailable" : Math.round(record.distance_from_institution_meters) + " m from institution"}`
                : record.verification_method === "gps_device"
                  ? `Physical · registered device + GPS · ${record.distance_from_institution_meters == null ? "distance unavailable" : Math.round(record.distance_from_institution_meters) + " m from institution"}`
                  : "Online · registered device · no GPS required"}</small>
            </div>)}
          </div>
        }
      </section>
    </>}
  </div>;
}
