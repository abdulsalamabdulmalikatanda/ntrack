import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { listMyTimetable, type MyTimetableEntry, type MyTimetableSession } from "../src/services/myTimetableService";
import { listMyAttendanceHistory, type MyAttendanceHistoryRow } from "../src/services/myAttendanceHistoryService";

const dateInZone = (date: Date, timezone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  return parts.find(part => part.type === "year")!.value + "-" + parts.find(part => part.type === "month")!.value + "-" + parts.find(part => part.type === "day")!.value;
};
const timeLabel = (value: string, timezone: string) => new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: timezone }).format(new Date(value));
const statusTone = (status: string) => status === "present" ? "success" : status === "late" ? "warning" : status === "absent" ? "danger" : status === "excused" ? "neutral" : "info";
type DailySession = { entry: MyTimetableEntry; session: MyTimetableSession; record?: MyAttendanceHistoryRow };

export default function StudentDailyAttendancePage() {
  const [entries, setEntries] = useState<MyTimetableEntry[]>([]);
  const [records, setRecords] = useState<MyAttendanceHistoryRow[]>([]);
  const [today, setToday] = useState("");
  const [timezone, setTimezone] = useState("Africa/Lagos");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const timetable = await listMyTimetable();
      const zone = timetable[0]?.timezone || "Africa/Lagos";
      const day = dateInZone(new Date(), zone);
      const history = await listMyAttendanceHistory({ fromDate: day, throughDate: day });
      setEntries(timetable);
      setRecords(history);
      setTimezone(zone);
      setToday(day);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load today's attendance.");
      setEntries([]);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [refreshKey]);

  useEffect(() => { void load(); }, [load]);

  const sessions = useMemo<DailySession[]>(() => {
    const recordBySession = new Map(records.map(record => [record.session_id, record]));
    return entries.flatMap(entry => entry.sessions
      .filter(session => session.session_date === today && session.status !== "cancelled")
      .map(session => ({ entry, session, record: recordBySession.get(session.id) })))
      .sort((a, b) => a.session.starts_at.localeCompare(b.session.starts_at));
  }, [entries, records, today]);

  const totals = useMemo(() => ({
    scheduled: sessions.length,
    recorded: sessions.filter(item => !!item.record).length,
    present: sessions.filter(item => item.record?.attendance_status === "present").length,
    late: sessions.filter(item => item.record?.attendance_status === "late").length,
    other: sessions.filter(item => item.record && ["absent", "excused"].includes(item.record.attendance_status)).length,
  }), [sessions]);

  const dateTitle = today ? new Intl.DateTimeFormat("en-NG", { dateStyle: "full", timeZone: timezone }).format(new Date(today + "T12:00:00")) : "Today's overview";

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">Daily Attendance</span><span className="page-subtitle">{dateTitle} · Your scheduled classes and recorded attendance.</span></div>
      <div className="hero-actions"><Badge tone="success">Student view</Badge><Action variant="secondary" icon="arrow" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>Refresh</Action></div>
    </div>
    {error && <StateBlock icon="alert" title="Daily attendance could not be loaded" detail={error} />}
    <div className="kpi-grid">
      <Kpi label="Today's classes" value={String(totals.scheduled)} change="Sessions on your published timetable" icon="calendar" tone="blue" />
      <Kpi label="Attendance recorded" value={String(totals.recorded)} change="Sessions with a saved attendance record" icon="check" tone="green" />
      <Kpi label="Present" value={String(totals.present)} change="Recorded as present" icon="check" tone="green" />
      <Kpi label="Late / Other" value={totals.late + " / " + totals.other} change="Late, absent or excused records" icon="clock" tone="amber" />
    </div>
    <section className="card">
      <div className="section-heading"><div><h3>Today's class schedule</h3><p>Only sessions on your published timetable and active enrolments are shown.</p></div><Badge tone={loading ? "neutral" : "success"}>{loading ? "Loading" : "Live records"}</Badge></div>
      {loading ? <StateBlock icon="clock" title="Loading today's classes" detail="Checking your timetable and saved attendance records." /> :
        sessions.length === 0 ? <StateBlock icon="calendar" title="No classes scheduled today" detail="There are no generated class sessions on your published timetable for today. Check My Timetable for upcoming classes." /> :
        <div className="directory-list">
          {sessions.map(({ entry, session, record }) => {
            const now = Date.now();
            const starts = new Date(session.starts_at).getTime();
            const ends = new Date(session.ends_at).getTime();
            const scheduleLabel = record
              ? record.attendance_status.charAt(0).toUpperCase() + record.attendance_status.slice(1)
              : now < starts ? "Upcoming"
              : now < ends ? "In progress · no record yet"
              : "No attendance record";
            const tone = record ? statusTone(record.attendance_status) : now < starts ? "info" : "warning";
            return <article className="directory-row" key={session.id}>
              <div className="directory-row__main">
                <strong>{entry.course_code} · {entry.course_title}</strong>
                <span>{entry.section_name}</span>
                <small>{timeLabel(session.starts_at, entry.timezone)} – {timeLabel(session.ends_at, entry.timezone)} · {entry.delivery_mode === "online" ? "Online" : entry.delivery_mode === "hybrid" ? "Hybrid" : "In person"}</small>
                {record && <small>Checked in: {record.check_in_at ? timeLabel(record.check_in_at, record.timezone) : "Time not recorded"} · {record.check_in_method?.replaceAll("_", " ") || "Recorded attendance"}</small>}
              </div>
              <Badge tone={tone}>{scheduleLabel}</Badge>
            </article>;
          })}
        </div>}
    </section>
    <p className="page-subtitle">A missing attendance record is not automatically treated as an absence. Absence is shown only when an authorised absence record exists in the attendance system.</p>
  </div>;
}
