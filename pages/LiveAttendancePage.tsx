import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { Action, Badge, Icon, Kpi, StateBlock, toneFor } from "../components/ui";
import {
  listAttendanceRoster,
  listAttendanceSessions,
  recordManualAttendance,
  staffCheckInWithStudentQr,
  type AttendanceRosterRow,
  type AttendanceSessionOption,
} from "../src/services/attendanceService";

type Props = { role: "Admin" | "Super Admin" | "Instructor"; notify: (message: string) => void };
type MarkStatus = "present" | "late" | "absent" | "excused";
type AttendanceNotice = { kind: "success" | "info" | "error"; title: string; student: string; status: string; detail: string };
const labels: Record<MarkStatus, string> = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
}
function formatTime(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-NG", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)) : "—";
}

export default function LiveAttendancePage({ role, notify }: Props) {
  const [sessions, setSessions] = useState<AttendanceSessionOption[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [roster, setRoster] = useState<AttendanceRosterRow[]>([]);
  const [statuses, setStatuses] = useState<Record<string, MarkStatus>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const [scannerBusy, setScannerBusy] = useState(false);
  const [manualQrToken, setManualQrToken] = useState("");
  const [attendanceNotice, setAttendanceNotice] = useState<AttendanceNotice | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const rows = await listAttendanceSessions();
      const prioritised = [...rows].sort((a, b) =>
        Number(b.status === "open") - Number(a.status === "open") ||
        new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime()
      );
      setSessions(prioritised);
      setSelectedId(current => {
        const currentRow = prioritised.find(row => row.session_id === current);
        if (currentRow?.status === "open") return current;
        return prioritised.find(row => row.status === "open")?.session_id
          ?? (currentRow ? current : prioritised[0]?.session_id ?? "");
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load attendance sessions.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadRoster = useCallback(async (sessionId: string): Promise<AttendanceRosterRow[]> => {
    if (!sessionId) { setRoster([]); return []; }
    setRosterLoading(true);
    setError("");
    try {
      const rows = await listAttendanceRoster(sessionId);
      setRoster(rows);
      setStatuses(Object.fromEntries(rows.map(row => [row.student_profile_id, row.attendance_status ?? "present"])));
      setReasons({});
      return rows;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the enrolled student roster.");
      setRoster([]);
      return [];
    } finally {
      setRosterLoading(false);
    }
  }, []);

  useEffect(() => { void loadSessions(); }, [loadSessions]);
  useEffect(() => { void loadRoster(selectedId); }, [selectedId, loadRoster]);

  const selected = sessions.find(item => item.session_id === selectedId) ?? null;

  const handleQrToken = useCallback(async (rawValue: string) => {
    const token = rawValue.trim();
    const parts = token.split("|");
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (
      parts.length !== 4 ||
      parts[0] !== "NTID1" ||
      !uuidPattern.test(parts[1]) ||
      !uuidPattern.test(parts[2]) ||
      !/^[0-9a-f]{64}$/i.test(parts[3])
    ) {
      setScannerError("This QR code is not a valid N-Tels student identity credential.");
      return;
    }
    if (!selected || selected.status !== "open") {
      setScannerError("Choose an open class session before scanning a student ID.");
      return;
    }

    setScannerBusy(true);
    setScannerError("");
    try {
      await staffCheckInWithStudentQr({
        sessionId: selected.session_id,
        studentProfileId: parts[1],
        qrToken: token,
      });
      const refreshed = await loadRoster(selected.session_id);
      const student = refreshed.find(row => row.student_profile_id === parts[1]);
      setManualQrToken("");
      setScannerOpen(false);
      setAttendanceNotice({
        kind: "success",
        title: "Attendance marked successfully",
        student: student?.full_name ?? "Student verified",
        status: "Present",
        detail: selected.course_title + " · " + selected.section_name + " · " + formatDate(selected.session_date) + ". Recorded using the student ID QR.",
      });
      notify((student?.full_name ?? "Student") + " marked Present.");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to verify this student QR.";
      if (/already been recorded|already marked|duplicate key/i.test(message)) {
        const refreshed = await loadRoster(selected.session_id);
        const student = refreshed.find(row => row.student_profile_id === parts[1]);
        setScannerOpen(false);
        setAttendanceNotice({
          kind: "info",
          title: "This student was already marked",
          student: student?.full_name ?? "Student",
          status: labels[student?.attendance_status ?? "present"],
          detail: (student?.full_name ?? "This student") + " is already marked " + labels[student?.attendance_status ?? "present"] + " for " + selected.course_title + " · " + selected.section_name + " · " + formatDate(selected.session_date) + ". " + (student?.recorded_by_name ? "Originally recorded by " + student.recorded_by_name + (student.recorded_by_role ? " (" + student.recorded_by_role.replace("_", " ") + ")" : "") + ". " : "") + "The existing record was kept; no duplicate was created.",
        });
      } else {
        setScannerError(message);
      }
    } finally {
      setScannerBusy(false);
    }
  }, [selected, loadRoster, notify]);

  useEffect(() => {
    if (!scannerOpen) return;
    let cancelled = false;
    let animationFrame = 0;
    let stream: MediaStream | null = null;
    let lastScanAt = 0;
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    type DetectedCode = { rawValue: string };
    type Detector = { detect: (source: HTMLVideoElement) => Promise<DetectedCode[]> };
    type DetectorConstructor = new (options: { formats: string[] }) => Detector;
    const BarcodeDetectorCtor = (window as unknown as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector;
    let detector: Detector | null = null;

    if (BarcodeDetectorCtor) {
      try {
        detector = new BarcodeDetectorCtor({ formats: ["qr_code"] });
      } catch {
        // Use the bundled JavaScript decoder when the native detector cannot initialise.
      }
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError("Camera access is unavailable. Open the app over HTTPS and allow camera permission.");
      return () => { cancelled = true; };
    }
    setScannerError("");

    const startCamera = async () => {
      try {
        // Request camera permission regardless of native BarcodeDetector support.
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (cancelled) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        if (!video) {
          setScannerError("The camera preview could not be opened.");
          return;
        }
        video.srcObject = stream;
        await video.play();

        const scanFrame = async () => {
          if (cancelled || !video) return;
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0 && video.videoHeight > 0) {
            const now = window.performance.now();
            if (now - lastScanAt >= 180) {
              lastScanAt = now;
              try {
                let value = "";
                if (detector) {
                  const codes = await detector.detect(video);
                  value = codes.find(code => code.rawValue)?.rawValue ?? "";
                } else if (context) {
                  canvas.width = video.videoWidth;
                  canvas.height = video.videoHeight;
                  context.drawImage(video, 0, 0, canvas.width, canvas.height);
                  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
                  value = jsQR(frame.data, frame.width, frame.height, { inversionAttempts: "attemptBoth" })?.data ?? "";
                }
                if (value) {
                  // Pause frame scanning while the server verifies this QR.
                  // If it is invalid or rejected, the camera loop resumes so
                  // the instructor can scan another student's ID without reopening it.
                  await handleQrToken(value);
                }
              } catch {
                // Ignore a frame decode failure and continue scanning.
              }
            }
          }
          if (!cancelled) {
            animationFrame = window.requestAnimationFrame(() => { void scanFrame(); });
          }
        };
        animationFrame = window.requestAnimationFrame(() => { void scanFrame(); });
      } catch (cause) {
        setScannerError(cause instanceof Error ? cause.message : "Unable to access the camera. Check browser camera permission.");
      }
    };
    void startCamera();

    return () => {
      cancelled = true;
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
      stream?.getTracks().forEach(track => track.stop());
      if (video) video.srcObject = null;
    };
  }, [scannerOpen, handleQrToken]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return roster.filter(row => !term || [row.full_name, row.student_number].join(" ").toLowerCase().includes(term));
  }, [roster, query]);

  const counts = useMemo(() => ({
    present: roster.filter(row => row.attendance_status === "present").length,
    late: roster.filter(row => row.attendance_status === "late").length,
    absent: roster.filter(row => row.attendance_status === "absent").length,
    excused: roster.filter(row => row.attendance_status === "excused").length,
    pending: roster.filter(row => !row.attendance_status).length,
  }), [roster]);

  const saveMark = async (row: AttendanceRosterRow, requestedStatus?: MarkStatus) => {
    if (!selected) return;
    const status = requestedStatus ?? statuses[row.student_profile_id] ?? "present";
    const existing = Boolean(row.attendance_record_id);
    const reason = reasons[row.student_profile_id]?.trim() ?? "";
    if (existing && !reason) {
      notify("Provide a reason before changing an existing attendance record.");
      return;
    }
    setBusyId(row.student_profile_id);
    try {
      await recordManualAttendance({
        sessionId: selected.session_id,
        studentProfileId: row.student_profile_id,
        status,
        reason: existing ? reason : undefined,
      });
      await loadRoster(selected.session_id);
      setAttendanceNotice({
        kind: "success",
        title: existing ? "Attendance correction saved" : "Attendance marked successfully",
        student: row.full_name,
        status: labels[status],
        detail: selected.course_title + " · " + selected.section_name + " · " + formatDate(selected.session_date) + ". " + (existing ? "The correction was added to the audit history." : "Recorded manually by staff."),
      });
      notify(row.full_name + ": " + labels[status] + ".");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Please check the selected class and try again.";
      const refreshed = await loadRoster(selected.session_id);
      const current = refreshed.find(item => item.student_profile_id === row.student_profile_id);
      if (current?.attendance_record_id && /reason when changing|already been recorded|already marked|duplicate key/i.test(message)) {
        setAttendanceNotice({
          kind: "info",
          title: "This student was already marked",
          student: current.full_name,
          status: labels[current.attendance_status ?? "present"],
          detail: current.full_name + " is already marked " + labels[current.attendance_status ?? "present"] + " for " + selected.course_title + " · " + selected.section_name + " · " + formatDate(selected.session_date) + ". " + (current.recorded_by_name ? "Originally recorded by " + current.recorded_by_name + (current.recorded_by_role ? " (" + current.recorded_by_role.replace("_", " ") + ")" : "") + ". " : "") + "No new attendance record was created. Use the separate correction controls and provide a reason only if a correction is intended.",
        });
      } else {
        setAttendanceNotice({
          kind: "error",
          title: "Attendance could not be saved",
          student: row.full_name,
          status: labels[status],
          detail: message,
        });
      }
    } finally {
      setBusyId("");
    }
  };

  const sessionOptions = sessions.map(item => ({
    value: item.session_id,
    label: `${item.course_code} · ${item.section_name} · ${formatDate(item.session_date)} · ${item.status}`,
  }));

  return (
    <>
      <div className="hero-row">
        <div>
          <span className="page-title">{role === "Instructor" ? "My Class Attendance" : "Attendance Management"}</span>
          <span className="page-subtitle">Your active class is selected automatically. Scan student IDs or mark the class roster manually.</span>
        </div>
        <Action variant="secondary" icon="clock" disabled={loading} onClick={() => void loadSessions()}>
          {loading ? "Refreshing…" : "Refresh"}
        </Action>
      </div>

      <div className="status-banner">
        <Icon name="shield" />
        <div>
          <strong>Attendance is linked to published timetable sessions</strong>
          <span>Only actively enrolled and approved students appear. Staff actions are permission-checked by Supabase and recorded in the attendance audit history.</span>
        </div>
        <Badge tone="success">{role} access</Badge>
      </div>

      <div className="kpi-grid attendance-kpi-grid">
        <Kpi label="Enrolled students" value={String(roster.length)} change="Active approved enrolments" icon="users" tone="blue" />
        <Kpi label="Present" value={String(counts.present)} change="Marked present" icon="check" tone="green" />
        <Kpi label="Late" value={String(counts.late)} change="Marked late" icon="clock" tone="amber" />
        <Kpi label="Absent / excused" value={String(counts.absent + counts.excused)} change="Combined totals" icon="file" tone="coral" />
      </div>

      <div className="card attendance-workspace">
        <div className="attendance-session-picker">
          <label className="field">
            <span>{role === "Instructor" ? "Current / assigned class" : "Class session"}</span>
            <select className="field__control" value={selectedId} onChange={event => { setSelectedId(event.target.value); setScannerOpen(false); }} disabled={loading || sessions.length === 0}>
              <option value="">Choose a class session</option>
              {sessionOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          {selected && <div className="attendance-session-summary">
            <strong>{selected.course_title} · {selected.section_name}</strong>
            <span>{formatDate(selected.session_date)} · {formatTime(selected.starts_at)}–{formatTime(selected.ends_at)} · {selected.instructor_name || "Instructor not assigned"}</span>
            <Badge tone={toneFor(selected.status)}>{selected.status.replace("_", " ")}</Badge>
            {selected.attendance_finalized_at && <Badge tone="warning">Finalised</Badge>}
          </div>}
        </div>

        {error && <div className="form-message error">{error}</div>}
        {selected && !["open", "closed", "finalized"].includes(selected.status) && <div className="form-message info">Attendance entry is available when this class session opens. Scheduled and cancelled sessions cannot accept attendance.</div>}
        {selected?.attendance_finalized_at && role !== "Super Admin" && <div className="form-message info"><strong>This class attendance is finalised.</strong> New manual marks and changes are locked for Admins and Instructors. Only Super Admin can make an audited override. Choose another currently open class to take attendance.</div>}
        {loading ? <StateBlock icon="clock" title="Loading attendance sessions" detail="Retrieving sessions from the live timetable." /> :
          sessions.length === 0 ? <StateBlock icon="calendar" title="No class sessions available" detail="Publish a timetable and wait for its class sessions to be generated." /> :
          !selected ? <StateBlock icon="calendar" title="Select a session" detail="Choose a class session to view its enrolled students." /> :
          rosterLoading ? <StateBlock icon="clock" title="Loading student roster" detail="Checking active enrolments for this session." /> :
          roster.length === 0 ? <StateBlock icon="users" title="No active enrolled students" detail="Students appear here after they are approved and actively enrolled in this Section." /> :
          <>
            <div className="toolbar attendance-toolbar">
              <label className="field attendance-search">
                <span>Manual lookup — student name or ID</span>
                <input className="field__control" value={query} onChange={event => setQuery(event.target.value)} placeholder="Enter student name or student ID" />
                <small className="attendance-manual-help">Type a student ID such as ONT-26-005. The matching enrolled student appears below with direct attendance buttons.</small>
              </label>
              <span className="attendance-roster-count">Showing {visible.length} of {roster.length} enrolled · {roster.filter(row => Boolean(row.attendance_record_id)).length} marked</span>
              <Action compact icon="scan" disabled={selected.status !== "open" || scannerBusy} onClick={() => { setScannerError(""); setScannerOpen(true); }}>Scan student ID</Action>
            </div>
            {scannerOpen && <section className="attendance-qr-scanner">
              <div className="attendance-qr-scanner__header">
                <div><strong>Scan student digital ID</strong><span>The camera will open and read the student's N-Tels ID QR. Works with native browser scanning or the built-in fallback decoder.</span></div>
                <Action compact variant="secondary" disabled={scannerBusy} onClick={() => setScannerOpen(false)}>Close</Action>
              </div>
              <video ref={videoRef} className="attendance-qr-scanner__video" autoPlay muted playsInline />
              {scannerError && <div className="form-message info">{scannerError}</div>}
              <div className="attendance-qr-scanner__manual">
                <label className="field">
                  <span>QR payload fallback</span>
                  <input className="field__control" value={manualQrToken} onChange={event => setManualQrToken(event.target.value)} placeholder="Paste a decoded N-Tels QR payload" autoComplete="off" />
                </label>
                <Action compact disabled={scannerBusy || !manualQrToken.trim()} onClick={() => void handleQrToken(manualQrToken)}>{scannerBusy ? "Verifying…" : "Verify QR"}</Action>
              </div>
              <p className="data-note">A valid QR alone does not prove who is holding the card. Compare the card photograph with the student before confirming identity.</p>
            </section>}
            <div className="attendance-roster-list">
              {visible.map(row => {
                const status = statuses[row.student_profile_id] ?? "present";
                const existing = Boolean(row.attendance_record_id);
                const isFinalized = Boolean(selected.attendance_finalized_at || row.finalized_at);
                const sessionAllowsEntry = ["open", "closed", "finalized"].includes(selected.status);
                const locked = !sessionAllowsEntry || (isFinalized && role !== "Super Admin");
                return (
                  <div className="attendance-roster-row" key={row.student_profile_id}>
                    <div className="attendance-student">
                      <strong>{row.full_name}</strong>
                      <span>{row.student_number}</span>
                      <small className={existing ? "attendance-marked-label" : "attendance-pending-label"}>
                        {existing
                          ? `Marked ${labels[row.attendance_status ?? "present"]} · ${row.check_in_at ? formatTime(row.check_in_at) : "recorded"} · ${row.check_in_method === "student_id_qr" ? "QR scan" : row.check_in_method === "manual" ? "Manual" : "Attendance"}`
                          : "Not yet marked"}
                      </small>
                    </div>
                    <div className="attendance-mark-controls">
                      {!existing ? (
                        <div className="attendance-quick-marks">
                          <span>Manual attendance</span>
                          <div>
                            {(["present", "late", "absent", "excused"] as MarkStatus[]).map(value => (
                              <Action key={value} compact disabled={locked || busyId === row.student_profile_id} onClick={() => void saveMark(row, value)}>
                                {busyId === row.student_profile_id ? "Saving…" : labels[value]}
                              </Action>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <>
                          <label className="field">
                            <span>Change recorded status</span>
                            <select className="field__control" value={status} disabled={locked || busyId === row.student_profile_id} onChange={event => setStatuses(current => ({ ...current, [row.student_profile_id]: event.target.value as MarkStatus }))}>
                              {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select>
                          </label>
                          <label className="field">
                            <span>Reason for correction</span>
                            <input className="field__control" value={reasons[row.student_profile_id] ?? ""} disabled={locked || busyId === row.student_profile_id} onChange={event => setReasons(current => ({ ...current, [row.student_profile_id]: event.target.value }))} placeholder="Required to change a saved record" />
                          </label>
                          <Action compact disabled={locked || busyId === row.student_profile_id || !reasons[row.student_profile_id]?.trim() || status === row.attendance_status} onClick={() => void saveMark(row)}>
                            {busyId === row.student_profile_id ? "Saving…" : "Save correction"}
                          </Action>
                        </>
                      )}
                    </div>
                    {isFinalized && role === "Super Admin" && <Badge tone="warning">Super Admin override</Badge>}
                  </div>
                );
              })}
            </div>
          </>
        }
      </div>
      {attendanceNotice && <div className="attendance-confirmation-backdrop" role="presentation" onClick={() => setAttendanceNotice(null)}>
        <section className="attendance-confirmation" role="dialog" aria-modal="true" aria-labelledby="attendance-confirmation-title" onClick={event => event.stopPropagation()}>
          <div className={`attendance-confirmation__icon attendance-confirmation__icon--${attendanceNotice.kind}`}><Icon name={attendanceNotice.kind === "success" ? "check" : attendanceNotice.kind === "info" ? "shield" : "alert"} size={24} /></div>
          <h2 id="attendance-confirmation-title">{attendanceNotice.title}</h2>
          <strong>{attendanceNotice.student}</strong>
          <span className="attendance-confirmation__status">{attendanceNotice.status}</span>
          <p>{attendanceNotice.detail}</p>
          <Action onClick={() => setAttendanceNotice(null)}>Continue</Action>
        </section>
      </div>}
      <div className="data-note"><Icon name="shield" size={15} />Manual attendance and corrections are saved directly to Supabase. Existing records show their current status; duplicate scans do not create duplicate attendance. Changing an existing record requires a reason.</div>
    </>
  );
}
