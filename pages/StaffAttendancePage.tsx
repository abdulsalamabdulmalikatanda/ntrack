import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, Kpi, StateBlock } from "../components/ui";
import { listMyTimetable, type MyTimetableEntry } from "../src/services/myTimetableService";
import {
  getMyStaffAttendanceStatus,
  listMyStaffSessionAttendance,
  staffSessionGpsCheckIn,
  type StaffAttendanceStatus,
  type StaffSessionAttendanceRecord,
} from "../src/services/staffAttendanceService";

function getDeviceLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location services. Try a supported browser."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0,
    });
  });
}

function locationError(cause: unknown): string {
  if (cause && typeof cause === "object" && "code" in cause) {
    const code = Number((cause as { code: number }).code);
    if (code === 1) return "Location permission was denied. Allow location access, then try again.";
    if (code === 2) return "Your device could not determine its location. Check that location services are turned on.";
    if (code === 3) return "Location verification timed out. Move to an area with a clearer GPS signal and try again.";
  }
  return cause instanceof Error ? cause.message : "Unable to verify your location.";
}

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
  const [checkingSession, setCheckingSession] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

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

  const todaysSessions = useMemo(() => {
    if (!status) return [];
    return timetables.flatMap(entry => entry.sessions
      .filter(session => session.session_date === status.attendance_date && session.status !== "cancelled")
      .map(session => ({
        id: session.id,
        title: entry.title,
        course: entry.course_title,
        section: entry.section_name,
        starts_at: session.starts_at,
        ends_at: session.ends_at,
        status: session.status,
        delivery_mode: entry.delivery_mode,
        meeting_url: entry.meeting_url,
        room: entry.room,
      })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }, [status, timetables]);

  const recordBySession = useMemo(
    () => new Map(records.map(record => [record.session_id, record])),
    [records],
  );

  const physicalRecords = records.filter(record => record.verification_method === "gps");
  const presentCount = physicalRecords.filter(record => record.attendance_status === "present").length;
  const lateCount = physicalRecords.filter(record => record.attendance_status === "late").length;

  const checkIn = async (sessionId: string) => {
    setCheckingSession(sessionId);
    setError("");
    setMessage("");
    try {
      const position = await getDeviceLocation();
      const record = await staffSessionGpsCheckIn({
        sessionId,
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      });
      setMessage(record.attendance_status === "late"
        ? "Your physical class attendance was recorded as late."
        : "Your physical class attendance was recorded successfully.");
      await load();
    } catch (cause) {
      setError(locationError(cause));
    } finally {
      setCheckingSession(null);
    }
  };

  return <div className="live-workspace staff-attendance-page">
    <div className="hero-row">
      <div>
        <span className="page-title">My Attendance</span>
        <span className="page-subtitle">Attendance is matched to each class on your assigned timetable.</span>
      </div>
      <Badge tone="success">Session-based attendance</Badge>
    </div>

    {error && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
    {message && <div className="form-message success" role="status"><Icon name="check" size={16}/>{message}</div>}

    {loading ? <div className="card"><StateBlock icon="clock" title="Loading your attendance" detail="Checking your timetable and saved session attendance."/></div> : <>
      <div className="kpi-grid">
        <Kpi label="Today's classes" value={String(todaysSessions.length)} change="From your published timetable" icon="calendar" tone="blue"/>
        <Kpi label="Present on time" value={String(presentCount)} change="Verified physical sessions" icon="check" tone="green"/>
        <Kpi label="Late arrivals" value={String(lateCount)} change="Verified physical sessions" icon="clock" tone="amber"/>
      </div>

      <section className="card">
        <div className="section-heading">
          <div><h3>Today's teaching timetable</h3><p>Each session uses the verification method set by its published delivery mode.</p></div>
          <Action variant="secondary" icon="arrow" onClick={() => void load()} disabled={loading}>Refresh</Action>
        </div>
        {todaysSessions.length === 0 ? <StateBlock icon="calendar" title="No classes scheduled today" detail="Your assigned class sessions will appear here when they are scheduled."/> :
          <div className="staff-attendance-session-list">
            {todaysSessions.map(session => {
              const record = recordBySession.get(session.id);
              const isPhysical = session.delivery_mode === "in_person";
              const isOnline = session.delivery_mode === "online";
              return <div className="staff-attendance-session" key={session.id}>
                <div className="staff-attendance-session__time">
                  {formatTime(session.starts_at, status?.timezone ?? "Africa/Lagos")} – {formatTime(session.ends_at, status?.timezone ?? "Africa/Lagos")}
                </div>
                <div className="staff-attendance-session__main">
                  <strong>{session.course}</strong>
                  <span>{session.section} · {session.title}</span>
                  {session.room && isPhysical && <small>{session.room}</small>}
                  {isOnline && session.meeting_url && <a href={session.meeting_url} target="_blank" rel="noopener noreferrer">Open online class</a>}
                </div>
                <div className="staff-attendance-session__action">
                  <Badge tone={record?.attendance_status === "present" ? "success" : record?.attendance_status === "late" ? "warning" : isOnline ? "info" : session.delivery_mode === "hybrid" ? "warning" : "secondary"}>
                    {record ? (record.attendance_status === "late" ? "Present · Late" : "Present") : modeLabel(session.delivery_mode)}
                  </Badge>
                  {record ? <span className="settings-help">Verified at {formatTime(record.checked_in_at, status?.timezone ?? "Africa/Lagos")}</span> :
                    isPhysical ? <Action icon="map-pin" disabled={checkingSession !== null || !status?.location_configured || session.status === "cancelled"} onClick={() => void checkIn(session.id)}>
                      {checkingSession === session.id ? "Verifying GPS…" : "Verify GPS & check in"}
                    </Action> :
                    isOnline ? <span className="settings-help">Face verification is required. Online verification is being connected before this session can be marked present.</span> :
                    <span className="settings-help">Hybrid attendance needs a specific physical or online session mode before verification can be enabled.</span>}
                </div>
              </div>;
            })}
          </div>
        }
        {!status?.location_configured && todaysSessions.some(session => session.delivery_mode === "in_person") &&
          <p className="settings-help">The institution's GPS attendance location has not been configured yet. Ask the Super Admin to set it up.</p>}
      </section>

      <section className="card">
        <div className="section-heading"><div><h3>Recent session attendance</h3><p>Saved attendance records for your own scheduled classes.</p></div></div>
        {records.length === 0 ? <StateBlock icon="calendar" title="No session attendance yet" detail="Your verified physical and online class attendance will appear here."/> :
          <div className="staff-attendance-history">
            {records.slice(0, 30).map(record => <div className="staff-attendance-history__row" key={record.session_id}>
              <div>
                <strong>{formatDate(record.checked_in_at.slice(0, 10))}</strong>
                <span>{formatTime(record.checked_in_at, status?.timezone ?? "Africa/Lagos")}</span>
              </div>
              <Badge tone={record.attendance_status === "late" ? "warning" : "success"}>{record.attendance_status === "late" ? "Present · Late" : "Present"}</Badge>
              <small>GPS verified · {Math.round(record.distance_from_institution_meters)} m from institution · accuracy ±{Math.round(record.location_accuracy_meters)} m</small>
            </div>)}
          </div>
        }
      </section>
    </>}
  </div>;
}
