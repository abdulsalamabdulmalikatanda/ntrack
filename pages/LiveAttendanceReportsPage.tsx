import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { listAttendanceReportRows, type AttendanceReportRow } from "../src/services/attendanceService";

type Props = { role: "Admin" | "Super Admin" | "Instructor" };
const isoDate = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const statusLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
function downloadCsv(rows: AttendanceReportRow[]) {
  const headers = ["Date","Course code","Course","Section","Student number","Student name","Status","Check-in time","Method","Recorded by","Session status"];
  const lines = rows.map(row => [
    row.session_date,row.course_code,row.course_title,row.section_name,row.student_number,row.student_name,
    row.attendance_status,row.check_in_at ? new Date(row.check_in_at).toISOString() : "",
    row.check_in_method,row.recorded_by_name,row.session_status
  ].map(csvCell).join(","));
  const blob = new Blob([[headers.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "ontells-attendance-report.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}
function displayDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
}
function displayTime(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}

export default function LiveAttendanceReportsPage({ role }: Props) {
  const today = useMemo(() => new Date(), []);
  const [fromDate, setFromDate] = useState(() => isoDate(new Date(today.getTime() - 29 * 86400000)));
  const [throughDate, setThroughDate] = useState(() => isoDate(today));
  const [studentSearch, setStudentSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [courseFilter, setCourseFilter] = useState("all");
  const [batchFilter, setBatchFilter] = useState("all");
  const [rows, setRows] = useState<AttendanceReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const result = await listAttendanceReportRows({ fromDate, throughDate, studentSearch });
      setRows(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load attendance reports.");
      setRows([]);
    } finally { setLoading(false); }
  }, [fromDate, throughDate, studentSearch, refreshKey]);

  useEffect(() => { void load(); }, [load]);

  const courses = useMemo(() => Array.from(new Map(rows.map(row => [row.course_id, row.course_title])).entries()), [rows]);
  const sections = useMemo(() => Array.from(new Map(rows.filter(row => courseFilter === "all" || row.course_id === courseFilter).map(row => [row.batch_id, row.section_name])).entries()), [rows, courseFilter]);
  const filtered = useMemo(() => rows.filter(row =>
    (statusFilter === "all" || row.attendance_status === statusFilter) &&
    (courseFilter === "all" || row.course_id === courseFilter) &&
    (batchFilter === "all" || row.batch_id === batchFilter)
  ), [rows, statusFilter, courseFilter, batchFilter]);
  const totals = useMemo(() => ({
    present: filtered.filter(row => row.attendance_status === "present").length,
    late: filtered.filter(row => row.attendance_status === "late").length,
    absent: filtered.filter(row => row.attendance_status === "absent").length,
    excused: filtered.filter(row => row.attendance_status === "excused").length,
  }), [filtered]);
  const rate = filtered.length ? Math.round(((totals.present + totals.late) / filtered.length) * 1000) / 10 : 0;
  const weeklyTrend = useMemo(() => {
    const rangeEnd = new Date(throughDate + "T12:00:00");
    rangeEnd.setDate(rangeEnd.getDate() + 1);
    const buckets = Array.from({ length: 8 }, (_, index) => {
      const end = new Date(rangeEnd);
      end.setDate(end.getDate() - (7 - index) * 7);
      const start = new Date(end);
      start.setDate(start.getDate() - 7);
      return { label: start.toLocaleDateString("en-NG", { day: "numeric", month: "short" }), start, end, total: 0, attended: 0 };
    });
    for (const row of filtered) {
      const date = new Date(row.session_date + "T12:00:00");
      const bucket = buckets.find(item => date >= item.start && date < item.end);
      if (bucket) {
        bucket.total += 1;
        if (row.attendance_status === "present" || row.attendance_status === "late") bucket.attended += 1;
      }
    }
    return buckets;
  }, [filtered, throughDate]);
  const courseSummary = useMemo(() => {
    const grouped = new Map<string, { title: string; present: number; late: number; absent: number; excused: number }>();
    for (const row of filtered) {
      const item = grouped.get(row.course_id) ?? { title: row.course_code + " · " + row.course_title, present: 0, late: 0, absent: 0, excused: 0 };
      item[row.attendance_status] += 1;
      grouped.set(row.course_id, item);
    }
    return Array.from(grouped.values()).sort((a,b) => (b.present+b.late+b.absent+b.excused) - (a.present+a.late+a.absent+a.excused)).slice(0,8);
  }, [filtered]);

  return <div className="live-workspace reports-page">
    <div className="hero-row">
      <div><span className="page-title">Attendance Reports &amp; Analytics</span><span className="page-subtitle">{role === "Instructor" ? "Attendance records for your assigned Sections." : role === "Admin" ? "Attendance records for your organisation." : "Attendance records across authorised institutions."}</span></div>
      <div className="hero-actions"><Action variant="secondary" icon="arrow" onClick={() => setRefreshKey(value => value + 1)}>Refresh</Action><Action icon="download" disabled={!filtered.length || loading} onClick={() => downloadCsv(filtered)}>Export CSV</Action></div>
    </div>
    <div className="card report-filters">
      <label>From date<input type="date" value={fromDate} max={throughDate} onChange={event => setFromDate(event.target.value)} /></label>
      <label>Through date<input type="date" value={throughDate} min={fromDate} onChange={event => setThroughDate(event.target.value)} /></label>
      <label>Find student<input type="search" value={studentSearch} placeholder="Name or student number" onChange={event => setStudentSearch(event.target.value)} /></label>
      <label>Course<select value={courseFilter} onChange={event => { setCourseFilter(event.target.value); setBatchFilter("all"); }}><option value="all">All courses</option>{courses.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>Section<select value={batchFilter} onChange={event => setBatchFilter(event.target.value)}><option value="all">All Sections</option>{sections.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option></select></label>
      <Action onClick={() => setRefreshKey(value => value + 1)} disabled={loading || !fromDate || !throughDate}>Apply filters</Action>
    </div>
    {error && <StateBlock icon="alert" title="Reports could not be loaded" detail={error} />}
    <div className="kpi-grid">
      <Kpi label="Attendance rate" value={filtered.length ? rate.toFixed(1) + "%" : "—"} change="Present + late ÷ recorded attendance" icon="chart" tone="blue"/>
      <Kpi label="Present" value={String(totals.present)} change="Recorded present entries" icon="check" tone="green"/>
      <Kpi label="Late" value={String(totals.late)} change="Recorded late entries" icon="clock" tone="amber"/>
      <Kpi label="Absent / Excused" value={totals.absent + " / " + totals.excused} change="Recorded absences and excusals" icon="alert" tone="coral"/>
    </div>
    <div className="analytics-grid report-analytics-grid">
      <div className="card chart-card">
        <div className="section-heading"><div><h3>Eight-week attendance trend</h3><p>Eight weeks ending on the selected through-date · recorded entries only.</p></div></div>
        <div className="report-weekly-chart">
          {weeklyTrend.map((week,index) => {
            const percentage = week.total ? Math.round(week.attended / week.total * 100) : 0;
            return <div className="report-week-column" key={index}>
              <div className="report-week-bar" title={week.total ? percentage + "% of recorded entries" : "No records"}><span style={{height: week.total ? percentage + "%" : "0%"}} /></div>
              <strong>{week.total ? percentage + "%" : "—"}</strong><small>{week.label}</small>
            </div>;
          })}
        </div>
      </div>
      <div className="card quick-card">
        <div className="section-heading"><div><h3>Course breakdown</h3><p>Filtered attendance records by course.</p></div></div>
        {courseSummary.length ? courseSummary.map(item => <div className="report-course-row" key={item.title}>
          <strong>{item.title}</strong><span>Present {item.present} · Late {item.late} · Absent {item.absent} · Excused {item.excused}</span>
        </div>) : <p className="data-note">No course records match the current filters.</p>}
      </div>
    </div>
    <div className="card">
      <div className="section-heading"><div><h3>Attendance records</h3><p>{loading ? "Loading records…" : "Showing " + filtered.length + " of " + rows.length + " records. Maximum 5,000 rows per query."}</p></div><Badge tone={loading ? "neutral" : "success"}>{loading ? "Loading" : "Live data"}</Badge></div>
      {loading ? <StateBlock icon="clock" title="Loading attendance report" detail="Fetching authorised attendance records from OnTells Academy."/> :
       filtered.length === 0 ? <StateBlock icon="file" title="No attendance records found" detail="Try a wider date range or clear the student/status filters. Only recorded attendance entries appear here."/> :
       <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Course / Section</th><th>Student</th><th>Status</th><th>Check-in</th><th>Method</th><th>Recorded by</th></tr></thead><tbody>
        {filtered.map(row => <tr key={row.attendance_record_id}><td data-label="Date">{displayDate(row.session_date)}</td><td data-label="Course / Section"><strong>{row.course_code} · {row.course_title}</strong><small>{row.section_name}</small></td><td data-label="Student"><strong>{row.student_name}</strong><small>{row.student_number}</small></td><td data-label="Status"><Badge tone={row.attendance_status === "present" ? "success" : row.attendance_status === "late" ? "warning" : row.attendance_status === "absent" ? "danger" : "neutral"}>{statusLabel(row.attendance_status)}</Badge></td><td data-label="Check-in">{displayTime(row.check_in_at)}</td><td data-label="Method">{row.check_in_method?.replaceAll("_", " ") || "—"}</td><td data-label="Recorded by">{row.recorded_by_name || "System / unavailable"}</td></tr>)}
       </tbody></table></div>}
    </div>
    <p className="page-subtitle">Reports use saved attendance records. Sessions without a recorded attendance entry are not counted as present or absent. Cancelled sessions are not included unless an attendance record exists.</p>
  </div>;
}
