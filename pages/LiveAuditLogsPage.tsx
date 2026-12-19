import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listAuditLogs, type AuditLogEntry } from "../src/services/auditLogService";

const PAGE_SIZE = 50;

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}
function humanize(value: string) {
  return value.replaceAll("_", " ").replaceAll(".", " · ").replace(/\b\w/g, letter => letter.toUpperCase());
}
function outcomeTone(value: string): "success" | "warning" | "danger" | "neutral" {
  if (value === "success") return "success";
  if (value === "failure" || value === "denied" || value === "error") return "danger";
  if (value === "pending") return "warning";
  return "neutral";
}

export default function LiveAuditLogsPage() {
  const [filters, setFilters] = useState({ search: "", fromDate: "", throughDate: "" });
  const [applied, setApplied] = useState({ search: "", fromDate: "", throughDate: "" });
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await listAuditLogs({
        search: applied.search,
        fromDate: applied.fromDate,
        throughDate: applied.throughDate,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      setRows(result);
    } catch (cause) {
      setRows([]);
      setError(cause instanceof Error ? cause.message : "Unable to load audit logs.");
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
          <span className="page-title">Audit Logs</span>
          <span className="page-subtitle">A read-only timeline of administrative and system activity recorded by OnTells Academy.</span>
        </div>
        <Action variant="secondary" icon="clock" disabled={loading} onClick={() => void load()}>
          {loading ? "Refreshing…" : "Refresh"}
        </Action>
      </div>

      <div className="status-banner">
        <Icon name="shield" />
        <div>
          <strong>Super Admin oversight · Read only</strong>
          <span>Only approved audit fields are shown. Event metadata and internal record identifiers are not exposed, and this page cannot edit or delete audit records.</span>
        </div>
        <Badge tone="success">Live records</Badge>
      </div>

      <form className="card attendance-audit-filters" onSubmit={applyFilters}>
        <label className="field attendance-audit-search">
          <span>Search actor, action, category or outcome</span>
          <input className="field__control" value={filters.search} onChange={event => setFilters(current => ({ ...current, search: event.target.value }))} placeholder="Search audit logs…" />
        </label>
        <label className="field">
          <span>From date</span>
          <input className="field__control" type="date" value={filters.fromDate} onChange={event => setFilters(current => ({ ...current, fromDate: event.target.value }))} />
        </label>
        <label className="field">
          <span>Through date</span>
          <input className="field__control" type="date" min={filters.fromDate || undefined} value={filters.throughDate} onChange={event => setFilters(current => ({ ...current, throughDate: event.target.value }))} />
        </label>
        <div className="attendance-audit-filter-actions">
          <button className="action action--primary" type="submit"><Icon name="search" size={17}/><span>Apply filters</span></button>
          <Action variant="secondary" disabled={loading} onClick={() => { setFilters({ search: "", fromDate: "", throughDate: "" }); setApplied({ search: "", fromDate: "", throughDate: "" }); setPage(0); }}>Clear filters</Action>
        </div>
      </form>

      {error && <div className="form-message error" role="alert">{error}</div>}

      <div className="attendance-audit-heading">
        <strong>Recorded activity</strong>
        <span>{loading ? "Loading records…" : range}</span>
      </div>

      {loading ? (
        <div className="card"><StateBlock icon="clock" title="Loading audit logs" detail="Retrieving authorised records from the OnTells database." /></div>
      ) : rows.length === 0 ? (
        <div className="card"><StateBlock icon="file" title={applied.search || applied.fromDate || applied.throughDate ? "No matching audit records" : "No audit records yet"} detail={error ? "The audit log could not be loaded." : applied.search || applied.fromDate || applied.throughDate ? "Try a different search term or date range." : "New administrative and system events will appear here. No sample records are displayed."} /></div>
      ) : (
        <div className="attendance-audit-list">
          {rows.map(row => (
            <article className="card attendance-audit-row" key={row.audit_id}>
              <div className="attendance-audit-primary">
                <div className="attendance-audit-student">
                  <strong>{humanize(row.action)}</strong>
                  <span>{humanize(row.entity_type)}</span>
                </div>
                <Badge tone={outcomeTone(row.outcome)}>{humanize(row.outcome)}</Badge>
              </div>
              <div className="attendance-audit-class">
                <strong>{row.actor_name}</strong>
                <span>{humanize(row.actor_role)} · {humanize(row.entity_type)}</span>
              </div>
              <div className="attendance-audit-actor">
                <span>Recorded</span>
                <time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time>
              </div>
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

      <div className="data-note"><Icon name="shield" size={15} />Audit history is read-only. Sensitive metadata is excluded from this workspace response.</div>
    </>
  );
}
