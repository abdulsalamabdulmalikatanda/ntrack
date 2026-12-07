import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock, Field } from "../components/ui";
import {
  listTrainingBatchWorkspace,
  manageTrainingBatch,
  type LiveTrainingBatch,
  type LiveBatchStatus,
  type BatchCourseOption,
  type BatchPeriodOption,
  type BatchShiftOption,
} from "../src/services/trainingBatchService";

type Props = { role: Role; notify: (message: string) => void };
type FormState = {
  batchCode: string;
  displayName: string;
  courseId: string;
  periodId: string;
  shiftId: string;
  capacity: string;
  startsOn: string;
  endsOn: string;
  notes: string;
};
const emptyForm: FormState = { batchCode: "", displayName: "", courseId: "", periodId: "", shiftId: "", capacity: "", startsOn: "", endsOn: "", notes: "" };
const statusLabels: Record<LiveBatchStatus, string> = { planned: "Planned", active: "Active", completed: "Completed", cancelled: "Cancelled", archived: "Archived" };
const statusTones: Record<LiveBatchStatus, string> = { planned: "warning", active: "success", completed: "neutral", cancelled: "danger", archived: "neutral" };

function shiftLabel(item: BatchShiftOption) {
  const start = item.suggested_start_time?.slice(0,5);
  const end = item.suggested_end_time?.slice(0,5);
  return [item.name, start && end ? start + "–" + end : null].filter(Boolean).join(" · ");
}
function periodLabel(item: BatchPeriodOption) {
  return item.name + " · " + item.code;
}
function courseLabel(item: BatchCourseOption) {
  return item.code + " · " + item.title;
}

export default function LiveTrainingBatchesPage({ role, notify }: Props) {
  const [batches, setBatches] = useState<LiveTrainingBatch[]>([]);
  const [courses, setCourses] = useState<BatchCourseOption[]>([]);
  const [periods, setPeriods] = useState<BatchPeriodOption[]>([]);
  const [shifts, setShifts] = useState<BatchShiftOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All batches");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LiveTrainingBatch | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const activeCourses = useMemo(() => courses.filter(item => item.is_active), [courses]);
  const availablePeriods = useMemo(() => periods.filter(item => item.status === "planned" || item.status === "active"), [periods]);
  const activeShifts = useMemo(() => shifts.filter(item => item.is_active), [shifts]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listTrainingBatchWorkspace();
      setBatches(data.batches);
      setCourses(data.courses);
      setPeriods(data.periods);
      setShifts(data.shifts);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load training batches.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      courseId: activeCourses[0]?.id ?? "",
      periodId: availablePeriods[0]?.id ?? "",
      shiftId: activeShifts[0]?.id ?? "",
    });
    setFormError("");
    setModalOpen(true);
  };

  const openEdit = (item: LiveTrainingBatch) => {
    setEditing(item);
    setForm({
      batchCode: item.batch_code,
      displayName: item.display_name,
      courseId: item.course_id,
      periodId: item.academic_period_id,
      shiftId: item.shift_id,
      capacity: item.capacity === null ? "" : String(item.capacity),
      startsOn: item.starts_on ?? "",
      endsOn: item.ends_on ?? "",
      notes: item.notes ?? "",
    });
    setFormError("");
    setModalOpen(true);
  };

  const updateField = (key: keyof FormState, value: string) =>
    setForm(current => ({ ...current, [key]: value }));

  const save = async () => {
    const batchCode = form.batchCode.trim().toUpperCase();
    const displayName = form.displayName.trim();
    const capacity = form.capacity.trim() ? Number(form.capacity) : null;
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(batchCode) || displayName.length < 2 || !form.courseId || !form.periodId || !form.shiftId) {
      setFormError("Enter a valid batch code and name, then select a course, academic period and shift.");
      return;
    }
    if (form.capacity.trim() && (!Number.isInteger(capacity) || Number(capacity) < 1 || Number(capacity) > 10000)) {
      setFormError("Capacity must be a whole number between 1 and 10,000.");
      return;
    }
    if (form.startsOn && form.endsOn && form.endsOn < form.startsOn) {
      setFormError("The batch end date must be on or after its start date.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      await manageTrainingBatch({
        p_action: editing ? "update" : "create",
        p_batch_id: editing?.id,
        p_course_id: form.courseId,
        p_academic_period_id: form.periodId,
        p_shift_id: form.shiftId,
        p_batch_code: batchCode,
        p_display_name: displayName,
        p_capacity: capacity,
        p_starts_on: form.startsOn || null,
        p_ends_on: form.endsOn || null,
        p_notes: form.notes.trim() || null,
      });
      setModalOpen(false);
      notify(editing ? "Training batch updated." : "Training batch created as Planned.");
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Unable to save this training batch.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item: LiveTrainingBatch, next: LiveBatchStatus) => {
    if (!window.confirm("Change " + item.batch_code + " to " + statusLabels[next] + "? Existing enrolment and attendance history will be retained.")) return;
    setError("");
    try {
      await manageTrainingBatch({ p_action: "set_status", p_batch_id: item.id, p_status: next });
      notify(item.batch_code + " is now " + statusLabels[next] + ".");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change the batch status.");
    }
  };

  const visible = useMemo(() => batches.filter(item => {
    const course = courses.find(candidate => candidate.id === item.course_id);
    const period = periods.find(candidate => candidate.id === item.academic_period_id);
    const shift = shifts.find(candidate => candidate.id === item.shift_id);
    const statusMatch = filter === "All batches" || statusLabels[item.status] === filter;
    return statusMatch && [item.batch_code,item.display_name,course?.code ?? "",course?.title ?? "",period?.name ?? "",shift?.name ?? "",statusLabels[item.status]].join(" ").toLowerCase().includes(search.toLowerCase());
  }), [batches,courses,periods,shifts,filter,search]);

  if (role !== "Admin" && role !== "Super Admin") {
    return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only institutional administrators can manage training batches."/></div>;
  }

  const activeCount = batches.filter(item => item.status === "active").length;
  const plannedCount = batches.filter(item => item.status === "planned").length;
  const completedCount = batches.filter(item => item.status === "completed").length;
  const canCreate = activeCourses.length > 0 && availablePeriods.length > 0 && activeShifts.length > 0;

  return <div className="training-batches-page">
    <div className="hero-row"><div><span className="page-title">Training Batches</span><span className="page-subtitle">Create cohorts for a course within an academic period and shift. Timetable entries control each individual class time.</span></div><Action icon="plus" onClick={openCreate} disabled={!canCreate}>Create Training Batch</Action></div>

    <div className="kpi-grid">
      <Kpi label="Total batches" value={String(batches.length)} change="All recorded cohorts" icon="calendar" tone="blue"/>
      <Kpi label="Active batches" value={String(activeCount)} change="Currently running" icon="check" tone="green"/>
      <Kpi label="Planned batches" value={String(plannedCount)} change="Waiting to start" icon="clock" tone="amber"/>
      <Kpi label="Completed batches" value={String(completedCount)} change="Historical records retained" icon="file" tone="coral"/>
    </div>

    <div className="status-banner"><Icon name="shield"/><div><strong>Course → Period → Batch → Instructor / Student links</strong><span>A batch is a cohort, not a new course. The same course may have Morning, Afternoon and Evening batches, each with its own enrolments, instructor assignments and timetable.</span></div><Badge tone="success">{role} workspace</Badge></div>

    {!canCreate && <div className="security-note"><Icon name="alert"/><div><strong>Setup required before creating batches</strong><span>{activeCourses.length===0 ? "Create at least one active Programme and Course. " : ""}{availablePeriods.length===0 ? "Create an Academic Period and leave it Planned or Active. " : ""}{activeShifts.length===0 ? "Configure at least one active Training Shift." : ""}</span></div></div>}

    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}

    <div className="card directory-card training-batches-card">
      <SectionTitle title="Institution training batches" subtitle="Batch codes are unique within the institution. Deactivation is replaced by lifecycle statuses so history remains clear." action={<Action compact variant="secondary" icon="clock" onClick={() => void load()} disabled={loading}>Refresh</Action>}/>
      <div className="toolbar" style={{marginTop:14}}><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search training batches" placeholder="Search code, name, course or shift…" value={search} onChange={event => setSearch(event.target.value)}/></div><SelectControl options={["All batches","Planned","Active","Completed","Cancelled","Archived"]} value={filter} onChange={setFilter}/></div>
      {loading ? <StateBlock icon="clock" title="Loading training batches" detail="Retrieving live cohorts, courses, periods and shifts."/> :
        visible.length === 0 ? <StateBlock icon="calendar" title={batches.length ? "No matching batches" : "No training batches yet"} detail={batches.length ? "Try another search or status filter." : "Create a batch after the institution has an academic period, active course and training shift."}/> :
        <div className="training-batches-table-wrap"><div className="training-batches-table">
          <div className="training-batches-row training-batches-row--head"><span>Batch</span><span>Course</span><span>Academic period</span><span>Shift</span><span>Capacity</span><span>Status</span><span>Actions</span></div>
          {visible.map(item => {
            const course = courses.find(candidate => candidate.id === item.course_id);
            const period = periods.find(candidate => candidate.id === item.academic_period_id);
            const shift = shifts.find(candidate => candidate.id === item.shift_id);
            return <div className="training-batches-row" key={item.id}>
              <span><strong>{item.display_name}</strong><small>{item.batch_code}</small></span>
              <span>{course ? course.code + " · " + course.title : "Course unavailable"}</span>
              <span>{period ? periodLabel(period) : "Period unavailable"}</span>
              <span>{shift ? shift.name : "Shift unavailable"}</span>
              <span>{item.capacity ?? "No limit"}</span>
              <span><Badge tone={statusTones[item.status]}>{statusLabels[item.status]}</Badge></span>
              <span className="training-batches-actions">
                {item.status === "planned" && <>
                  <Action compact variant="secondary" onClick={() => openEdit(item)}>Edit</Action>
                  {period?.status === "active" && <Action compact onClick={() => void changeStatus(item,"active")}>Activate</Action>}
                  <Action compact variant="secondary" onClick={() => void changeStatus(item,"cancelled")}>Cancel</Action>
                </>}
                {item.status === "active" && <>
                  <Action compact onClick={() => void changeStatus(item,"completed")}>Complete</Action>
                  <Action compact variant="secondary" onClick={() => void changeStatus(item,"cancelled")}>Cancel</Action>
                </>}
                {(item.status === "completed" || item.status === "cancelled") && <Action compact variant="secondary" onClick={() => void changeStatus(item,"archived")}>Archive</Action>}
                {item.status === "archived" && <span className="training-batches-locked">Read only</span>}
              </span>
            </div>;
          })}
        </div></div>
      }
    </div>

    <div className="security-note"><Icon name="alert"/><div><strong>Batch lifecycle and downstream records</strong><span>New batches start as Planned. They can become Active only when their academic period is Active. Instructor assignments, student enrolments and timetable records will reference the stable batch ID—not its name or display code.</span></div></div>

    {modalOpen && <div className="modal-backdrop"><div className="modal compact-modal training-batch-modal">
      <div className="modal__head"><div><span className="section-title__main">{editing ? "Edit Training Batch" : "Create Training Batch"}</span><span>{editing ? "Only planned batches can be edited." : "Create a cohort for one course, period and shift."}</span></div><button className="icon-action" type="button" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <Field label="Batch code" value={form.batchCode} onChange={value => updateField("batchCode",value)} placeholder="e.g. WEB-26-MOR-01"/>
      <Field label="Display name" value={form.displayName} onChange={value => updateField("displayName",value)} placeholder="e.g. Web Development · Morning Cohort"/>
      <SelectControl label="Course" options={activeCourses.map(courseLabel)} value={activeCourses.find(item => item.id===form.courseId) ? courseLabel(activeCourses.find(item => item.id===form.courseId)!) : ""} onChange={value => updateField("courseId",activeCourses.find(item => courseLabel(item)===value)?.id ?? "")}/>
      <SelectControl label="Academic period" options={availablePeriods.map(periodLabel)} value={availablePeriods.find(item => item.id===form.periodId) ? periodLabel(availablePeriods.find(item => item.id===form.periodId)!) : ""} onChange={value => updateField("periodId",availablePeriods.find(item => periodLabel(item)===value)?.id ?? "")}/>
      <SelectControl label="Training shift" options={activeShifts.map(shiftLabel)} value={activeShifts.find(item => item.id===form.shiftId) ? shiftLabel(activeShifts.find(item => item.id===form.shiftId)!) : ""} onChange={value => updateField("shiftId",activeShifts.find(item => shiftLabel(item)===value)?.id ?? "")}/>
      <label className="field"><span>Optional capacity</span><input className="field__control" type="number" min="1" max="10000" step="1" value={form.capacity} onChange={event => updateField("capacity",event.target.value)} placeholder="e.g. 30"/></label>
      <div className="form-grid"><label className="field"><span>Start date (optional)</span><input className="field__control" type="date" value={form.startsOn} onChange={event => updateField("startsOn",event.target.value)}/></label><label className="field"><span>End date (optional)</span><input className="field__control" type="date" value={form.endsOn} min={form.startsOn || undefined} onChange={event => updateField("endsOn",event.target.value)}/></label></div>
      <label className="field"><span>Notes (optional)</span><textarea className="field__control" rows={3} maxLength={2000} value={form.notes} onChange={event => updateField("notes",event.target.value)} placeholder="Optional batch notes."/></label>
      {formError && <div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create Planned Batch"}</Action></div>
    </div></div>}
  </div>;
}
