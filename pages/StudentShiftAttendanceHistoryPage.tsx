import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";

type ShiftAttendanceRow = {
  id: string;
  attendance_date: string;
  attendance_status: "present" | "late" | "absent" | "excused";
  check_in_at: string | null;
  check_in_method: string | null;
  training_shifts: { name: string; suggested_start_time: string | null; suggested_end_time: string | null } | null;
};

const localDate = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
const timeLabel = (value: string | null) => value ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(value)) : "—";
const statusTone = (status: string) => status === "present" ? "success" : status === "late" ? "warning" : status === "absent" ? "danger" : "neutral";
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';

function exportRows(rows: ShiftAttendanceRow[]) {
  const headers = ["Date", "Shift", "Status", "Check-in time", "Check-in method"];
  const data = rows.map(row => [
    row.attendance_date, row.training_shifts?.name ?? "Shift", row.attendance_status,
    row.check_in_at, row.check_in_method?.replaceAll("_", " ") ?? ""
  ].map(csvCell).join(","));
  const blob = new Blob([[headers.map(csvCell).join(","), ...data].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "ntrack-my-attendance-history.csv"; anchor.click();
  URL.revokeObjectURL(url);
}

export default function StudentShiftAttendanceHistoryPage() {
  const today = new Date();
  const [fromDate, setFromDate] = useState(() => localDate(new Date(today.getTime() - 89 * 86400000)));
  const [throughDate, setThroughDate] = useState(() => localDate(today));
  const [status, setStatus] = useState("all");
  const [rows, setRows] = useState<ShiftAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Your session has expired. Sign in again.");

      let query = supabase.from("shift_attendance_records")
        .select("id,attendance_date,attendance_status,check_in_at,check_in_method,training_shifts(name,suggested_start_time,suggested_end_time)")
        .eq("student_profile_id", auth.user.id)
        .gte("attendance_date", fromDate)
        .lte("attendance_date", throughDate)
        .order("attendance_date", { ascending: false })
        .order("check_in_at", { ascending: false })
        .limit(2000);
      if (status !== "all") query = query.eq("attendance_status", status);
      const { data, error: queryError } = await query;
      if (queryError) throw queryError;
      setRows((data ?? []) as unknown as ShiftAttendanceRow[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your shift attendance history.");
      setRows([]);
    } finally { setLoading(false); }
  }, [fromDate, throughDate, status, refreshKey]);

  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => ({
    present: rows.filter(row => row.attendance_status === "present").length,
    late: rows.filter(row => row.attendance_status === "late").length,
    absent: rows.filter(row => row.attendance_status === "absent").length,
    excused: rows.filter(row => row.attendance_status === "excused").length,
  }), [rows]);
  const invalidRange = !fromDate || !throughDate || fromDate > throughDate;

  return <div className="live-workspace">
    <div className="hero-row">
      <div><span className="page-title">My Attendance History</span><span className="page-subtitle">Review attendance recorded for each of your assigned shifts.</span></div>
      <div className="hero-actions">
        <Action variant="secondary" icon="arrow" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>Refresh</Action>
        <Action icon="download" onClick={() => exportRows(rows)} disabled={!rows.length || loading}>Export CSV</Action>
      </div>
    </div>

    {error && <StateBlock icon="alert" title="Attendance history could not be loaded" detail={error} />}

    <div className="kpi-grid">
      <Kpi label="Present" value={String(totals.present)} change="Recorded present shifts" icon="check" tone="green" />
      <Kpi label="Late" value={String(totals.late)} change="Recorded late shifts" icon="clock" tone="amber" />
      <Kpi label="Absent" value={String(totals.absent)} change="Authorised absence records" icon="alert" tone="coral" />
      <Kpi label="Excused" value={String(totals.excused)} change="Recorded excused shifts" icon="calendar" tone="blue" />
    </div>

    <section className="card report-filters attendance-history-filters">
      <label>From date<input type="date" value={fromDate} max={throughDate || undefined} onChange={event => setFromDate(event.target.value)} /></label>
      <label>Through date<input type="date" value={throughDate} min={fromDate || undefined} onChange={event => setThroughDate(event.target.value)} /></label>
      <label>Status<select value={status} onChange={event => setStatus(event.target.value)}>
        <option value="all">All statuses</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option>
      </select></label>
      <span className="page-subtitle">Showing records from {dateLabel(fromDate)} to {dateLabel(throughDate)}.</span>
    </section>

    <section className="card">
      <div className="section-heading"><div><h3>Shift attendance records</h3><p>{loading ? "Loading your records…" : `${rows.length} records found · maximum 2,000 per query.`}</p></div><Badge tone={loading ? "neutral" : "success"}>{loading ? "Loading" : "Live records"}</Badge></div>
      {loading ? <StateBlock icon="clock" title="Loading attendance history" detail="Fetching your saved shift attendance records." /> :
        rows.length === 0 ? <StateBlock icon="calendar" title="No attendance records found" detail="There are no saved shift attendance records for this date range and status." /> :
        <div className="directory-list">
          {rows.map(row => {
            const shift = row.training_shifts?.name || "Assigned shift";
            return <article className="directory-row" key={row.id}>
              <div className="directory-row__main">
                <strong>{shift}</strong>
                <span>{dateLabel(row.attendance_date)}</span>
                <small>{row.check_in_at ? `Checked in at ${timeLabel(row.check_in_at)}` : "No check-in time recorded"} · {row.check_in_method?.replaceAll("_", " ") || "Method not recorded"}</small>
              </div>
              <Badge tone={statusTone(row.attendance_status)}>{row.attendance_status.charAt(0).toUpperCase() + row.attendance_status.slice(1)}</Badge>
            </article>;
          })}
        </div>}
    </section>
    <p className="page-subtitle">Only saved attendance records are shown. A missing record is not automatically treated as an absence.</p>
  </div>;
}
