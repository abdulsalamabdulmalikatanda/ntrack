import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock, toneFor } from "../components/ui";
import { issueSessionCheckInQr, type SessionCheckInQr } from "../src/services/sessionCheckInQrService";
import {
  cancelClassSession,
  finalizeClassSessionAttendance,
  listClassSessionWorkspace,
  type ClassSessionRecord,
  type ClassSessionStatus,
} from "../src/services/classSessionService";

type Props = {
  role: "Admin" | "Super Admin" | "Instructor";
  notify: (message: string) => void;
};

const statusLabel: Record<ClassSessionStatus, string> = {
  scheduled: "Scheduled",
  open: "Open",
  closed: "Closed",
  finalized: "Finalised",
  cancelled: "Cancelled",
};

function formatDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeZone: timezone,
  }).format(new Date(value + "T12:00:00"));
}

function formatTime(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en-NG", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(value));
}

function formatDateTime(value: string | null, timezone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-NG", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: timezone,
  }).format(new Date(value));
}

export default function LiveClassSessionsPage({ role, notify }: Props) {
  const [sessions, setSessions] = useState<ClassSessionRecord[]>([]);
  const [timezone, setTimezone] = useState("UTC");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [selectedId, setSelectedId] = useState("");
  const [cancelTarget, setCancelTarget] = useState<ClassSessionRecord | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [finalizeBusy, setFinalizeBusy] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [sessionQr, setSessionQr] = useState<{ sessionId: string; data: SessionCheckInQr } | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const workspace = await listClassSessionWorkspace();
      setSessions(workspace.sessions);
      setTimezone(workspace.timezone);
      setSelectedId(current => workspace.sessions.some(item => item.session_id === current)
        ? current
        : workspace.sessions[0]?.session_id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load class sessions.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return sessions.filter(session => {
      const matchesStatus = statusFilter === "All statuses" || statusLabel[session.status] === statusFilter;
      const matchesQuery = !term || [
        session.course_code,
        session.course_title,
        session.section_code,
        session.section_name,
        session.timetable_title,
        session.instructor_name ?? "",
        session.session_date,
      ].join(" ").toLowerCase().includes(term);
      return matchesStatus && matchesQuery;
    });
  }, [sessions, query, statusFilter]);

  const selected = visible.find(session => session.session_id === selectedId) ?? visible[0] ?? null;
  const scheduled = sessions.filter(item => item.status === "scheduled").length;
  const openCount = sessions.filter(item => item.status === "open").length;
  const closedCount = sessions.filter(item => item.status === "closed").length;
  const finalized = sessions.filter(item => item.attendance_finalized_at !== null).length;

  const handleCancel = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setCancelBusy(true);
    try {
      await cancelClassSession(cancelTarget.session_id, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason("");
      await load(true);
      notify("Class session cancelled. Its active session QR tokens were revoked and the action was recorded in Audit Logs.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Unable to cancel this class session.");
    } finally {
      setCancelBusy(false);
    }
  };

  const handleIssueQr = async () => {
    if (!selected || selected.status !== "open") return;
    setQrBusy(true);
    try {
      const data = await issueSessionCheckInQr(selected.session_id);
      setSessionQr({ sessionId: selected.session_id, data });
      notify("A new session QR is ready. Any previous QR for this session has been revoked.");
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Unable to generate a session QR.");
    } finally { setQrBusy(false); }
  };

  const openQrForPrinting = () => {
    if (!sessionQr || !selected || sessionQr.sessionId !== selected.session_id) return;
    const dataUrl = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(sessionQr.data.svg)));
    window.open(dataUrl, "_blank", "noopener,noreferrer");
  };

  const handleFinalize = async () => {
    if (!selected) return;
    setFinalizeBusy(true);
    try {
      const updated = await finalizeClassSessionAttendance(selected.session_id);
      await load(true);
      notify(`Attendance finalisation completed. ${updated} attendance record(s) were updated.`);
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Unable to finalise attendance for this session.");
    } finally {
      setFinalizeBusy(false);
    }
  };

  return (
    <>
      <div className="hero-row">
        <div>
          <span className="page-title">Class Sessions</span>
          <span className="page-subtitle">Monitor timetable-generated sessions, review attendance totals and manage session closeout.</span>
        </div>
        <Action variant="secondary" icon="clock" disabled={refreshing} onClick={() => void load(true)}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Action>
      </div>

      <div className="status-banner">
        <Icon name="calendar" />
        <div>
          <strong>Timetable-controlled sessions</strong>
          <span>Sessions are generated from published timetables. The system opens and closes them on schedule; use Timetable to change a class schedule. Cancelled sessions are excluded from attendance finalisation.</span>
        </div>
        <Badge tone="success">{role} access</Badge>
      </div>

      <div className="kpi-grid">
        <Kpi label="Sessions listed" value={String(sessions.length)} change="Generated from published timetables" icon="calendar" tone="blue" />
        <Kpi label="Scheduled" value={String(scheduled)} change="Waiting for start time" icon="clock" tone="amber" />
        <Kpi label="Open now" value={String(openCount)} change="Check-in window active" icon="scan" tone="green" />
        <Kpi label="Closed" value={String(closedCount)} change={String(finalized) + " attendance finalised"} icon="check" tone="coral" />
      </div>

      <div className="toolbar card session-toolbar">
        <label className="field session-search">
          <span>Search sessions</span>
          <input className="field__control" value={query} onChange={event => setQuery(event.target.value)} placeholder="Course, Section, instructor or date" />
        </label>
        <SelectControl label="Session status" options={["All statuses", "Scheduled", "Open", "Closed", "Finalised", "Cancelled"]} value={statusFilter} onChange={setStatusFilter} />
        <Action variant="secondary" icon="download" onClick={() => {
          const rows = [
            ["Session date", "Course", "Section", "Instructor", "Start", "End", "Enrolled", "Present", "Late", "Absent", "Status"],
            ...visible.map(item => [
              item.session_date, item.course_code + " " + item.course_title, item.section_name,
              item.instructor_name ?? "", item.starts_at, item.ends_at, String(item.enrolled_count),
              String(item.present_count), String(item.late_count), String(item.absent_count), statusLabel[item.status],
            ]),
          ];
          const csv = rows.map(row => row.map(value => "\"" + value.replaceAll("\"", "\"\"") + "\"").join(",")).join("\n");
          const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = "ontells-class-sessions.csv";
          anchor.click();
          URL.revokeObjectURL(url);
        }}>
          Export CSV
        </Action>
      </div>

      {error && <div className="form-message error">{error}</div>}
      {loading ? <StateBlock icon="clock" title="Loading class sessions" detail="Retrieving timetable-generated sessions and attendance totals." /> :
        sessions.length === 0 ? <StateBlock icon="calendar" title="No class sessions yet" detail="Publish a timetable for an active Section. Its class sessions will appear here automatically." /> :
        <div className="session-management-grid live-session-grid">
          <div className="card directory-card live-session-list">
            <SectionTitle title="Session list" subtitle={visible.length + " session(s) match the current view."} />
            {visible.length === 0 ? <StateBlock icon="search" title="No matching sessions" detail="Change the search term or status filter." /> :
              visible.map(session => (
                <button
                  type="button"
                  className={`session-manage-row ${selected?.session_id === session.session_id ? "selected" : ""}`}
                  key={session.session_id}
                  onClick={() => setSelectedId(session.session_id)}
                >
                  <span className="session-manage-copy">
                    <strong>{session.course_code} · {session.course_title}</strong>
                    <span>{session.section_name} · {formatDate(session.session_date, timezone)} · {formatTime(session.starts_at, timezone)}–{formatTime(session.ends_at, timezone)}</span>
                    <small>{session.timetable_title} · {session.instructor_name || "Instructor not assigned"}</small>
                  </span>
                  <Badge tone={toneFor(statusLabel[session.status])}>{statusLabel[session.status]}</Badge>
                </button>
              ))
            }
          </div>

          {selected ? <div className="card session-detail-card">
            <SectionTitle title="Session details" subtitle={selected.session_id} />
            <div className="session-detail-course">
              <strong>{selected.course_code} · {selected.course_title}</strong>
              <span>{selected.section_name} ({selected.section_code}) · {selected.timetable_title}</span>
              <Badge tone={toneFor(statusLabel[selected.status])}>{statusLabel[selected.status]}</Badge>
            </div>
            <div className="session-detail-stats session-detail-stats--five">
              <div><strong>{selected.enrolled_count}</strong><span>Enrolled</span></div>
              <div><strong>{selected.present_count}</strong><span>Present</span></div>
              <div><strong>{selected.late_count}</strong><span>Late</span></div>
              <div><strong>{selected.absent_count}</strong><span>Absent</span></div>
              <div><strong>{selected.excused_count}</strong><span>Excused</span></div>
            </div>
            <div className="session-detail-meta">
              <div><span>Instructor</span><strong>{selected.instructor_name || "Not assigned"}</strong></div>
              <div><span>Date</span><strong>{formatDate(selected.session_date, timezone)}</strong></div>
              <div><span>Time</span><strong>{formatTime(selected.starts_at, timezone)}–{formatTime(selected.ends_at, timezone)}</strong></div>
              <div><span>Delivery</span><strong>{selected.delivery_mode.replace("_", " ")}</strong></div>
              <div><span>Venue / room</span><strong>{selected.room || "Not applicable"}</strong></div>
              {selected.meeting_url && <div><span>Meeting link</span><strong className="session-meeting-link">{selected.meeting_url}</strong></div>}
              <div><span>Closeout due</span><strong>{formatDateTime(selected.closeout_due_at, timezone)}</strong></div>
              <div><span>Attendance finalised</span><strong>{formatDateTime(selected.attendance_finalized_at, timezone)}</strong></div>
            </div>
            {selected.cancellation_reason && <div className="form-message info">Cancellation reason: {selected.cancellation_reason}</div>}
            {selected.status === "open" && (
              <div className="card" style={{ marginTop: 18, padding: 16 }}>
                <SectionTitle title="Session QR check-in" subtitle="Generate a temporary QR for this open class. Generating a replacement revokes the previous QR." />
                <div className="session-actions">
                  <Action disabled={qrBusy} onClick={() => void handleIssueQr()}>{qrBusy ? "Generating…" : sessionQr?.sessionId === selected.session_id ? "Refresh session QR" : "Generate session QR"}</Action>
                  {sessionQr?.sessionId === selected.session_id && <Action variant="secondary" icon="download" onClick={openQrForPrinting}>Open QR to print</Action>}
                </div>
                {sessionQr?.sessionId === selected.session_id && <div style={{ display: "flex", gap: 18, alignItems: "center", flexWrap: "wrap", marginTop: 14 }}>
                  <img alt="Temporary class session attendance QR" src={"data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(sessionQr.data.svg)))} style={{ width: 190, height: 190, background: "#fff", padding: 8, border: "1px solid #e5e7eb", borderRadius: 8 }} />
                  <div><Badge tone="success">QR ready</Badge><p className="page-subtitle">Expires: {formatDateTime(sessionQr.data.expires_at, timezone)}</p><p className="page-subtitle">Only approved students actively enrolled in this Section can check in.</p></div>
                </div>}
              </div>
            )}
            <div className="session-actions">
              {(selected.status === "closed" || selected.status === "finalized") && !selected.attendance_finalized_at && (
                <Action disabled={finalizeBusy} onClick={() => void handleFinalize()}>
                  {finalizeBusy ? "Finalising…" : "Finalise attendance"}
                </Action>
              )}
              {["scheduled", "open", "closed"].includes(selected.status) && !selected.attendance_finalized_at && (
                <Action variant="danger" disabled={cancelBusy} onClick={() => { setCancelTarget(selected); setCancelReason(""); }}>
                  Cancel session
                </Action>
              )}
              {selected.attendance_finalized_at && <Badge tone="success">Attendance finalised</Badge>}
              {selected.status === "cancelled" && <Badge tone="danger">Session cancelled</Badge>}
            </div>
            <div className="data-note"><Icon name="shield" size={15} />Opening and closing are system-managed. Finalising attendance creates absent records for eligible enrolments who have no attendance record; cancellation requires a reason and is audited.</div>
          </div> : null}
        </div>
      }

      {cancelTarget && <div className="modal-backdrop" role="presentation">
        <div className="modal correction-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-session-title">
          <SectionTitle title="Cancel class session" subtitle={cancelTarget.course_code + " · " + cancelTarget.section_name} />
          <p className="page-subtitle">This prevents further check-in, revokes active session QR tokens and records the reason in Audit Logs. Existing attendance records are preserved.</p>
          <label className="field">
            <span>Reason for cancellation</span>
            <textarea className="correction-reason" value={cancelReason} onChange={event => setCancelReason(event.target.value)} maxLength={1000} placeholder="Explain why this session is being cancelled." />
          </label>
          <div className="modal__actions">
            <Action variant="secondary" disabled={cancelBusy} onClick={() => setCancelTarget(null)}>Keep session</Action>
            <Action variant="danger" disabled={cancelBusy || !cancelReason.trim()} onClick={() => void handleCancel()}>
              {cancelBusy ? "Cancelling…" : "Confirm cancellation"}
            </Action>
          </div>
        </div>
      </div>}
    </>
  );
}
