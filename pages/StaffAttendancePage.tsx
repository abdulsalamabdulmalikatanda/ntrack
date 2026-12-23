import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, Kpi, StateBlock } from "../components/ui";
import { listMyTimetable, type MyTimetableEntry } from "../src/services/myTimetableService";
import {
  getMyStaffAttendanceStatus,
  listMyStaffAttendanceHistory,
  staffSelfCheckIn,
  type StaffAttendanceRecord,
  type StaffAttendanceStatus,
} from "../src/services/staffAttendanceService";

function getDeviceLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("This browser does not support location services. Try the NTrack app or a supported browser."));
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
  if (cause instanceof GeolocationPositionError) {
    if (cause.code === cause.PERMISSION_DENIED) return "Location permission was denied. Allow location access in your browser settings, then try again.";
    if (cause.code === cause.POSITION_UNAVAILABLE) return "Your device could not determine its location. Check that location services are turned on.";
    if (cause.code === cause.TIMEOUT) return "Location verification timed out. Move to an area with a clearer GPS signal and try again.";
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
  if (mode === "online") return "Online teaching";
  if (mode === "hybrid") return "Hybrid class";
  return "Physical class";
}

export default function StaffAttendancePage() {
  const [status, setStatus] = useState<StaffAttendanceStatus | null>(null);
  const [history, setHistory] = useState<StaffAttendanceRecord[]>([]);
  const [timetables, setTimetables] = useState<MyTimetableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [current, records, schedules] = await Promise.all([
        getMyStaffAttendanceStatus(),
        listMyStaffAttendanceHistory(),
        listMyTimetable(),
      ]);
      setStatus(current);
      setHistory(records);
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
        delivery_mode: entry.delivery_mode,
        meeting_url: entry.meeting_url,
        room: entry.room,
      })))
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  }, [status, timetables]);

  const checkIn = async () => {
    setCheckingIn(true);
    setError("");
    setMessage("");
    try {
      const position = await getDeviceLocation();
      const record = await staffSelfCheckIn({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyMeters: position.coords.accuracy,
      });
      setMessage("Your physical attendance was recorded successfully at " + formatTime(record.check_in_at, status?.timezone ?? "Africa/Lagos") + ".");
      await load();
    } catch (cause) {
      setError(locationError(cause));
    } finally {
      setCheckingIn(false);
    }
  };

  const checkedIn = Boolean(status?.check_in_at);

  return <div className="live-workspace staff-attendance-page">
    <div className="hero-row">
      <div>
        <span className="page-title">My Attendance</span>
        <span className="page-subtitle">Check in for your own physical attendance at the institution.</span>
      </div>
      <Badge tone="success">Personal attendance</Badge>
    </div>

    {error && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
    {message && <div className="form-message success" role="status"><Icon name="check" size={16}/>{message}</div>}

    {loading ? <div className="card"><StateBlock icon="clock" title="Loading your attendance" detail="Checking today's attendance status and your recent records."/></div> :
      <div className="card staff-attendance-checkin">
        <div className="staff-attendance-checkin__heading">
          <div>
            <span className="section-eyebrow">TODAY · {status ? formatDate(status.attendance_date) : ""}</span>
            <h2>{checkedIn ? "You're checked in" : "You haven't checked in yet"}</h2>
            <p>{checkedIn ? "Your physical attendance has been recorded for today." : "You must be physically within the institution's approved attendance radius to check in."}</p>
          </div>
          <Badge tone={checkedIn ? "success" : status?.location_configured ? "warning" : "danger"}>{checkedIn ? "Present" : status?.location_configured ? "Not checked in" : "Location not configured"}</Badge>
        </div>
        {checkedIn ? <div className="staff-attendance-checkin__result">
          <Icon name="check-circle" size={22}/>
          <div><strong>Check-in recorded</strong><span>{formatTime(status?.check_in_at ?? null, status?.timezone ?? "Africa/Lagos")} · Institution location verified</span></div>
        </div> : <>
          <div className="staff-attendance-location-note">
            <Icon name="map-pin" size={19}/>
            <div>
              <strong>{status?.location_configured ? "Location verification is required" : "Institution location has not been set up"}</strong>
              <span>{status?.location_configured ? "Turn on your device location and allow NTrack to access it when prompted. Your coordinates are checked against the institution's approved radius." : "The Super Admin must first register the institution location in Institution Settings."}</span>
            </div>
          </div>
          <Action icon="map-pin" disabled={checkingIn || !status?.location_configured} onClick={() => void checkIn()}>
            {checkingIn ? "Verifying location…" : "Verify location & mark attendance"}
          </Action>
          <p className="settings-help">You can only check in for yourself. The system records the time using the server clock and prevents a second check-in on the same institution day.</p>
        </>}
      </div>
    }

    <div className="kpi-grid">
      <Kpi label="Today's status" value={checkedIn ? "Present" : "Not checked in"} change="Physical institution attendance" icon="check" tone={checkedIn ? "green" : "amber"}/>
      <Kpi label="Recent check-ins" value={String(history.length)} change="Your saved attendance records" icon="clock" tone="blue"/>
      <Kpi label="Allowed radius" value={status?.radius_meters ? status.radius_meters + " m" : "Not set"} change="Institution geofence" icon="map-pin" tone="green"/>
    </div>

    <section className="card">
      <div className="section-heading">
        <div><h3>Today's teaching timetable</h3><p>Delivery mode comes from the published timetable.</p></div>
      </div>
      {todaysSessions.length === 0 ? <StateBlock icon="calendar" title="No classes scheduled today" detail="Your physical attendance check-in remains separate from class-session records."/> :
        <div className="staff-attendance-session-list">
          {todaysSessions.map(session => <div className="staff-attendance-session" key={session.id}>
            <div className="staff-attendance-session__time">{formatTime(session.starts_at, status?.timezone ?? "Africa/Lagos")} – {formatTime(session.ends_at, status?.timezone ?? "Africa/Lagos")}</div>
            <div className="staff-attendance-session__main"><strong>{session.course}</strong><span>{session.section} · {session.title}</span>{session.room && <small>{session.room}</small>}{session.delivery_mode !== "in_person" && session.meeting_url && <a href={session.meeting_url} target="_blank" rel="noopener noreferrer">Open online class</a>}</div>
            <Badge tone={session.delivery_mode === "online" ? "info" : session.delivery_mode === "hybrid" ? "warning" : "success"}>{modeLabel(session.delivery_mode)}</Badge>
          </div>)}
        </div>
      }
      <p className="settings-help">Online teaching sessions are shown separately and never bypass the physical location requirement for staff attendance.</p>
    </section>

    <section className="card">
      <div className="section-heading"><div><h3>My attendance history</h3><p>Your own physical check-ins only.</p></div><Action variant="secondary" icon="refresh-cw" onClick={() => void load()} disabled={loading}/></div>
      {loading ? <StateBlock icon="clock" title="Loading history" detail="Retrieving your recent attendance records."/> :
        history.length === 0 ? <StateBlock icon="calendar" title="No attendance history yet" detail="Your successful physical check-ins will appear here."/> :
          <div className="staff-attendance-history">
            {history.map(record => <div className="staff-attendance-history__row" key={record.attendance_record_id}>
              <div><strong>{formatDate(record.attendance_date)}</strong><span>{formatTime(record.check_in_at, status?.timezone ?? "Africa/Lagos")}</span></div>
              <Badge tone="success">Present</Badge>
              <small>{Math.round(record.distance_from_institution_meters)} m from institution · GPS accuracy ±{Math.round(record.location_accuracy_meters)} m</small>
            </div>)}
          </div>
      }
    </section>
  </div>;
}
