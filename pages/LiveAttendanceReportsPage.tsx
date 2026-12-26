import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { listAttendanceReportRows, type AttendanceReportRow } from "../src/services/attendanceService";

type Props = { role: "Admin" | "Super Admin" | "Instructor" };
type Choice = { value: string; label: string };
const isoDate = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const statusLabel = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
function downloadCsv(rows: AttendanceReportRow[]) {
  const headers = ["Date","Course code","Course","Section","Student number","Student name","Status","Check-in time","Method","Recorded by","Session status"];
  const lines = rows.map(row => [row.session_date,row.course_code,row.course_title,row.section_name,row.student_number,row.student_name,row.attendance_status,row.check_in_at ? new Date(row.check_in_at).toISOString() : "",row.check_in_method,row.recorded_by_name,row.session_status].map(csvCell).join(","));
  const blob = new Blob([[headers.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "ontells-attendance-report.csv"; anchor.click(); URL.revokeObjectURL(url);
}
function displayDate(value: string) { return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00")); }
function displayTime(value: string | null) { return value ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—"; }

function ModalPicker({ label, value, options, onChange }: { label: string; value: string; options: Choice[]; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const selected = options.find(option => option.value === value)?.label ?? options[0]?.label ?? "Select";
  return <>
    <button type="button" className="report-picker-trigger" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <span><small>{label}</small><strong>{selected}</strong></span><span className="report-picker-chevron">⌄</span>
    </button>
    {open && <div className="report-picker-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="report-picker-modal" role="dialog" aria-modal="true" aria-label={label + " options"}>
        <div className="report-picker-heading"><div><small>FILTER BY</small><h3>{label}</h3></div><button type="button" aria-label="Close" onClick={() => setOpen(false)}>×</button></div>
        <div className="report-picker-options">{options.map(option => <button type="button" key={option.value} className={option.value === value ? "is-selected" : ""} onClick={() => { onChange(option.value); setOpen(false); }}>
          <span>{option.label}</span><span className="report-picker-radio">{option.value === value ? "✓" : ""}</span>
        </button>)}</div>
      </section>
    </div>}
  </>;
}

function DonutChart({ values }: { values: { label: string; value: number; color: string }[] }) {
  const total = values.reduce((sum, item) => sum + item.value, 0);
  let cursor = 0;
  const segments = values.map(item => { const start = cursor; cursor += total ? item.value / total * 100 : 0; return { ...item, start, end: cursor }; });
  const gradient = total ? segments.map(item => `${item.color} ${item.start}% ${item.end}%`).join(", ") : "#edf0f4 0% 100%";
  return <div className="report-donut-layout">
    <div className="report-donut" style={{ background: `conic-gradient(${gradient})` }}><div><strong>{total.toLocaleString("en-NG")}</strong><span>records</span></div></div>
    <div className="report-donut-legend">{values.map(item => <div key={item.label}><i style={{ background: item.color }} /><span>{item.label}</span><strong>{item.value.toLocaleString("en-NG")}</strong></div>)}</div>
  </div>;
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
  const [recordPage, setRecordPage] = useState(0);
  const recordsPerPage = 50;

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setRows(await listAttendanceReportRows({ fromDate, throughDate })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load attendance reports."); setRows([]); }
    finally { setLoading(false); }
  }, [fromDate, throughDate, refreshKey]);
  useEffect(() => { void load(); }, [load]);

  const courses = useMemo(() => Array.from(new Map(rows.map(row => [row.course_id, row.course_title])).entries()), [rows]);
  const sections = useMemo(() => Array.from(new Map(rows.filter(row => courseFilter === "all" || row.course_id === courseFilter).map(row => [row.batch_id, row.section_name])).entries()), [rows, courseFilter]);
  const filtered = useMemo(() => rows.filter(row => (statusFilter === "all" || row.attendance_status === statusFilter) && (courseFilter === "all" || row.course_id === courseFilter) && (batchFilter === "all" || row.batch_id === batchFilter)), [rows, statusFilter, courseFilter, batchFilter]);
  const detailedRows = useMemo(() => filtered.filter(row => !studentSearch.trim() || row.student_name.toLowerCase().includes(studentSearch.trim().toLowerCase()) || row.student_number.toLowerCase().includes(studentSearch.trim().toLowerCase())), [filtered, studentSearch]);
  const pageCount = Math.max(1, Math.ceil(detailedRows.length / recordsPerPage));
  const visibleDetailedRows = detailedRows.slice(recordPage * recordsPerPage, (recordPage + 1) * recordsPerPage);
  useEffect(() => { setRecordPage(0); }, [fromDate, throughDate, studentSearch, statusFilter, courseFilter, batchFilter]);
  const totals = useMemo(() => ({
    present: filtered.filter(row => row.attendance_status === "present").length,
    late: filtered.filter(row => row.attendance_status === "late").length,
    absent: filtered.filter(row => row.attendance_status === "absent").length,
    excused: filtered.filter(row => row.attendance_status === "excused").length,
  }), [filtered]);
  const eligibleOutcomes = totals.present + totals.late + totals.absent;
  const rate = eligibleOutcomes ? Math.round(((totals.present + totals.late) / eligibleOutcomes) * 1000) / 10 : 0;
  const weeklyTrend = useMemo(() => {
    const rangeEnd = new Date(throughDate + "T12:00:00"); rangeEnd.setDate(rangeEnd.getDate() + 1);
    return Array.from({ length: 4 }, (_, index) => {
      const end = new Date(rangeEnd); end.setDate(end.getDate() - (3 - index) * 7);
      const start = new Date(end); start.setDate(start.getDate() - 7);
      const weekRows = filtered.filter(row => { const date = new Date(row.session_date + "T12:00:00"); return date >= start && date < end; });
      const attended = weekRows.filter(row => row.attendance_status === "present" || row.attendance_status === "late").length;
      const eligible = weekRows.filter(row => row.attendance_status !== "excused").length;
      return { label: start.toLocaleDateString("en-NG", { day: "numeric", month: "short" }), total: eligible, attended, rate: eligible ? Math.round(attended / eligible * 100) : 0 };
    });
  }, [filtered, throughDate]);
  const courseSummary = useMemo(() => {
    const grouped = new Map<string, { id: string; title: string; total: number; attended: number }>();
    for (const row of filtered) {
      const item = grouped.get(row.course_id) ?? { id: row.course_id, title: row.course_code + " · " + row.course_title, total: 0, attended: 0 };
      if (row.attendance_status !== "excused") item.total += 1;
      if (row.attendance_status === "present" || row.attendance_status === "late") item.attended += 1;
      grouped.set(row.course_id, item);
    }
    return Array.from(grouped.values()).sort((a,b) => b.total - a.total).slice(0,8);
  }, [filtered]);
  const statusOptions = [{value:"all",label:"All statuses"},{value:"present",label:"Present"},{value:"late",label:"Late"},{value:"absent",label:"Absent"},{value:"excused",label:"Excused"}];
  const courseOptions = [{value:"all",label:"All courses"}, ...courses.map(([id,title])=>({value:id,label:title}))];
  const sectionOptions = [{value:"all",label:"All sections"}, ...sections.map(([id,name])=>({value:id,label:name}))];

  return <div className="live-workspace reports-page">
    <div className="hero-row">
      <div><span className="page-title">Attendance Reports &amp; Analytics</span><span className="page-subtitle">{role === "Instructor" ? "A visual summary of attendance in your assigned Sections." : "A visual summary of saved attendance records for your organisation."}</span></div>
      <div className="hero-actions"><Action variant="secondary" icon="arrow" onClick={() => setRefreshKey(value => value + 1)}>Refresh</Action><Action icon="download" disabled={!detailedRows.length || loading} onClick={() => downloadCsv(detailedRows)}>Export CSV</Action></div>
    </div>
    <div className="card report-filters report-filters--visual">
      <div className="report-filter-dates"><label>From date<input type="date" value={fromDate} max={throughDate} onChange={event => setFromDate(event.target.value)} /></label><label>Through date<input type="date" value={throughDate} min={fromDate} onChange={event => setThroughDate(event.target.value)} /></label></div>
      <div className="report-modal-pickers">
        <ModalPicker label="Course" value={courseFilter} options={courseOptions} onChange={value => {setCourseFilter(value);setBatchFilter("all");}} />
        <ModalPicker label="Section" value={batchFilter} options={sectionOptions} onChange={setBatchFilter} />
        <ModalPicker label="Attendance status" value={statusFilter} options={statusOptions} onChange={setStatusFilter} />
      </div>
      <div className="report-filter-foot"><span>{filtered.length.toLocaleString("en-NG")} matching report entries</span><Action variant="secondary" onClick={() => {setStatusFilter("all");setCourseFilter("all");setBatchFilter("all");setStudentSearch("");}}>Clear filters</Action></div>
    </div>
    {error && <StateBlock icon="alert" title="Reports could not be loaded" detail={error} />}
    <div className="kpi-grid">
      <Kpi label="Attendance rate" value={filtered.length ? rate.toFixed(1) + "%" : "—"} change="Present + late ÷ eligible outcomes; excused excluded" icon="chart" tone="blue"/>
      <Kpi label="Present" value={String(totals.present)} change="Saved present entries" icon="check" tone="green"/>
      <Kpi label="Late" value={String(totals.late)} change="Saved late entries" icon="clock" tone="amber"/>
      <Kpi label="Absent / Excused" value={totals.absent + " / " + totals.excused} change="Saved absence / excusal entries" icon="alert" tone="coral"/>
    </div>
    <div className="report-visual-grid">
      <section className="card report-visual-card report-status-card"><div className="report-card-heading"><div><span>ATTENDANCE MIX</span><h3>Recorded status distribution</h3><p>How the saved attendance entries are distributed.</p></div><Badge tone="neutral">Current filters</Badge></div>
        <DonutChart values={[{label:"Present",value:totals.present,color:"#239b70"},{label:"Late",value:totals.late,color:"#e3a12d"},{label:"Absent",value:totals.absent,color:"#e45b58"},{label:"Excused",value:totals.excused,color:"#7183b8"}]} />
      </section>
      <section className="card report-visual-card report-trend-card"><div className="report-card-heading"><div><span>WEEKLY PERFORMANCE</span><h3>Attendance trend</h3><p>Four weeks ending on the selected date.</p></div></div>
        <div className="report-trend-chart">{weeklyTrend.map((week,index)=><div className="report-trend-item" key={index}><div className="report-trend-track"><span style={{height:week.total ? week.rate+"%" : "0%"}} /></div><strong>{week.total ? week.rate+"%" : "—"}</strong><small>{week.label}</small></div>)}</div>
        <div className="report-chart-footnote">Attended = present + late. Excused entries are excluded from the rate denominator.</div>
      </section>
    </div>
    <section className="card report-visual-card report-course-card"><div className="report-card-heading"><div><span>COURSE OVERVIEW</span><h3>Course attendance</h3><p>Compare the recorded attendance rate across courses.</p></div></div>
      {courseSummary.length ? <div className="report-course-visual-list">{courseSummary.map(item=><div className="report-course-visual" key={item.id}><div className="report-course-visual-top"><strong>{item.title}</strong><span>{item.total ? Math.round(item.attended/item.total*100)+"%" : "—"}</span></div><div className="report-course-track"><span style={{width:item.total ? item.attended/item.total*100+"%" : "0%"}} /></div><small>{item.attended} attended of {item.total} recorded entries</small></div>)}</div> : <p className="data-note">No course records match the current filters.</p>}
    </section>
    <details className="card report-records-card report-records-details"><summary className="section-heading"><div><h3>Detailed student records</h3><p>{loading ? "Loading records…" : filtered.length + " report entries · Open only when you need individual details."}</p></div><span className="report-records-toggle">{loading ? "Loading" : "View records"} <span aria-hidden="true">⌄</span></span></summary>
      <label className="report-search-field report-detail-search">Find a student in these records<input type="search" value={studentSearch} placeholder="Student name or number" onChange={event => {setStudentSearch(event.target.value);setRecordPage(0);}} /></label>
      {loading ? <StateBlock icon="clock" title="Loading attendance report" detail="Fetching authorised attendance records from OnTells Academy."/> : detailedRows.length === 0 ? <StateBlock icon="file" title="No attendance records found" detail="Try another student name or number, or clear the report filters."/> :
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Course / Section</th><th>Student</th><th>Status</th><th>Check-in</th><th>Method</th><th>Recorded by</th></tr></thead><tbody>{visibleDetailedRows.map(row=><tr key={row.attendance_record_id}><td data-label="Date">{displayDate(row.session_date)}</td><td data-label="Course / Section"><strong>{row.course_code} · {row.course_title}</strong><small>{row.section_name}</small></td><td data-label="Student"><strong>{row.student_name}</strong><small>{row.student_number}</small></td><td data-label="Status"><Badge tone={row.attendance_status==="present"?"success":row.attendance_status==="late"?"warning":row.attendance_status==="absent"?"danger":"neutral"}>{statusLabel(row.attendance_status)}</Badge></td><td data-label="Check-in">{displayTime(row.check_in_at)}</td><td data-label="Method">{row.check_in_method?.replaceAll("_"," ")||"—"}</td><td data-label="Recorded by">{row.recorded_by_name||"System / unavailable"}</td></tr>)}</tbody></table></div>}
      {!loading && detailedRows.length > recordsPerPage && <div className="report-record-pagination"><span>Showing {recordPage * recordsPerPage + 1}–{Math.min((recordPage + 1) * recordsPerPage, detailedRows.length)} of {detailedRows.length}</span><div><Action variant="secondary" disabled={recordPage === 0} onClick={() => setRecordPage(page => Math.max(0, page - 1))}>Previous</Action><Action variant="secondary" disabled={recordPage + 1 >= pageCount} onClick={() => setRecordPage(page => Math.min(pageCount - 1, page + 1))}>Next</Action></div></div>}
    </details>
    {rows.length >= 5000 && <p className="data-note">This report reached the 5,000-record retrieval limit. Narrow the date range or select a course or section to view a smaller, complete result set.</p>}
    <p className="page-subtitle">This page presents saved attendance records. Sessions without a saved attendance entry are not counted as present or absent. Excused entries are excluded from attendance-rate calculations.</p>
  </div>;
}
