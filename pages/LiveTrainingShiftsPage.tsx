import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, StateBlock } from "../components/ui";
import { listTrainingShifts, manageTrainingShift, type TrainingShiftRecord } from "../src/services/trainingShiftService";

type Props = { role: Role; notify: (message: string) => void };
const WEEKDAYS = [
  { value: 1, label: "Monday", short: "Mon" },
  { value: 2, label: "Tuesday", short: "Tue" },
  { value: 3, label: "Wednesday", short: "Wed" },
  { value: 4, label: "Thursday", short: "Thu" },
  { value: 5, label: "Friday", short: "Fri" },
  { value: 6, label: "Saturday", short: "Sat" },
  { value: 7, label: "Sunday", short: "Sun" },
];
const displayTime = (value: string | null) => value ? value.slice(0, 5) : "Not set";
const timeInput = (value: string | null) => value ? value.slice(0, 5) : "";

export default function LiveTrainingShiftsPage({ role, notify }: Props) {
  const canManage = role === "Super Admin";
  const [shifts, setShifts] = useState<TrainingShiftRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TrainingShiftRecord | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [grace, setGrace] = useState("");
  const [lateWindow, setLateWindow] = useState("");
  const [sortOrder, setSortOrder] = useState("10");
  const [formError, setFormError] = useState("");
  const [busyShift, setBusyShift] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setShifts(await listTrainingShifts()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load section rules."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const activeCount = useMemo(() => shifts.filter(item => item.is_active).length, [shifts]);
  const openCreate = () => {
    setEditing(null); setName(""); setStart(""); setEnd(""); setDays([]);
    setGrace(""); setLateWindow("");
    setSortOrder(String((Math.max(0, ...shifts.map(item => item.sort_order)) || 0) + 10));
    setFormError(""); setModalOpen(true);
  };
  const openEdit = (item: TrainingShiftRecord) => {
    setEditing(item); setName(item.name); setStart(timeInput(item.suggested_start_time));
    setEnd(timeInput(item.suggested_end_time)); setDays(item.operating_days ?? []);
    setGrace(item.on_time_grace_minutes == null ? "" : String(item.on_time_grace_minutes));
    setLateWindow(item.late_window_minutes == null ? "" : String(item.late_window_minutes));
    setSortOrder(String(item.sort_order)); setFormError(""); setModalOpen(true);
  };
  const toggleDay = (day: number) => setDays(current =>
    current.includes(day) ? current.filter(value => value !== day) : [...current, day].sort((a, b) => a - b)
  );

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFormError("");
    const cleanName = name.trim();
    if (cleanName.length < 1 || cleanName.length > 80) { setFormError("Section name must be between 1 and 80 characters."); return; }
    if (!start || !end || end <= start) { setFormError("Enter a valid section start and end time."); return; }
    if (days.length === 0) { setFormError("Select at least one operating day."); return; }
    const graceMinutes = Number(grace);
    const lateMinutes = Number(lateWindow);
    if (grace.trim() === "" || !Number.isInteger(graceMinutes) || graceMinutes < 0 || graceMinutes > 240) {
      setFormError("Enter an on-time grace period from 0 to 240 minutes."); return;
    }
    if (lateWindow.trim() === "" || !Number.isInteger(lateMinutes) || lateMinutes < 1 || lateMinutes > 480) {
      setFormError("Enter a late check-in window from 1 to 480 minutes."); return;
    }
    const order = Number(sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 100000) { setFormError("Display order must be a whole number from 0 to 100,000."); return; }
    setSaving(true);
    try {
      await manageTrainingShift({
        action: editing ? "update" : "create", shiftId: editing?.id, name: cleanName,
        startTime: start, endTime: end, sortOrder: order, operatingDays: days,
        onTimeGraceMinutes: graceMinutes, lateWindowMinutes: lateMinutes,
      });
      setModalOpen(false);
      notify(editing ? "Section rules updated and recorded in Audit Logs." : "Section created and recorded in Audit Logs.");
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : "Unable to save these section rules."); }
    finally { setSaving(false); }
  };
  const toggle = async (item: TrainingShiftRecord) => {
    setBusyShift(item.id); setError("");
    try {
      await manageTrainingShift({ action: "set_status", shiftId: item.id, isActive: !item.is_active });
      notify(item.is_active ? "Section deactivated. Existing student assignments and attendance history are retained." : "Section activated.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update section status."); }
    finally { setBusyShift(""); }
  };

  if (loading) return <div className="card"><StateBlock icon="clock" title="Loading sections" detail="Retrieving saved section settings."/></div>;
  if (error && shifts.length === 0) return <div className="card"><StateBlock icon="alert" title="Sections unavailable" detail={error}/><Action variant="secondary" onClick={() => void load()}>Try again</Action></div>;

  return <>
    <div className="hero-row">
      <div><span className="page-title">Training Sections</span><span className="page-subtitle">Configure when each section operates and the student attendance check-in window.</span></div>
      {canManage && <Action icon="plus" onClick={openCreate}>Create Section</Action>}
    </div>
    <div className="kpi-grid">
      <Kpi label="Total sections" value={String(shifts.length)} change="Saved institution sections" icon="clock" tone="blue"/>
      <Kpi label="Active sections" value={String(activeCount)} change="Available for student assignment" icon="check" tone="green"/>
      <Kpi label="Inactive sections" value={String(shifts.length - activeCount)} change="Existing records are retained" icon="alert" tone="amber"/>
      <Kpi label="Attendance rules" value="Per section" change="Days, grace and late window" icon="calendar" tone="coral"/>
    </div>
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="card directory-card">
      <SectionTitle title="Institution sections" subtitle={canManage ? "Only Super Admin can create or edit section rules. Deactivation preserves existing student assignments and attendance records." : "View active institution sections. Section configuration is restricted to Super Admin."}/>
      <div className="data-table" style={{ marginTop: 18 }}>
        <div className="data-table__head" style={{ gridTemplateColumns: canManage ? "1.1fr 1fr 1fr .65fr 1fr" : "1.2fr 1fr 1fr .7fr" }}>
          <span>Section</span><span>Operating days</span><span>Section hours</span><span>Status</span>{canManage && <span>Actions</span>}
        </div>
        {shifts.map(item => <div className="data-table__row" key={item.id} style={{ gridTemplateColumns: canManage ? "1.1fr 1fr 1fr .65fr 1fr" : "1.2fr 1fr 1fr .7fr" }}>
          <span className="strong-cell">{item.name}</span>
          <span>{item.operating_days?.length ? WEEKDAYS.filter(day => item.operating_days?.includes(day.value)).map(day => day.short).join(", ") : "Needs setup"}</span>
          <span>{displayTime(item.suggested_start_time)} – {displayTime(item.suggested_end_time)}</span>
          <span><Badge tone={item.is_active ? "success" : "neutral"}>{item.is_active ? "Active" : "Inactive"}</Badge></span>
          {canManage && <span style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            <Action compact variant="secondary" onClick={() => openEdit(item)}>Edit rules</Action>
            <Action compact variant="secondary" disabled={busyShift === item.id} onClick={() => void toggle(item)}>{busyShift === item.id ? "Saving…" : item.is_active ? "Deactivate" : "Activate"}</Action>
          </span>}
        </div>)}
        {shifts.length === 0 && <StateBlock icon="clock" title="No sections configured" detail="Create the first section and set its operating days and attendance rules."/>}
      </div>
    </div>
    <div className="security-note" style={{ marginTop: 16 }}>
      <Icon name="shield"/>
      <div><strong>{canManage ? "Super Admin control · Live database" : "Read-only section access"}</strong>
        <span>{canManage ? "Every successful change is validated by the database and recorded in Audit Logs. Existing assignments and attendance history are preserved." : "You can view institution sections, but cannot change their configuration."} The on-time grace period ends 30 minutes after the section starts. Late check-in remains open until the configured number of minutes after the section ends; then students without a check-in are marked Absent automatically.</span>
      </div>
    </div>
    {modalOpen && <div className="modal-backdrop"><form className="modal compact-modal" onSubmit={save}>
      <div className="modal__head">
        <div><span className="section-title__main">{editing ? "Edit Section Rules" : "Create Section"}</span><span>Set the operating schedule and attendance deadlines for this section.</span></div>
        <button className="icon-action" type="button" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button>
      </div>
      <label className="field"><span>Section name</span><input className="field__control" maxLength={80} required value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Morning Section"/></label>
      <div className="form-grid">
        <label className="field"><span>Section start time</span><input className="field__control" type="time" required value={start} onChange={event => setStart(event.target.value)}/></label>
        <label className="field"><span>Section end time</span><input className="field__control" type="time" required value={end} onChange={event => setEnd(event.target.value)}/></label>
      </div>
      <div className="field">
        <span className="field__label">Operating days</span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          {WEEKDAYS.map(day => <button key={day.value} type="button" className={days.includes(day.value) ? "action action--primary" : "action action--secondary"} aria-pressed={days.includes(day.value)} onClick={() => toggleDay(day.value)}>{day.short}</button>)}
        </div>
      </div>
      <div className="form-grid">
        <label className="field"><span>On-time grace (minutes)</span><input className="field__control" type="number" min="0" max="240" step="1" required value={grace} onChange={event => setGrace(event.target.value)} placeholder="e.g. 30"/></label>
        <label className="field"><span>Late check-in window after closing (minutes)</span><input className="field__control" type="number" min="1" max="480" step="1" required value={lateWindow} onChange={event => setLateWindow(event.target.value)} placeholder="e.g. 30"/></label>
      </div>
      <label className="field"><span>Display order</span><input className="field__control" type="number" min="0" max="100000" step="1" required value={sortOrder} onChange={event => setSortOrder(event.target.value)}/></label>
      <p className="page-subtitle">Students are Present during the on-time grace period after the section starts. After that they are Late. Late check-in stays open until this many minutes after the section end time; when that deadline is reached, students without a recorded check-in are marked Absent automatically.</p>
      {formError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Action><button className="action action--primary" type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save section rules" : "Create Section"}</button></div>
    </form></div>}
  </>;
}
