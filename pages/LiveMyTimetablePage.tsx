import { useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { listMyTimetable, type MyTimetableEntry, type MyTimetableSession } from "../src/services/myTimetableService";

type Props = { role: "Student" | "Instructor" };
const shortWeekdayNames = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const formatDate = (value: string) => new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
const formatTime = (value: string) => value?.slice(0, 5) ?? "—";
const formatSessionTime = (value: string, timezone: string) => new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(value));
const statusTone = (status: string) => status === "open" ? "success" : status === "cancelled" ? "danger" : status === "closed" ? "warning" : "neutral";

function weekDays(entry: MyTimetableEntry) {
  return (entry.weekday_numbers ?? []).map(day => shortWeekdayNames[day] ?? String(day)).join(", ") || "Days not set";
}
function effectiveRange(entry: MyTimetableEntry) {
  if (entry.schedule_type === "one_time") return entry.one_time_date ? formatDate(entry.one_time_date) : "One-time session";
  return (entry.starts_on ? formatDate(entry.starts_on) : "Start date not set") + " – " + (entry.ends_on ? formatDate(entry.ends_on) : "Ongoing");
}
function nextSessions(entry: MyTimetableEntry): MyTimetableSession[] {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: entry.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = parts.find(part => part.type === "year")!.value + "-" + parts.find(part => part.type === "month")!.value + "-" + parts.find(part => part.type === "day")!.value;
  const now = Date.now();
  return entry.sessions.filter(session => session.session_date >= today && session.status !== "cancelled" && session.status !== "finalized" && new Date(session.ends_at).getTime() >= now).slice(0, 3);
}

export default function LiveMyTimetablePage({ role }: Props) {
  const [entries, setEntries] = useState<MyTimetableEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const isStudent = role === "Student";

  useEffect(() => {
    let mounted = true;
    void listMyTimetable().then(result => { if (mounted) setEntries(result); })
      .catch(cause => { if (mounted) setError(cause instanceof Error ? cause.message : "Unable to load your timetable."); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, []);

  const upcomingCount = useMemo(() => entries.reduce((total, entry) => total + nextSessions(entry).length, 0), [entries]);
  const sectionCount = useMemo(() => new Set(entries.map(entry => entry.batch_id)).size, [entries]);

  return <div className="live-workspace">
    <div className="print-only timetable-print-heading"><strong>N-Tels · OnTells Academy</strong><span>{isStudent ? "Student timetable" : "Instructor teaching timetable"}</span></div>
    <div className="hero-row">
      <div><span className="page-title">{isStudent ? "My Timetable" : "My Teaching Timetable"}</span><span className="page-subtitle">{isStudent ? "Published classes for your active enrolments." : "Published sessions for Sections assigned to you."}</span></div>
      <div className="hero-actions"><Badge tone="success">{role} view</Badge><Action variant="secondary" icon="download" onClick={() => window.print()} disabled={!entries.length || loading}>Print / Save PDF</Action></div>
    </div>
    {error && <StateBlock icon="alert" title="Timetable could not be loaded" detail={error}/>}
    <div className="kpi-grid">
      <Kpi label="Published schedules" value={String(entries.length)} change="Schedules you are authorised to view" icon="calendar" tone="blue"/>
      <Kpi label="Sections" value={String(sectionCount)} change="Active enrolments or teaching assignments" icon="book" tone="green"/>
      <Kpi label="Upcoming sessions" value={String(upcomingCount)} change="Generated class sessions available" icon="clock" tone="amber"/>
    </div>
    {loading ? <StateBlock icon="clock" title="Loading your timetable" detail="Checking published schedules and generated class sessions."/> :
      entries.length === 0 ? <StateBlock icon="calendar" title="No published timetable yet" detail={isStudent ? "A timetable will appear here when your active Section has a published schedule." : "A timetable will appear here when a published schedule is linked to one of your active Section assignments."}/> :
      <div className="live-timetable-grid">
        {entries.map(entry => {
          const sessions = nextSessions(entry);
          return <div className="card live-timetable-card" key={entry.id}>
            <div className="live-timetable-card__top"><div><Badge tone="success">Published</Badge><h3>{entry.course_title}</h3><p>{entry.course_code} · {entry.section_name}</p></div><Badge tone="neutral">{entry.delivery_mode.replaceAll("_", " ")}</Badge></div>
            <div className="live-timetable-time"><strong>{formatTime(entry.start_time)} – {formatTime(entry.end_time)}</strong><span>{entry.schedule_type === "weekly" ? weekDays(entry) : entry.one_time_date ? formatDate(entry.one_time_date) : "One-time session"}</span></div>
            <div className="live-timetable-details">
              <div><span>Schedule period</span><strong>{effectiveRange(entry)}</strong></div>
              <div><span>Instructor</span><strong>{entry.instructor_name ?? "Assigned instructor"}</strong></div>
              <div><span>Academic period</span><strong>{entry.academic_period_name ?? "—"}</strong></div>
              <div><span>Venue</span><strong>{entry.room ?? (entry.delivery_mode === "online" ? "Online class" : "To be confirmed")}</strong></div>
              <div><span>Institution timezone</span><strong>{entry.timezone}</strong></div>
            </div>
            {entry.meeting_url && <a className="live-timetable-meeting-link" href={entry.meeting_url} target="_blank" rel="noopener noreferrer">Open class meeting</a>}
            <div className="live-timetable-sessions">
              <div className="section-heading"><div><h4>Next generated sessions</h4><p>Session dates created from the published timetable.</p></div></div>
              {sessions.length ? sessions.map(session => <div className="live-timetable-session" key={session.id}>
                <div><strong>{formatSessionTime(session.starts_at, entry.timezone)}</strong><small>Ends {new Intl.DateTimeFormat("en-NG", { timeStyle: "short", timeZone: entry.timezone }).format(new Date(session.ends_at))}</small></div>
                <Badge tone={statusTone(session.status)}>{session.status.replaceAll("_", " ")}</Badge>
              </div>) : <p className="live-timetable-no-sessions">No upcoming generated sessions are currently available.</p>}
            </div>
          </div>;
        })}
      </div>}
    <p className="page-subtitle">Only published schedules for your active enrolments or active instructor assignments are shown. Session dates and statuses come from the live class-session records.</p>
  </div>;
}
