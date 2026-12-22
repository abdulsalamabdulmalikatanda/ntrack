import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { getSupabaseClient } from "../src/lib/supabase";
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
type SectionWorkspaceStudent = { id: string; student_profile_id: string; status: string; starts_on: string | null; ends_on: string | null; full_name: string; email: string; student_number: string | null };
type SectionWorkspaceInstructor = { id: string; instructor_profile_id: string; assignment_role: string; status: string; starts_on: string; ends_on: string | null; full_name: string; email: string };
type EnrolmentCandidate = { profile_id: string; full_name: string; email: string; student_number: string | null; current_batch_id: string | null };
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
  const [filter, setFilter] = useState("All sections");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LiveTrainingBatch | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [workspaceBatch, setWorkspaceBatch] = useState<LiveTrainingBatch | null>(null);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState("");
  const [workspaceStudents, setWorkspaceStudents] = useState<SectionWorkspaceStudent[]>([]);
  const [workspaceInstructors, setWorkspaceInstructors] = useState<SectionWorkspaceInstructor[]>([]);
  const [enrolmentCandidates, setEnrolmentCandidates] = useState<EnrolmentCandidate[]>([]);
  const [enrolmentOpen, setEnrolmentOpen] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [enrolmentStartDate, setEnrolmentStartDate] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [enrolmentSaving, setEnrolmentSaving] = useState(false);
  const [enrolmentError, setEnrolmentError] = useState("");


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
      setError(cause instanceof Error ? cause.message : "Unable to load sections.");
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
      shiftId: "",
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
      shiftId: item.shift_id ?? "",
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
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(batchCode) || displayName.length < 2 || !form.courseId || !form.periodId) {
      setFormError("Enter a valid section code and name, then select a course and academic period.");
      return;
    }
    if (form.capacity.trim() && (!Number.isInteger(capacity) || Number(capacity) < 1 || Number(capacity) > 10000)) {
      setFormError("Capacity must be a whole number between 1 and 10,000.");
      return;
    }
    if (form.startsOn && form.endsOn && form.endsOn < form.startsOn) {
      setFormError("The section end date must be on or after its start date.");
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
        p_shift_id: form.shiftId || null,
        p_batch_code: batchCode,
        p_display_name: displayName,
        p_capacity: capacity,
        p_starts_on: form.startsOn || null,
        p_ends_on: form.endsOn || null,
        p_notes: form.notes.trim() || null,
      });
      setModalOpen(false);
      notify(editing ? "Section updated." : "Section created as Planned.");
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Unable to save this section.");
    } finally {
      setSaving(false);
    }
  };

  const openWorkspace = async (item: LiveTrainingBatch) => {
    setWorkspaceBatch(item);
    setWorkspaceLoading(true);
    setWorkspaceError("");
    setWorkspaceStudents([]);
    setWorkspaceInstructors([]);
    try {
      const supabase = getSupabaseClient();
      const [enrolments, assignments] = await Promise.all([
        supabase.from("batch_enrolments").select("id,student_profile_id,status,starts_on,ends_on,created_at").eq("batch_id", item.id).order("created_at", { ascending: false }),
        supabase.from("batch_instructors").select("id,instructor_profile_id,assignment_role,status,starts_on,ends_on").eq("batch_id", item.id).order("created_at", { ascending: false }),
      ]);
      if (enrolments.error) throw enrolments.error;
      if (assignments.error) throw assignments.error;
      const studentIds = [...new Set((enrolments.data ?? []).map(row => row.student_profile_id))];
      const instructorIds = [...new Set((assignments.data ?? []).map(row => row.instructor_profile_id))];
      const [studentNumbers, studentProfiles, instructorProfiles] = await Promise.all([
        supabase.from("student_profiles").select("profile_id,student_number").in("profile_id", studentIds),
        supabase.from("profiles").select("id,full_name,email").in("id", studentIds),
        supabase.from("profiles").select("id,full_name,email").in("id", instructorIds),
      ]);
      if (studentNumbers.error) throw studentNumbers.error;
      if (studentProfiles.error) throw studentProfiles.error;
      if (instructorProfiles.error) throw instructorProfiles.error;
      const numbers = new Map((studentNumbers.data ?? []).map(row => [row.profile_id, row.student_number]));
      const students = new Map((studentProfiles.data ?? []).map(row => [row.id, row]));
      const instructors = new Map((instructorProfiles.data ?? []).map(row => [row.id, row]));
      setWorkspaceStudents((enrolments.data ?? []).map(row => {
        const profile = students.get(row.student_profile_id);
        return { ...row, full_name: profile?.full_name ?? "Student profile unavailable", email: profile?.email ?? "", student_number: numbers.get(row.student_profile_id) ?? null };
      }));
      setWorkspaceInstructors((assignments.data ?? []).map(row => {
        const profile = instructors.get(row.instructor_profile_id);
        return { ...row, full_name: profile?.full_name ?? "Instructor profile unavailable", email: profile?.email ?? "" };
      }));
      if (item.status === "active") {
        const [candidateProfiles, activeCourseEnrolments] = await Promise.all([
        supabase.from("profiles").select("id,full_name,email").eq("organisation_id", item.organisation_id).eq("role", "student").eq("approval_status", "approved").eq("is_active", true).order("full_name"),
        supabase.from("batch_enrolments").select("student_profile_id,batch_id").eq("course_id", item.course_id).eq("status", "active"),
      ]);
        if (candidateProfiles.error) throw candidateProfiles.error;
        if (activeCourseEnrolments.error) throw activeCourseEnrolments.error;
        const eligibleIds = [...new Set((candidateProfiles.data ?? []).map(row => row.id))];
        const candidateNumbers = eligibleIds.length ? await supabase.from("student_profiles").select("profile_id,student_number").eq("organisation_id", item.organisation_id).eq("status", "active").in("profile_id", eligibleIds) : { data: [], error: null };
        if (candidateNumbers.error) throw candidateNumbers.error;
        const activeIds = new Set((candidateNumbers.data ?? []).map(row => row.profile_id));
        const alreadyHere = new Set((enrolments.data ?? []).filter(row => row.status === "active").map(row => row.student_profile_id));
        const currentBatch = new Map((activeCourseEnrolments.data ?? []).map(row => [row.student_profile_id, row.batch_id]));
        const candidateNumberByStudent = new Map((candidateNumbers.data ?? []).map(row => [row.profile_id, row.student_number]));
        setEnrolmentCandidates((candidateProfiles.data ?? []).filter(row => activeIds.has(row.id) && !alreadyHere.has(row.id)).map(row => ({
        profile_id: row.id, full_name: row.full_name ?? "Student", email: row.email ?? "",
        student_number: candidateNumberByStudent.get(row.id) ?? null, current_batch_id: currentBatch.get(row.id) ?? null,
      })));
      } else {
        setEnrolmentCandidates([]);
      }

    } catch (cause) {
      setWorkspaceError(cause instanceof Error ? cause.message : "Unable to load this Section workspace.");
    } finally {
      setWorkspaceLoading(false);
    }
  };

  const submitEnrolment = async () => {
    if (!workspaceBatch || !selectedStudentId) {
      setEnrolmentError("Choose an approved student first.");
      return;
    }
    const candidate = enrolmentCandidates.find(item => item.profile_id === selectedStudentId);
    if (!candidate) {
      setEnrolmentError("That student is no longer available. Refresh the Section workspace.");
      return;
    }
    if (candidate.current_batch_id && candidate.current_batch_id !== workspaceBatch.id && !transferReason.trim()) {
      setEnrolmentError("A transfer reason is required when moving a student from another Section for this course.");
      return;
    }
    setEnrolmentSaving(true);
    setEnrolmentError("");
    try {
      const { data, error: rpcError } = await getSupabaseClient().rpc("enrol_student_in_batch", {
        p_student_profile_id: selectedStudentId,
        p_batch_id: workspaceBatch.id,
        p_start_date: enrolmentStartDate || null,
        p_transfer_reason: transferReason.trim() || null,
      });
      if (rpcError) throw rpcError;
      if (typeof data !== "string") throw new Error("The enrolment operation did not return a valid record ID.");
      notify(candidate.full_name + " has been enrolled in " + workspaceBatch.batch_code + ".");
      setEnrolmentOpen(false);
      setSelectedStudentId("");
      setEnrolmentStartDate("");
      setTransferReason("");
      await openWorkspace(workspaceBatch);
    } catch (cause) {
      setEnrolmentError(cause instanceof Error ? cause.message : "Unable to enrol this student.");
    } finally {
      setEnrolmentSaving(false);
    }
  };

  const changeStatus = async (item: LiveTrainingBatch, next: LiveBatchStatus) => {
    if (!window.confirm(next === "completed" ? "Mark " + item.batch_code + " as completed? Its top three attendance awards will be calculated automatically after all relevant attendance sessions are finalised. This does not approve winners or issue certificates. Existing enrolment and attendance history will be retained." : "Change " + item.batch_code + " to " + statusLabels[next] + "? Existing enrolment and attendance history will be retained.")) return;
    setError("");
    try {
      await manageTrainingBatch({ p_action: "set_status", p_batch_id: item.id, p_status: next });
      notify(item.batch_code + " is now " + statusLabels[next] + ".");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change the section status.");
    }
  };

  const visible = useMemo(() => batches.filter(item => {
    const course = courses.find(candidate => candidate.id === item.course_id);
    const period = periods.find(candidate => candidate.id === item.academic_period_id);
    const shift = item.shift_id ? shifts.find(candidate => candidate.id === item.shift_id) : undefined;
    const statusMatch = filter === "All sections" || statusLabels[item.status] === filter;
    return statusMatch && [item.batch_code,item.display_name,course?.code ?? "",course?.title ?? "",period?.name ?? "",shift?.name ?? "",statusLabels[item.status]].join(" ").toLowerCase().includes(search.toLowerCase());
  }), [batches,courses,periods,shifts,filter,search]);

  if (role !== "Admin" && role !== "Super Admin") {
    return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only institutional administrators can manage sections."/></div>;
  }

  const activeCount = batches.filter(item => item.status === "active").length;
  const plannedCount = batches.filter(item => item.status === "planned").length;
  const completedCount = batches.filter(item => item.status === "completed").length;
  const canCreate = activeCourses.length > 0 && availablePeriods.length > 0;

  return <div className="training-batches-page">
    <div className="hero-row"><div><span className="page-title">Sections</span><span className="page-subtitle">Create student groups for a course and academic period. Each section has its own timetable.</span></div><Action icon="plus" onClick={openCreate} disabled={!canCreate}>Create Section</Action></div>

    <div className="kpi-grid">
      <Kpi label="Total sections" value={String(batches.length)} change="All recorded cohorts" icon="calendar" tone="blue"/>
      <Kpi label="Active sections" value={String(activeCount)} change="Currently running" icon="check" tone="green"/>
      <Kpi label="Planned sections" value={String(plannedCount)} change="Waiting to start" icon="clock" tone="amber"/>
      <Kpi label="Completed sections" value={String(completedCount)} change="Historical records retained" icon="file" tone="coral"/>
    </div>

    <div className="status-banner"><Icon name="shield"/><div><strong>Course → Academic Period → Section → Students / Instructors / Timetable</strong><span>A section is a student group, not a new course. The same course can have multiple sections, each with its own students, instructors and timetable.</span></div><Badge tone="success">{role} workspace</Badge></div>

    {!canCreate && <div className="security-note"><Icon name="alert"/><div><strong>Setup required before creating batches</strong><span>{activeCourses.length===0 ? "Create at least one active Programme and Course. " : ""}{availablePeriods.length===0 ? "Create an Academic Period and leave it Planned or Active. " : ""}</span></div></div>}

    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}

    <div className="card directory-card training-batches-card">
      <SectionTitle title="Institution sections" subtitle="Section codes are unique within the institution. Lifecycle statuses preserve academic and attendance history." action={<Action compact variant="secondary" icon="clock" onClick={() => void load()} disabled={loading}>Refresh</Action>}/>
      <div className="toolbar" style={{marginTop:14}}><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search sections" placeholder="Search section code, name, course or period…" value={search} onChange={event => setSearch(event.target.value)}/></div><SelectControl options={["All sections","Planned","Active","Completed","Cancelled","Archived"]} value={filter} onChange={setFilter}/></div>
      {loading ? <StateBlock icon="clock" title="Loading sections" detail="Retrieving sections, courses and academic periods."/> :
        visible.length === 0 ? <StateBlock icon="calendar" title={batches.length ? "No matching batches" : "No sections yet"} detail={batches.length ? "Try another search or status filter." : "Create a section after the institution has an academic period and an active course."}/> :
        <div className="training-batches-table-wrap"><div className="training-batches-table">
          <div className="training-batches-row training-batches-row--head"><span>Section</span><span>Course</span><span>Academic period</span><span>Optional grouping</span><span>Capacity</span><span>Status</span><span>Actions</span></div>
          {visible.map(item => {
            const course = courses.find(candidate => candidate.id === item.course_id);
            const period = periods.find(candidate => candidate.id === item.academic_period_id);
            const shift = item.shift_id ? shifts.find(candidate => candidate.id === item.shift_id) : undefined;
            return <div className="training-batches-row" key={item.id}>
              <span><strong>{item.display_name}</strong><small>{item.batch_code}</small></span>
              <span>{course ? course.code + " · " + course.title : "Course unavailable"}</span>
              <span>{period ? periodLabel(period) : "Period unavailable"}</span>
              <span>{shift ? shift.name : "Timetable-based"}</span>
              <span>{item.capacity ?? "No limit"}</span>
              <span><Badge tone={statusTones[item.status]}>{statusLabels[item.status]}</Badge></span>
              <span className="training-batches-actions"><Action compact variant="secondary" onClick={() => void openWorkspace(item)}>Open workspace</Action>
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

    <div className="security-note"><Icon name="alert"/><div><strong>Section lifecycle and downstream records</strong><span>New sections start as Planned. They can become Active only when their academic period is Active. Instructor assignments, student enrolments and timetable records will reference the stable batch ID—not its name or display code.</span></div></div>

    {workspaceBatch && <div className="modal-backdrop"><div className="modal training-batch-modal" style={{width:"min(920px, calc(100vw - 32px))",maxHeight:"90vh",overflowY:"auto"}}>
      <div className="modal__head"><div><span className="section-title__main">{workspaceBatch.display_name}</span><span>{workspaceBatch.batch_code} · Section workspace</span></div><button className="icon-action" type="button" onClick={() => setWorkspaceBatch(null)} aria-label="Close Section workspace"><Icon name="close"/></button></div>
      <div className="card directory-card" style={{marginTop:14}}>
        <SectionTitle title="Section overview" subtitle="Current section details and academic placement."/>
        <div className="kpi-grid" style={{gridTemplateColumns:"repeat(3,minmax(0,1fr))",marginTop:12}}>
          <Kpi label="Course" value={courses.find(row => row.id === workspaceBatch.course_id)?.code ?? "—"} change={courses.find(row => row.id === workspaceBatch.course_id)?.title ?? "Course unavailable"} icon="book" tone="blue"/>
          <Kpi label="Academic period" value={periods.find(row => row.id === workspaceBatch.academic_period_id)?.name ?? "—"} change={periods.find(row => row => row.id === workspaceBatch.academic_period_id)?.code ?? "Academic period"} icon="calendar" tone="green"/>
          <Kpi label="Section status" value={statusLabels[workspaceBatch.status]} change={workspaceBatch.capacity === null ? "No capacity limit" : "Capacity: " + workspaceBatch.capacity} icon="check" tone="amber"/>
        </div>
        <div className="section-overview-meta" style={{display:"flex",flexWrap:"wrap",gap:16,marginTop:12}}>
          <span><strong>Section code:</strong> {workspaceBatch.batch_code}</span>
          <span><strong>Grouping:</strong> {shifts.find(row => row.id === workspaceBatch.shift_id)?.name ?? "No fixed shift"}</span>
          <span><strong>Dates:</strong> {workspaceBatch.starts_on ?? "Not set"} – {workspaceBatch.ends_on ?? "Not set"}</span>
        </div>
      </div>
      <div className="kpi-grid" style={{gridTemplateColumns:"repeat(3,minmax(0,1fr))",marginTop:14}}>
        <Kpi label="Active students" value={String(workspaceStudents.filter(row => row.status === "active").length)} change="Currently enrolled here" icon="users" tone="green"/>
        <Kpi label="Active instructors" value={String(workspaceInstructors.filter(row => row.status === "active").length)} change="Current assignments" icon="award" tone="blue"/>
        <Kpi label="Historical records" value={String(workspaceStudents.filter(row => row.status !== "active").length + workspaceInstructors.filter(row => row.status !== "active").length)} change="Previous enrolments and assignments" icon="clock" tone="amber"/>
      </div>
      {workspaceError && <div className="form-message error"><Icon name="alert" size={15}/>{workspaceError}</div>}
      {workspaceLoading ? <StateBlock icon="clock" title="Loading Section records" detail="Retrieving the section overview, current members and Section History."/> : <>
        <div className="card directory-card" style={{marginTop:14}}>
          <SectionTitle title="Students" subtitle="Current enrolments are listed first. Previous transfers are kept separately in Section History." action={<Action compact icon="plus" disabled={workspaceBatch.status !== "active"} onClick={() => { setEnrolmentError(""); setSelectedStudentId(""); setEnrolmentStartDate(""); setTransferReason(""); setEnrolmentOpen(true); }}>Enrol student</Action>}/>
          {workspaceBatch.status !== "active" && <div className="security-note" style={{marginTop:12}}><Icon name="alert"/><div><strong>Enrolment is unavailable</strong><span>This Section must be Active before students can be enrolled or transferred.</span></div></div>}
          {enrolmentOpen && <div className="card" style={{marginTop:12,padding:14}}>
            <strong>Enrol an approved student</strong>
            <SelectControl label="Student" options={enrolmentCandidates.map(row => row.full_name + (row.student_number ? " · " + row.student_number : "") + (row.current_batch_id && row.current_batch_id !== workspaceBatch.id ? " · Transfer" : ""))} value={(() => { const row = enrolmentCandidates.find(item => item.profile_id === selectedStudentId); return row ? row.full_name + (row.student_number ? " · " + row.student_number : "") + (row.current_batch_id && row.current_batch_id !== workspaceBatch.id ? " · Transfer" : "") : ""; })()} onChange={value => { const row = enrolmentCandidates.find(item => item.full_name + (item.student_number ? " · " + item.student_number : "") + (item.current_batch_id && item.current_batch_id !== workspaceBatch.id ? " · Transfer" : "") === value); setSelectedStudentId(row?.profile_id ?? ""); setEnrolmentError(""); }}/>
            <Field label="Start date (optional)" value={enrolmentStartDate} onChange={setEnrolmentStartDate} placeholder="YYYY-MM-DD"/>
            {(() => { const row = enrolmentCandidates.find(item => item.profile_id === selectedStudentId); return row?.current_batch_id && row.current_batch_id !== workspaceBatch.id ? <Field label="Transfer reason (required)" value={transferReason} onChange={setTransferReason} placeholder="Explain why the student is moving to this Section"/> : null; })()}
            {enrolmentCandidates.length === 0 && <StateBlock icon="users" title="No eligible students found" detail="Only active, approved students in this institution can be enrolled. Students already in this Section are excluded."/>}
            {enrolmentError && <div className="form-message error">{enrolmentError}</div>}
            <div className="modal__actions"><Action compact variant="secondary" onClick={() => setEnrolmentOpen(false)}>Cancel</Action><Action compact onClick={() => void submitEnrolment()} disabled={enrolmentSaving || !selectedStudentId || enrolmentCandidates.length === 0}>{enrolmentSaving ? "Enrolling…" : "Confirm enrolment"}</Action></div>
          </div>}
          {workspaceStudents.filter(row => row.status === "active").length === 0 ? <StateBlock icon="users" title="No active students" detail="There are currently no students enrolled in this Section."/> :
            <div className="data-table" style={{marginTop:12}}>
              <div className="data-table__head" style={{gridTemplateColumns:"1.4fr 1fr .8fr 1fr"}}><span>Student</span><span>Student ID</span><span>Status</span><span>Dates</span></div>
              {workspaceStudents.filter(row => row.status === "active").map(row => <div className="data-table__row" key={row.id} style={{gridTemplateColumns:"1.4fr 1fr .8fr 1fr"}}>
                <span><strong className="strong-cell">{row.full_name}</strong><small style={{display:"block",opacity:.65}}>{row.email || row.student_profile_id}</small></span>
                <span>{row.student_number || "Not assigned"}</span><span><Badge tone="success">Active</Badge></span>
                <span>{row.starts_on || "—"}{row.ends_on ? " – " + row.ends_on : ""}</span>
              </div>)}
            </div>}
          {workspaceStudents.some(row => row.status !== "active") && <div style={{marginTop:18}}>
            <SectionTitle title="Section History" subtitle="Previous student enrolments and transfers; these are not current enrolments."/>
            <div className="data-table" style={{marginTop:10}}>
              <div className="data-table__head" style={{gridTemplateColumns:"1.4fr 1fr .8fr 1fr"}}><span>Student</span><span>Student ID</span><span>Record</span><span>Dates</span></div>
              {workspaceStudents.filter(row => row.status !== "active").map(row => <div className="data-table__row" key={row.id} style={{gridTemplateColumns:"1.4fr 1fr .8fr 1fr"}}>
                <span><strong className="strong-cell">{row.full_name}</strong><small style={{display:"block",opacity:.65}}>{row.email || row.student_profile_id}</small></span>
                <span>{row.student_number || "Not assigned"}</span><span><Badge tone="neutral">{row.status}</Badge></span>
                <span>{row.starts_on || "—"}{row.ends_on ? " – " + row.ends_on : ""}</span>
              </div>)}
            </div>
          </div>}
        </div>
        <div className="card directory-card" style={{marginTop:14}}>
          <SectionTitle title="Instructors" subtitle="Active instructors are listed first; previous assignments appear in Section History."/>
          {workspaceInstructors.filter(row => row.status === "active").length === 0 ? <StateBlock icon="users" title="No active instructors" detail="No instructors are currently assigned to this Section."/> :
            <div className="data-table" style={{marginTop:12}}>
              <div className="data-table__head" style={{gridTemplateColumns:"1.5fr 1fr .8fr 1fr"}}><span>Instructor</span><span>Assignment</span><span>Status</span><span>Dates</span></div>
              {workspaceInstructors.filter(row => row.status === "active").map(row => <div className="data-table__row" key={row.id} style={{gridTemplateColumns:"1.5fr 1fr .8fr 1fr"}}>
                <span><strong className="strong-cell">{row.full_name}</strong><small style={{display:"block",opacity:.65}}>{row.email || row.instructor_profile_id}</small></span>
                <span>{row.assignment_role === "lead" ? "Lead instructor" : "Assistant instructor"}</span><span><Badge tone="success">Active</Badge></span>
                <span>{row.starts_on || "—"}{row.ends_on ? " – " + row.ends_on : ""}</span>
              </div>)}
            </div>}
          {workspaceInstructors.some(row => row.status !== "active") && <div style={{marginTop:18}}>
            <SectionTitle title="Section History" subtitle="Previous instructor assignments retained for reference."/>
            <div className="data-table" style={{marginTop:10}}>
              <div className="data-table__head" style={{gridTemplateColumns:"1.5fr 1fr .8fr 1fr"}}><span>Instructor</span><span>Assignment</span><span>Record</span><span>Dates</span></div>
              {workspaceInstructors.filter(row => row.status !== "active").map(row => <div className="data-table__row" key={row.id} style={{gridTemplateColumns:"1.5fr 1fr .8fr 1fr"}}>
                <span><strong className="strong-cell">{row.full_name}</strong><small style={{display:"block",opacity:.65}}>{row.email || row.instructor_profile_id}</small></span>
                <span>{row.assignment_role === "lead" ? "Lead instructor" : "Assistant instructor"}</span><span><Badge tone="neutral">{row.status}</Badge></span>
                <span>{row.starts_on || "—"}{row.ends_on ? " – " + row.ends_on : ""}</span>
              </div>)}
            </div>
          </div>}
        </div>
      </>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setWorkspaceBatch(null)}>Close workspace</Action></div>
    </div></div>}
    {modalOpen && <div className="modal-backdrop"><div className="modal compact-modal training-batch-modal">
      <div className="modal__head"><div><span className="section-title__main">{editing ? "Edit Section" : "Create Section"}</span><span>{editing ? "Only planned batches can be edited." : "Create a student group for one course and academic period."}</span></div><button className="icon-action" type="button" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <Field label="Batch code" value={form.batchCode} onChange={value => updateField("batchCode",value)} placeholder="e.g. WEB-2027-A"/>
      <Field label="Display name" value={form.displayName} onChange={value => updateField("displayName",value)} placeholder="e.g. Web Development · 2027 Section A"/>
      <SelectControl label="Course" options={activeCourses.map(courseLabel)} value={activeCourses.find(item => item.id===form.courseId) ? courseLabel(activeCourses.find(item => item.id===form.courseId)!) : ""} onChange={value => updateField("courseId",activeCourses.find(item => courseLabel(item)===value)?.id ?? "")}/>
      <SelectControl label="Academic period" options={availablePeriods.map(periodLabel)} value={availablePeriods.find(item => item.id===form.periodId) ? periodLabel(availablePeriods.find(item => item.id===form.periodId)!) : ""} onChange={value => updateField("periodId",availablePeriods.find(item => periodLabel(item)===value)?.id ?? "")}/>
      <SelectControl label="Optional grouping (shift)" options={["No fixed shift", ...activeShifts.map(shiftLabel)]} value={form.shiftId ? (activeShifts.find(item => item.id===form.shiftId) ? shiftLabel(activeShifts.find(item => item.id===form.shiftId)!) : "No fixed shift") : "No fixed shift"} onChange={value => updateField("shiftId",value === "No fixed shift" ? "" : activeShifts.find(item => shiftLabel(item)===value)?.id ?? "")}/>
      <label className="field"><span>Optional capacity</span><input className="field__control" type="number" min="1" max="10000" step="1" value={form.capacity} onChange={event => updateField("capacity",event.target.value)} placeholder="e.g. 30"/></label>
      <div className="form-grid"><label className="field"><span>Start date (optional)</span><input className="field__control" type="date" value={form.startsOn} onChange={event => updateField("startsOn",event.target.value)}/></label><label className="field"><span>End date (optional)</span><input className="field__control" type="date" value={form.endsOn} min={form.startsOn || undefined} onChange={event => updateField("endsOn",event.target.value)}/></label></div>
      <label className="field"><span>Notes (optional)</span><textarea className="field__control" rows={3} maxLength={2000} value={form.notes} onChange={event => updateField("notes",event.target.value)} placeholder="Optional batch notes."/></label>
      {formError && <div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Create Planned Section"}</Action></div>
    </div></div>}
  </div>;
}
