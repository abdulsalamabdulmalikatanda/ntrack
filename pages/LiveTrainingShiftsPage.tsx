import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, StateBlock } from "../components/ui";
import { listTrainingShifts, manageTrainingShift, type TrainingShiftRecord } from "../src/services/trainingShiftService";

type Props = { role: Role; notify: (message: string) => void };
const displayTime = (value: string | null) => value ? value.slice(0,5) : "Not set";

export default function LiveTrainingShiftsPage({ role, notify }: Props) {
  const canManage = role === "Super Admin";
  const [shifts, setShifts] = useState<TrainingShiftRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TrainingShiftRecord | null>(null);
  const [name, setName] = useState("");
  const [start, setStart] = useState("09:00");
  const [end, setEnd] = useState("12:00");
  const [sortOrder, setSortOrder] = useState("10");
  const [formError, setFormError] = useState("");
  const [busyShift, setBusyShift] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setShifts(await listTrainingShifts()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load training shifts."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const activeCount = useMemo(() => shifts.filter(item => item.is_active).length, [shifts]);
  const openCreate = () => {
    setEditing(null); setName(""); setStart("09:00"); setEnd("12:00");
    setSortOrder(String((Math.max(0,...shifts.map(item=>item.sort_order)) || 0)+10)); setFormError(""); setModalOpen(true);
  };
  const openEdit = (item: TrainingShiftRecord) => {
    setEditing(item); setName(item.name); setStart(displayTime(item.suggested_start_time));
    setEnd(displayTime(item.suggested_end_time)); setSortOrder(String(item.sort_order)); setFormError(""); setModalOpen(true);
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFormError("");
    const cleanName = name.trim();
    if (cleanName.length < 1 || cleanName.length > 80) { setFormError("Shift name must be between 1 and 80 characters."); return; }
    if (start && end && end <= start) { setFormError("The suggested end time must be later than the start time."); return; }
    const order = Number(sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 100000) { setFormError("Display order must be a whole number from 0 to 100,000."); return; }
    setSaving(true);
    try {
      await manageTrainingShift({ action: editing ? "update" : "create", shiftId: editing?.id, name: cleanName, startTime: start || null, endTime: end || null, sortOrder: order });
      setModalOpen(false); notify(editing ? "Training shift updated and recorded in Audit Logs." : "Training shift created and recorded in Audit Logs.");
      await load();
    } catch (cause) { setFormError(cause instanceof Error ? cause.message : "Unable to save this training shift."); }
    finally { setSaving(false); }
  };
  const toggle = async (item: TrainingShiftRecord) => {
    setBusyShift(item.id); setError("");
    try {
      await manageTrainingShift({ action: "set_status", shiftId: item.id, isActive: !item.is_active });
      notify(item.is_active ? "Shift deactivated. Existing Section references are retained." : "Shift activated for new Sections.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update shift status."); }
    finally { setBusyShift(""); }
  };

  if (loading) return <div className="card"><StateBlock icon="clock" title="Loading training shifts" detail="Retrieving the institution's saved shift definitions."/></div>;
  if (error && shifts.length === 0) return <div className="card"><StateBlock icon="alert" title="Training shifts unavailable" detail={error}/><Action variant="secondary" onClick={()=>void load()}>Try again</Action></div>;

  return <>
    <div className="hero-row"><div><span className="page-title">Training Shifts</span><span className="page-subtitle">Institution-wide shift groups and suggested operating windows. Actual class times remain controlled by the timetable.</span></div>{canManage && <Action icon="plus" onClick={openCreate}>Create Shift</Action>}</div>
    <div className="kpi-grid">
      <Kpi label="Total shifts" value={String(shifts.length)} change="Saved institution shift definitions" icon="clock" tone="blue"/>
      <Kpi label="Active shifts" value={String(activeCount)} change="Available when creating Sections" icon="check" tone="green"/>
      <Kpi label="Inactive shifts" value={String(shifts.length-activeCount)} change="Historical references are retained" icon="alert" tone="amber"/>
      <Kpi label="Time rules" value="Flexible" change="Timetable can use different times" icon="calendar" tone="coral"/>
    </div>
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="card directory-card">
      <SectionTitle title="Institution training shifts" subtitle={canManage ? "Edit shift defaults or deactivate a shift. Shifts are never deleted, preserving existing Section references." : "Active shifts available to your institution. Only Super Admin can change these settings."}/>
      <div className="data-table" style={{marginTop:18}}>
        <div className="data-table__head" style={{gridTemplateColumns:canManage?"1.2fr 1fr .7fr .7fr 1fr":"1.4fr 1.2fr .8fr .8fr"}}><span>Shift</span><span>Suggested time</span><span>Order</span><span>Status</span>{canManage&&<span>Actions</span>}</div>
        {shifts.map(item=><div className="data-table__row" key={item.id} style={{gridTemplateColumns:canManage?"1.2fr 1fr .7fr .7fr 1fr":"1.4fr 1.2fr .8fr .8fr"}}>
          <span className="strong-cell">{item.name}</span><span>{displayTime(item.suggested_start_time)} – {displayTime(item.suggested_end_time)}</span><span>{item.sort_order}</span><span><Badge tone={item.is_active?"success":"neutral"}>{item.is_active?"Active":"Inactive"}</Badge></span>
          {canManage&&<span style={{display:"flex",gap:7,flexWrap:"wrap"}}><Action compact variant="secondary" onClick={()=>openEdit(item)}>Edit</Action><Action compact variant="secondary" disabled={busyShift===item.id} onClick={()=>void toggle(item)}>{busyShift===item.id?"Saving…":item.is_active?"Deactivate":"Activate"}</Action></span>}
        </div>)}
        {shifts.length===0&&<StateBlock icon="clock" title="No shifts configured" detail="Create the first institution shift to make it available when setting up Sections."/>}
      </div>
    </div>
    <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>{canManage?"Super Admin control · Live database":"Read-only shift access"}</strong><span>{canManage?"Every successful create, edit or status change is validated by the database and recorded in append-only Audit Logs. Deactivation never deletes a shift or its Section references.":"You can view active shifts for planning. Shift configuration is restricted to an active Super Admin."} Suggested times are defaults only; timetable entries remain authoritative.</span></div></div>
    {modalOpen&&<div className="modal-backdrop"><form className="modal compact-modal" onSubmit={save}>
      <div className="modal__head"><div><span className="section-title__main">{editing?"Edit Shift":"Create Shift"}</span><span>Set the suggested time window for this institution shift.</span></div><button className="icon-action" type="button" onClick={()=>setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <label className="field"><span>Shift name</span><input className="field__control" maxLength={80} required value={name} onChange={event=>setName(event.target.value)} placeholder="e.g. Weekend Session"/></label>
      <div className="form-grid"><label className="field"><span>Suggested start</span><input className="field__control" type="time" value={start} onChange={event=>setStart(event.target.value)}/></label><label className="field"><span>Suggested end</span><input className="field__control" type="time" value={end} onChange={event=>setEnd(event.target.value)}/></label></div>
      <label className="field"><span>Display order</span><input className="field__control" type="number" min="0" max="100000" step="1" required value={sortOrder} onChange={event=>setSortOrder(event.target.value)}/></label>
      {formError&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={()=>setModalOpen(false)}>Cancel</Action><button className="action action--primary" type="submit" disabled={saving}>{saving?"Saving…":editing?"Save changes":"Create Shift"}</button></div>
    </form></div>}
  </>;
}
