import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { listMyAttendanceHistory, type MyAttendanceHistoryRow } from "../src/services/myAttendanceHistoryService";

type Props = { role: "Student" | "Instructor" };
const PAGE_SIZE = 25;
const localDate = (date: Date) => [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-NG",{dateStyle:"medium"}).format(new Date(value+"T12:00:00"));
const timeLabel = (value: string | null, timezone: string) => value ? new Intl.DateTimeFormat("en-NG",{hour:"2-digit",minute:"2-digit",timeZone:timezone}).format(new Date(value)) : "—";
const statusTone = (status: string) => status==="present" ? "success" : status==="late" ? "warning" : status==="absent" ? "danger" : "neutral";
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"','""') + '"';

function exportRows(rows: MyAttendanceHistoryRow[]) {
  const headers=["Date","Course code","Course","Section","Student number","Student name","Status","Check-in","Method","Check-out","Recorded by","Finalised"];
  const data=rows.map(row=>[
    row.session_date,row.course_code,row.course_title,row.section_name,row.student_number,row.student_name,
    row.attendance_status,row.check_in_at,row.check_in_method,row.check_out_at,row.recorded_by_name,row.finalized_at
  ].map(csvCell).join(","));
  const blob=new Blob([[headers.map(csvCell).join(","),...data].join("\r\n")],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob); const anchor=document.createElement("a");
  anchor.href=url; anchor.download="ontells-attendance-history.csv"; anchor.click(); URL.revokeObjectURL(url);
}

export default function LiveMyAttendanceHistoryPage({role}:Props) {
  const today=new Date();
  const [draftFromDate,setDraftFromDate]=useState(()=>localDate(new Date(today.getTime()-89*86400000)));
  const [draftThroughDate,setDraftThroughDate]=useState(()=>localDate(today));
  const [draftStatus,setDraftStatus]=useState("all");
  const [draftStudentSearch,setDraftStudentSearch]=useState("");
  const [filters,setFilters]=useState(()=>({fromDate:localDate(new Date(today.getTime()-89*86400000)),throughDate:localDate(today),status:"all",studentSearch:""}));
  const [rows,setRows]=useState<MyAttendanceHistoryRow[]>([]);
  const [visibleCount,setVisibleCount]=useState(PAGE_SIZE);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [refreshKey,setRefreshKey]=useState(0);
  const isStudent=role==="Student";

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try { setRows(await listMyAttendanceHistory({...filters,studentSearch:isStudent?"":filters.studentSearch}));setVisibleCount(PAGE_SIZE); }
    catch(cause){setError(cause instanceof Error?cause.message:"Unable to load attendance history.");setRows([]);setVisibleCount(PAGE_SIZE);}
    finally{setLoading(false);}
  },[filters,isStudent,refreshKey]);
  useEffect(()=>{void load();},[load]);

  const totals=useMemo(()=>({
    present:rows.filter(row=>row.attendance_status==="present").length,
    late:rows.filter(row=>row.attendance_status==="late").length,
    absent:rows.filter(row=>row.attendance_status==="absent").length,
    excused:rows.filter(row=>row.attendance_status==="excused").length,
  }),[rows]);
  const rate=rows.length?Math.round(((totals.present+totals.late)/rows.length)*1000)/10:0;
  const visibleRows=rows.slice(0,visibleCount);
  const hasDraftChanges=draftFromDate!==filters.fromDate||draftThroughDate!==filters.throughDate||draftStatus!==filters.status||(!isStudent&&draftStudentSearch!==filters.studentSearch);
  const applyFilters=()=>{setVisibleCount(PAGE_SIZE);setFilters({fromDate:draftFromDate,throughDate:draftThroughDate,status:draftStatus,studentSearch:draftStudentSearch.trim()});};
  const invalidRange=!draftFromDate||!draftThroughDate||draftFromDate>draftThroughDate;

  return <div className="live-workspace">
    <div className="hero-row"><div><span className="page-title">{isStudent?"My Attendance History":"Attendance History"}</span><span className="page-subtitle">{isStudent?"Review your recorded attendance across your classes.":"Review attendance recorded for students in your assigned Sections."}</span></div>
      <div className="hero-actions"><Action variant="secondary" icon="arrow" onClick={()=>setRefreshKey(value=>value+1)} disabled={loading}>Refresh</Action><Action icon="download" onClick={()=>exportRows(rows)} disabled={!rows.length||loading}>Export CSV</Action></div>
    </div>
    {error&&<StateBlock icon="alert" title="Attendance history could not be loaded" detail={error}/>}
    <div className="kpi-grid">
      <Kpi label="Attendance rate" value={rows.length?rate.toFixed(1)+"%":"—"} change="Present + late ÷ recorded entries" icon="chart" tone="blue"/>
      <Kpi label="Present" value={String(totals.present)} change="Recorded present entries" icon="check" tone="green"/>
      <Kpi label="Late" value={String(totals.late)} change="Recorded late entries" icon="clock" tone="amber"/>
      <Kpi label="Absent / Excused" value={totals.absent+" / "+totals.excused} change="Recorded absences and excusals" icon="alert" tone="coral"/>
    </div>
    <div className="card report-filters attendance-history-filters">
      <label>From date<input type="date" value={draftFromDate} max={draftThroughDate||undefined} onChange={event=>setDraftFromDate(event.target.value)}/></label>
      <label>Through date<input type="date" value={draftThroughDate} min={draftFromDate||undefined} onChange={event=>setDraftThroughDate(event.target.value)}/></label>
      <label>Status<select value={draftStatus} onChange={event=>setDraftStatus(event.target.value)}><option value="all">All statuses</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option></select></label>
      {!isStudent&&<label>Find student<input type="search" value={draftStudentSearch} onChange={event=>setDraftStudentSearch(event.target.value)} placeholder="Student name or number"/></label>}
      <div className="attendance-history-filter-actions"><Action onClick={applyFilters} disabled={loading||invalidRange||!hasDraftChanges}>Apply filters</Action><span>{hasDraftChanges?"Changes not applied":"Showing applied filters"}</span></div>
    </div>
    <div className="card">
      <div className="section-heading"><div><h3>{isStudent?"Your attendance records":"Section attendance records"}</h3><p>{loading?"Loading records…":`Showing ${visibleRows.length} of ${rows.length} records · maximum 2,000 per query.`}</p></div><Badge tone={loading?"neutral":"success"}>{loading?"Loading":"Live records"}</Badge></div>
      {loading?<StateBlock icon="clock" title="Loading attendance history" detail="Fetching authorised attendance records."/>:
       rows.length===0?<StateBlock icon="calendar" title="No attendance records found" detail="Try a wider date range or another status filter. Only records within your authorised scope are shown."/>:
       <><div className="table-wrap attendance-history-desktop-table"><table className="data-table"><thead><tr><th>Date / Session</th><th>Course / Section</th>{!isStudent&&<th>Student</th>}<th>Status</th><th>Check-in / out</th><th>Method</th><th>Recorded by</th></tr></thead><tbody>
        {visibleRows.map(row=><tr key={row.attendance_record_id}><td><strong>{dateLabel(row.session_date)}</strong><small>{row.finalized_at?"Finalised":"Pending finalisation"}</small></td>
          <td><strong>{row.course_code} · {row.course_title}</strong><small>{row.section_name}</small></td>
          {!isStudent&&<td><strong>{row.student_name}</strong><small>{row.student_number}</small></td>}
          <td><Badge tone={statusTone(row.attendance_status)}>{row.attendance_status.charAt(0).toUpperCase()+row.attendance_status.slice(1)}</Badge>{row.correction_reason&&<small>Correction: {row.correction_reason}</small>}</td>
          <td>{timeLabel(row.check_in_at,row.timezone)} / {timeLabel(row.check_out_at,row.timezone)}</td>
          <td>{row.check_in_method?.replaceAll("_"," ")||"—"}</td><td>{row.recorded_by_name||"System"}</td></tr>)}
       </tbody></table></div>
       <div className="attendance-history-mobile-list">
        {visibleRows.map(row=><article className="attendance-history-mobile-card" key={row.attendance_record_id}>
          <div className="attendance-history-mobile-card__top"><div><span className="attendance-history-mobile-card__eyebrow">SESSION DATE</span><strong>{dateLabel(row.session_date)}</strong></div><Badge tone={statusTone(row.attendance_status)}>{row.attendance_status.charAt(0).toUpperCase()+row.attendance_status.slice(1)}</Badge></div>
          <div className="attendance-history-mobile-card__course"><strong>{row.course_title}</strong><span>{row.course_code} · {row.section_name}</span></div>
          {!isStudent&&<div className="attendance-history-mobile-card__student"><span>Student</span><strong>{row.student_name}</strong><small>{row.student_number}</small></div>}
          <div className="attendance-history-mobile-card__times">
            <div><span>Check-in</span><strong>{timeLabel(row.check_in_at,row.timezone)}</strong></div>
            <div><span>Check-out</span><strong>{timeLabel(row.check_out_at,row.timezone)}</strong></div>
          </div>
          {row.correction_reason&&<p className="attendance-history-mobile-card__correction">Correction: {row.correction_reason}</p>}
          <div className="attendance-history-mobile-card__footer"><span>{row.check_in_method?.replaceAll("_"," ")||"Method not recorded"}</span><span>{row.finalized_at?"Finalised":"Pending finalisation"}</span><span>By {row.recorded_by_name||"System"}</span></div>
        </article>)}
       </div>
       {visibleCount<rows.length&&<div className="attendance-history-load-more"><Action variant="secondary" onClick={()=>setVisibleCount(count=>Math.min(count+PAGE_SIZE,rows.length))}>Load 25 more</Action><span>{rows.length-visibleCount} remaining</span></div>}</>}
    </div>
    <p className="page-subtitle">Attendance status and times come from saved attendance records. A pending session may still receive an authorised correction before finalisation.</p>
  </div>;
}
