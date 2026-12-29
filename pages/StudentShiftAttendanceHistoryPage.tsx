import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import "./StudentShiftAttendanceHistoryPage.css";

type ShiftAttendanceRow = {
  id: string;
  shift_id: string;
  attendance_date: string;
  attendance_status: "present" | "late" | "absent" | "excused";
  check_in_at: string | null;
  check_in_method: string | null;
  shift_name: string;
};

type AttendanceRecord = Omit<ShiftAttendanceRow, "shift_name">;

const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
const timeLabel = (value: string | null) =>
  value ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date(value)) : "—";
const statusTone = (status: string) =>
  status === "present" ? "success" : status === "late" ? "warning" : status === "absent" ? "danger" : "neutral";
const readableError = (cause: unknown) => {
  if (cause && typeof cause === "object") {
    const issue = cause as { message?: string; details?: string; hint?: string; code?: string };
    if (issue.message) return issue.message;
  }
  return cause instanceof Error ? cause.message : "Something went wrong while loading your attendance. Please try again.";
};
const csvCell = (value: unknown) => '"' + String(value ?? "").replaceAll('"', '""') + '"';

function exportRows(rows: ShiftAttendanceRow[]) {
  const headers = ["Date", "Shift", "Status", "Check-in time", "Check-in method"];
  const data = rows.map(row => [
    row.attendance_date, row.shift_name, row.attendance_status,
    row.check_in_at ? timeLabel(row.check_in_at) : "", row.check_in_method?.replaceAll("_", " ") ?? ""
  ].map(csvCell).join(","));
  const blob = new Blob(["\uFEFF" + [headers.map(csvCell).join(","), ...data].join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "ntrack-my-attendance-history.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function StudentShiftAttendanceHistoryPage() {
  const [selectedDate, setSelectedDate] = useState("");
  const [rows, setRows] = useState<ShiftAttendanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Your session has expired. Please sign in again.");

      let query = supabase.from("shift_attendance_records")
        .select("id,shift_id,attendance_date,attendance_status,check_in_at,check_in_method")
        .eq("student_profile_id", auth.user.id)
        .order("attendance_date", { ascending: false })
        .order("check_in_at", { ascending: false })
        .limit(2000);

      if (selectedDate) query = query.eq("attendance_date", selectedDate);

      const { data, error: queryError } = await query;
      if (queryError) throw queryError;

      const records = (data ?? []) as AttendanceRecord[];
      const shiftIds = [...new Set(records.map(record => record.shift_id).filter(Boolean))];
      let shiftNames = new Map<string, string>();
      if (shiftIds.length) {
        const { data: shifts, error: shiftsError } = await supabase
          .from("training_shifts")
          .select("id,name")
          .in("id", shiftIds);
        if (shiftsError) throw shiftsError;
        shiftNames = new Map((shifts ?? []).map(shift => [shift.id, shift.name]));
      }

      setRows(records.map(record => ({
        ...record,
        shift_name: shiftNames.get(record.shift_id) || "Assigned shift"
      })));
    } catch (cause) {
      setError(readableError(cause));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, refreshKey]);

  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => ({
    present: rows.filter(row => row.attendance_status === "present").length,
    late: rows.filter(row => row.attendance_status === "late").length,
    absent: rows.filter(row => row.attendance_status === "absent").length,
    excused: rows.filter(row => row.attendance_status === "excused").length,
  }), [rows]);

  return <div className="live-workspace student-history">
    <header className="student-history__header">
      <div className="student-history__intro">
        <span className="page-title">My Attendance History</span>
        <span className="page-subtitle">See the attendance recorded for your assigned shifts.</span>
      </div>
      <div className="student-history__actions">
        <Action variant="secondary" icon="arrow" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}>Refresh</Action>
        <Action icon="download" onClick={() => exportRows(rows)} disabled={!rows.length || loading}>Export CSV</Action>
      </div>
    </header>

    {error && <StateBlock icon="alert" title="We couldn't load your attendance" detail="Please refresh the page. If the problem continues, contact your administrator." />}

    <section className="student-history__summary" aria-label="Attendance summary">
      <div className="student-history__summary-heading">
        <strong>Attendance summary</strong>
        <span>{rows.length} {rows.length === 1 ? "record" : "records"}</span>
      </div>
      <div className="student-history__summary-items">
        <div><span className="student-history__dot student-history__dot--present" /><strong>{totals.present}</strong><span>Present</span></div>
        <div><span className="student-history__dot student-history__dot--late" /><strong>{totals.late}</strong><span>Late</span></div>
        <div><span className="student-history__dot student-history__dot--absent" /><strong>{totals.absent}</strong><span>Absent</span></div>
        <div><span className="student-history__dot student-history__dot--excused" /><strong>{totals.excused}</strong><span>Excused</span></div>
      </div>
    </section>

    <details className="student-history__date-search">
      <summary>Find attendance on a specific date</summary>
      <div className="student-history__date-controls">
        <label htmlFor="student-history-date">Choose a date</label>
        <input id="student-history-date" type="date" value={selectedDate} onChange={event => setSelectedDate(event.target.value)} />
        {selectedDate && <button type="button" onClick={() => setSelectedDate("")}>Clear date</button>}
      </div>
    </details>

    <section className="card student-history__records">
      <div className="student-history__records-heading">
        <div><h3>Attendance records</h3><p>{selectedDate ? `Showing records for ${dateLabel(selectedDate)}.` : "Your most recent attendance appears first."}</p></div>
        {!loading && !error && <Badge tone="success">Updated</Badge>}
      </div>
      {loading ? <StateBlock icon="clock" title="Loading attendance" detail="Your attendance records are being retrieved." /> :
        error ? null :
        rows.length === 0 ? <StateBlock icon="calendar" title={selectedDate ? "No records for this date" : "No attendance records yet"} detail={selectedDate ? "Try another date or clear the date search to see your full history." : "Your recorded shift attendance will appear here after your first check-in."} /> :
        <div className="student-history__list">
          {rows.map(row => (
            <article className="student-history__record" key={row.id}>
              <div className="student-history__record-main">
                <strong>{row.shift_name}</strong>
                <span>{dateLabel(row.attendance_date)}</span>
                <small>{row.check_in_at ? `Checked in at ${timeLabel(row.check_in_at)}` : "No check-in time recorded"}{row.check_in_method ? ` · ${row.check_in_method.replaceAll("_", " ")}` : ""}</small>
              </div>
              <Badge tone={statusTone(row.attendance_status)}>{row.attendance_status.charAt(0).toUpperCase() + row.attendance_status.slice(1)}</Badge>
            </article>
          ))}
        </div>}
    </section>
  </div>;
}
