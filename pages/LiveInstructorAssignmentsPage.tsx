import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";
import {
  listInstructorAssignmentWorkspace,
  manageSectionInstructorAssignment,
  type SectionInstructorAssignment,
  type SectionAssignmentRole,
  type AssignmentSectionOption,
  type AssignmentCourseOption,
  type AssignmentPeriodOption,
  type InstructorAssignmentWorkspace,
} from "../src/services/instructorAssignmentService";

type Props = { role: Role; notify: (message: string) => void };
const roleLabels: Record<SectionAssignmentRole, string> = { lead: "Lead instructor", assistant: "Assistant instructor" };

export default function LiveInstructorAssignmentsPage({ role, notify }: Props) {
  const [data, setData] = useState<InstructorAssignmentWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [sectionId, setSectionId] = useState("");
  const [instructorId, setInstructorId] = useState("");
  const [assignmentRole, setAssignmentRole] = useState<SectionAssignmentRole>("lead");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data: sessionData } = await getSupabaseClient().auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Your sign-in session has expired. Please sign in again.");
      setData(await listInstructorAssignmentWorkspace(token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load instructor assignments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const sections = data?.sections ?? [];
  const courses = data?.courses ?? [];
  const periods = data?.periods ?? [];
  const instructors = data?.instructors ?? [];
  const assignments = data?.assignments ?? [];
  const assignableSections = useMemo(() => sections.filter(item => item.status === "planned" || item.status === "active"), [sections]);
  const activeInstructors = useMemo(() => instructors.filter(item => item.is_active), [instructors]);
  const selectedSection = sections.find(item => item.id === sectionId);
  const selectedInstructor = instructors.find(item => item.id === instructorId);
  const courseFor = (section: AssignmentSectionOption) => courses.find(item => item.id === section.course_id);
  const periodFor = (section: AssignmentSectionOption) => periods.find(item => item.id === section.academic_period_id);

  const openCreate = () => {
    setSectionId(assignableSections[0]?.id ?? "");
    setInstructorId(activeInstructors[0]?.id ?? "");
    setAssignmentRole("lead");
    setStartsOn("");
    setEndsOn("");
    setFormError("");
    setModalOpen(true);
  };

  const save = async () => {
    if (!selectedSection || !selectedInstructor || !selectedInstructor.is_active) {
      setFormError("Choose an available section and an active instructor.");
      return;
    }
    if (startsOn && endsOn && endsOn < startsOn) {
      setFormError("The assignment end date must be on or after its start date.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      await manageSectionInstructorAssignment({
        p_action: "create",
        p_batch_id: sectionId,
        p_instructor_profile_id: instructorId,
        p_assignment_role: assignmentRole,
        p_starts_on: startsOn || null,
        p_ends_on: endsOn || null,
      });
      setModalOpen(false);
      notify("Instructor assigned to " + selectedSection.display_name + ".");
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Unable to assign this instructor.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item: SectionInstructorAssignment) => {
    const next = item.status === "active" ? "inactive" : "active";
    if (!window.confirm((next === "active" ? "Reactivate" : "Deactivate") + " this instructor assignment? The assignment history will be retained.")) return;
    setError("");
    try {
      await manageSectionInstructorAssignment({ p_action: "set_status", p_assignment_id: item.id, p_status: next });
      notify("Instructor assignment " + next + ".");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update this instructor assignment.");
    }
  };

  const visible = assignments.filter(item => {
    const section = sections.find(value => value.id === item.batch_id);
    const instructor = instructors.find(value => value.id === item.instructor_profile_id);
    const course = section ? courseFor(section) : undefined;
    const period = section ? periodFor(section) : undefined;
    return [section?.display_name ?? "", section?.batch_code ?? "", course?.code ?? "", course?.title ?? "", period?.name ?? "", instructor?.full_name ?? "", instructor?.employee_number ?? "", roleLabels[item.assignment_role], item.status].join(" ").toLowerCase().includes(search.toLowerCase());
  });

  if (role !== "Admin" && role !== "Super Admin") {
    return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only institutional administrators can manage instructor assignments."/></div>;
  }

  const activeCount = assignments.filter(item => item.status === "active").length;
  const leadCount = assignments.filter(item => item.status === "active" && item.assignment_role === "lead").length;

  return <div className="academic-catalogue-page">
    <div className="hero-row">
      <div><span className="page-title">Instructor Assignments</span><span className="page-subtitle">Assign instructors to individual sections. A section can have multiple instructors, with one active lead instructor.</span></div>
      <Action icon="plus" onClick={openCreate} disabled={!assignableSections.length || !activeInstructors.length}>Assign Instructor</Action>
    </div>

    <div className="kpi-grid">
      <Kpi label="Total assignments" value={String(assignments.length)} change="Including inactive history" icon="users" tone="blue"/>
      <Kpi label="Active assignments" value={String(activeCount)} change="Current teaching responsibilities" icon="check" tone="green"/>
      <Kpi label="Lead instructors" value={String(leadCount)} change="Active section leads" icon="award" tone="amber"/>
      <Kpi label="Available instructors" value={String(activeInstructors.length)} change="Active staff accounts" icon="users" tone="coral"/>
    </div>

    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}

    <div className="card directory-card">
      <SectionTitle title="Section instructor directory" subtitle="Assignments are linked to stable section and instructor IDs. Deactivation preserves history." action={<Action compact variant="secondary" icon="clock" onClick={() => void load()} disabled={loading}>Refresh</Action>}/>
      <div className="toolbar" style={{marginTop:14}}>
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search instructor assignments" placeholder="Search instructor, section or course…" value={search} onChange={event => setSearch(event.target.value)}/></div>
        <Badge tone="success">{role} workspace</Badge>
      </div>
      {loading ? <StateBlock icon="clock" title="Loading instructor assignments" detail="Retrieving sections, instructors and assignment history."/> :
        visible.length === 0 ? <StateBlock icon="users" title={assignments.length ? "No matching assignments" : "No instructor assignments yet"} detail={assignments.length ? "Try another search term." : assignableSections.length ? "Assign an active instructor to a section to get started." : "Create a section first. Instructor assignments are attached to sections."}/> :
        <div className="data-table" style={{marginTop:14}}>
          <div className="data-table__head" style={{gridTemplateColumns:"1.2fr 1.3fr 1.1fr .9fr .7fr .7fr"}}><span>Instructor</span><span>Section</span><span>Course / Period</span><span>Role</span><span>Status</span><span>Actions</span></div>
          {visible.map(item => {
            const section = sections.find(value => value.id === item.batch_id);
            const instructor = instructors.find(value => value.id === item.instructor_profile_id);
            const course = section ? courseFor(section) : undefined;
            const period = section ? periodFor(section) : undefined;
            return <div className="data-table__row" key={item.id} style={{gridTemplateColumns:"1.2fr 1.3fr 1.1fr .9fr .7fr .7fr"}}>
              <span><strong className="strong-cell">{instructor?.full_name ?? "Unknown instructor"}</strong><small style={{display:"block",opacity:.65}}>{instructor?.employee_number ?? item.instructor_profile_id}</small></span>
              <span><strong className="strong-cell">{section?.display_name ?? "Unavailable section"}</strong><small style={{display:"block",opacity:.65}}>{section?.batch_code ?? item.batch_id}</small></span>
              <span>{course?.code ?? "—"} · {period?.name ?? "Period unavailable"}</span>
              <span>{roleLabels[item.assignment_role]}</span>
              <span><Badge tone={item.status === "active" ? "success" : "neutral"}>{item.status}</Badge></span>
              <span><Action compact variant="secondary" onClick={() => void changeStatus(item)}>{item.status === "active" ? "Deactivate" : "Reactivate"}</Action></span>
            </div>;
          })}
        </div>
      }
    </div>

    <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Assignment safeguards</strong><span>Only active instructors in the same institution can be assigned. A section can have multiple assistant instructors but only one active lead instructor. All changes are checked by the database and recorded in Audit Logs.</span></div></div>

    {modalOpen && <div className="modal-backdrop"><div className="modal compact-modal">
      <div className="modal__head"><div><span className="section-title__main">Assign Instructor</span><span>Choose a section and the instructor responsible for it.</span></div><button type="button" className="icon-action" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <SelectControl label="Section" options={assignableSections.map(item => item.id + " · " + item.display_name + " · " + (courseFor(item)?.code ?? item.batch_code))} value={selectedSection ? selectedSection.id + " · " + selectedSection.display_name + " · " + (courseFor(selectedSection)?.code ?? selectedSection.batch_code) : ""} onChange={value => setSectionId(value.split(" · ")[0])}/>
      <SelectControl label="Instructor" options={activeInstructors.map(item => item.id + " · " + item.full_name + " · " + (item.employee_number ?? item.email))} value={selectedInstructor ? selectedInstructor.id + " · " + selectedInstructor.full_name + " · " + (selectedInstructor.employee_number ?? selectedInstructor.email) : ""} onChange={value => setInstructorId(value.split(" · ")[0])}/>
      <SelectControl label="Assignment role" options={["Lead instructor","Assistant instructor"]} value={roleLabels[assignmentRole]} onChange={value => setAssignmentRole(value === "Assistant instructor" ? "assistant" : "lead")}/>
      <label className="field"><span>Start date (optional)</span><input className="field__control" type="date" value={startsOn} onChange={event => setStartsOn(event.target.value)}/></label>
      <label className="field"><span>End date (optional)</span><input className="field__control" type="date" min={startsOn || undefined} value={endsOn} onChange={event => setEndsOn(event.target.value)}/></label>
      {formError && <div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : "Save assignment"}</Action></div>
    </div></div>}
  </div>;
}
