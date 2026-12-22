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
      <>
        {(() => {
          const weeklyEntries = entries.filter(entry => entry.schedule_type === "weekly");
          const oneTimeEntries = entries.filter(entry => entry.schedule_type === "one_time");
          const timeSlots = Array.from(new Map(weeklyEntries.map(entry => [entry.start_time + "|" + entry.end_time, { start: entry.start_time, end: entry.end_time }])).values()).sort((a,b) => a.start.localeCompare(b.start));
          const days = [1,2,3,4,5,6,7];
          const classesFor = (day: number, slot: {start:string;end:string}) => weeklyEntries.filter(entry => (entry.weekday_numbers ?? []).includes(day) && entry.start_time === slot.start && entry.end_time === slot.end);
          const renderClass = (entry: MyTimetableEntry) => <div className="timetable-class-item" key={entry.id}>
            <strong>{entry.course_title}</strong>
            <span className="timetable-class-code">{entry.course_code} · {entry.section_name}</span>
            <span className="timetable-class-place">{entry.room ?? (entry.delivery_mode === "online" ? "Online class" : "Venue to be confirmed")}</span>
            {entry.meeting_url && <a href={entry.meeting_url} target="_blank" rel="noopener noreferrer">Join class</a>}
          </div>;
          return <>
            {weeklyEntries.length > 0 && <section className="card timetable-weekly-card">
              <div className="timetable-section-heading"><div><h3>Weekly timetable</h3><p>Your recurring teaching schedule, arranged by day and time.</p></div><Badge tone="success">Published</Badge></div>
              <div className="timetable-table-scroll">
                <table className="timetable-week-table">
                  <thead><tr><th>Time</th>{days.map(day => <th key={day}>{["","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][day]}</th>)}</tr></thead>
                  <tbody>{timeSlots.map(slot => <tr key={slot.start+"|"+slot.end}>
                    <th><strong>{formatTime(slot.start)}</strong><span>{formatTime(slot.end)}</span></th>
                    {days.map(day => <td key={day}>{classesFor(day,slot).map(renderClass)}</td>)}
                  </tr>)}</tbody>
                </table>
              </div>
              <div className="timetable-mobile-days">{days.map(day => {
                const dayEntries = weeklyEntries.filter(entry => (entry.weekday_numbers ?? []).includes(day)).sort((a,b) => a.start_time.localeCompare(b.start_time));
                if (!dayEntries.length) return null;
                return <section className="timetable-mobile-day" key={day}><h4>{["","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"][day]}</h4>
                  {dayEntries.map(entry => <div className="timetable-mobile-class" key={entry.id}>
                    <div className="timetable-mobile-class__time">{formatTime(entry.start_time)} – {formatTime(entry.end_time)}</div>
                    {renderClass(entry)}
                  </div>)}
                </section>;
              })}</div>
            </section>}
            {oneTimeEntries.length > 0 && <section className="card timetable-one-time-card">
              <div className="timetable-section-heading"><div><h3>One-time classes</h3><p>Special sessions scheduled outside the weekly timetable.</p></div></div>
              <div className="timetable-one-time-list">{oneTimeEntries.sort((a,b) => (a.one_time_date ?? "").localeCompare(b.one_time_date ?? "")).map(entry => <div className="timetable-one-time-item" key={entry.id}>
                <div className="timetable-one-time-date"><strong>{entry.one_time_date ? formatDate(entry.one_time_date) : "Date not set"}</strong><span>{formatTime(entry.start_time)} – {formatTime(entry.end_time)}</span></div>
                <div className="timetable-one-time-copy"><strong>{entry.course_title}</strong><span>{entry.course_code} · {entry.section_name}</span><small>{entry.room ?? (entry.delivery_mode === "online" ? "Online class" : "Venue to be confirmed")}</small></div>
                {entry.meeting_url && <a href={entry.meeting_url} target="_blank" rel="noopener noreferrer">Join class</a>}
              </div>)}</div>
            </section>}
          </>;
        })()}
      </>}
    <p className="page-subtitle">Only published schedules for your active enrolments or active instructor assignments are shown. Session dates and statuses come from the live class-session records.</p>
  </div>;
}
