import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import {
  listAttendanceAuditHistory,
  type AttendanceAuditEntry,
} from "../src/services/attendanceAuditService";

const PAGE_SIZE = 50;

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" })
    .format(new Date(value + "T12:00:00"));
}
function humanize(value: string) {
  return value.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}
function statusTone(value: string | null): "success" | "warning" | "danger" | "neutral" {
  if (value === "present") return "success";
  if (value === "late") return "warning";
  if (value === "absent") return "danger";
  if (value === "excused") return "neutral";
  return "neutral";
}
function exportCsv(rows: AttendanceAuditEntry[]) {
  const columns = [
    "Timestamp", "Student", "Student ID", "Course", "Section", "Class date",
    "Action", "Method", "Previous status", "New status", "Actor", "Actor role", "Reason",
  ];
  const values = rows.map(row => [
    row.created_at, row.student_name, row.student_number ?? "", row.course_code + " · " + row.course_title,
    row.section_name, row.session_date, row.action, row.method ?? "", row.previous_status ?? "",
    row.new_status ?? "", row.actor_name, row.actor_role, row.reason ?? "",
  ]);
  const csv = [columns, ...values].map(line =>
    line.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")
  ).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "ontells-attendance-audit-current-page.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function LiveAttendanceAuditPage() {
  const [filters, setFilters] = useState({ search: "", fromDate: "", throughDate: "" });
  const [applied, setApplied] = useState({ search: "", fromDate: "", throughDate: "" });
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AttendanceAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listAttendanceAuditHistory({
        search: applied.search,
        fromDate: applied.fromDate,
        throughDate: applied.throughDate,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setRows(result);
    } catch (cause) {
      setRows([]);
      setError(cause instanceof Error ? cause.message : "Unable to load attendance audit history.");
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => { void load(); }, [load]);

  const totalCount = rows[0]?.total_count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const range = useMemo(() => {
    if (!totalCount) return "0 records";
    return `${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + rows.length} of ${totalCount}`;
  }, [page, rows.length, totalCount]);

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (filters.fromDate && filters.throughDate && filters.fromDate > filters.throughDate) {
      setError("The start date must be on or before the end date.");
      return;
    }
    setPage(0);
    setApplied({ ...filters });
  };

  return (
    <>
      <div className="hero-row">
        <div>
          <span className="page-title">Attendance Audit History</span>
          <span className="page-subtitle">A read-only record of attendance markings, check-outs, corrections and finalisation across the institution.</span>
        </div>
        <Action variant="secondary" icon="clock" disabled={loading} onClick={() => void load()}>
          {loading ? "Refreshing…" : "Refresh"}
        </Action>
      </div>

      <div className="status-banner">
        <Icon name="shield" />
        <div>
          <strong>Institution-wide, read-only oversight</strong>
          <span>Each event is read from the existing append-only attendance audit log. This page does not edit or delete audit records.</span>
        </div>
        <Badge tone="success">Super Admin</Badge>
      </div>

      <form className="card attendance-audit-filters" onSubmit={applyFilters}>
        <label className="field attendance-audit-search">
          <span>Search student, ID, staff, course or action</span>
          <input className="field__control" value={filters.search} onChange={event => setFilters(current => ({ ...current, search: event.target.value }))} placeholder="Search attendance history…" />
        </label>
        <label className="field">
          <span>From date</span>
          <input className="field__control" type="date" value={filters.fromDate} onChange={event => setFilters(current => ({ ...current, fromDate: event.target.value }))} />
        </label>
        <label className="field">
          <span>Through date</span>
          <input className="field__control" type="date" value={filters.throughDate} min={filters.fromDate || undefined} onChange={event => setFilters(current => ({ ...current, throughDate: event.target.value }))} />
        </label>
        <div className="attendance-audit-filter-actions">
          <button className="action action--primary" type="submit"><Icon name="search" size={17}/><span>Apply filters</span></button>
          <Action variant="secondary" disabled={loading || rows.length === 0} icon="download" onClick={() => exportCsv(rows)}>Export current page</Action>
        </div>
      </form>

      {error && <div className="form-message error" role="alert">{error}</div>}

      <div className="attendance-audit-heading">
        <strong>Recorded attendance events</strong>
        <span>{loading ? "Loading records…" : range}</span>
      </div>

      {loading ? (
        <div className="card"><StateBlock icon="clock" title="Loading audit history" detail="Retrieving verified attendance events from Supabase." /></div>
      ) : rows.length === 0 ? (
        <div className="card">
          <StateBlock
            icon="file"
            title={applied.search || applied.fromDate || applied.throughDate ? "No matching audit events" : "No attendance audit events yet"}
            detail={applied.search || applied.fromDate || applied.throughDate ? "Try changing the search term or date range." : "Attendance events will appear here after staff mark students present, late, absent or excused, or when sessions are checked out, corrected or finalised. No sample records are being displayed."}
          />
        </div>
      ) : (
        <div className="attendance-audit-list">
          {rows.map(row => (
            <article className="card attendance-audit-row" key={row.audit_id}>
              <div className="attendance-audit-primary">
                <div className="attendance-audit-student">
                  <strong>{row.student_name}</strong>
                  <span>{row.student_number || "Student ID unavailable"}</span>
                </div>
                <Badge tone={row.action === "status_corrected" ? "warning" : row.action === "finalized" ? "success" : "neutral"}>{humanize(row.action)}</Badge>
              </div>
              <div className="attendance-audit-class">
                <strong>{row.course_code} · {row.course_title}</strong>
                <span>{row.section_name} · Class date: {formatDate(row.session_date)}</span>
              </div>
              <div className="attendance-audit-actor">
                <span>Recorded by</span>
                <strong>{row.actor_name}</strong>
                <small>{humanize(row.actor_role)}{row.method ? " · " + humanize(row.method) : ""}</small>
                <time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time>
              </div>
              <div className="attendance-audit-change">
                <span>Status change</span>
                <div>
                  {row.previous_status ? <Badge tone={statusTone(row.previous_status)}>{humanize(row.previous_status)}</Badge> : <Badge tone="neutral">No previous record</Badge>}
                  <Icon name="arrow" size={14} />
                  <Badge tone={statusTone(row.new_status)}>{row.new_status ? humanize(row.new_status) : "—"}</Badge>
                </div>
              </div>
              {row.reason && <div className="attendance-audit-reason"><span>Reason</span><p>{row.reason}</p></div>}
            </article>
          ))}
        </div>
      )}

      {!loading && totalCount > PAGE_SIZE && (
        <div className="attendance-audit-pagination">
          <span>{range}</span>
          <div>
            <Action variant="secondary" compact disabled={page === 0} onClick={() => setPage(current => Math.max(0, current - 1))}>Previous</Action>
            <span>Page {page + 1} of {totalPages}</span>
            <Action variant="secondary" compact disabled={page + 1 >= totalPages} onClick={() => setPage(current => current + 1)}>Next</Action>
          </div>
        </div>
      )}

      <div className="data-note"><Icon name="shield" size={15} />Attendance audit records are append-only. Corrections remain visible with their previous status, new status, reason, actor and timestamp.</div>
    </>
  );
}
