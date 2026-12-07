import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock, Field } from "../components/ui";
import {
  listAcademicCatalogue,
  manageAcademicCatalogue,
  type ProgrammeRecord,
  type CourseRecord,
  type AcademicPeriodOption,
} from "../src/services/academicCatalogueService";

type Props = { page: "Programmes" | "Courses"; role: Role; notify: (message: string) => void };
type FormState = {
  name: string;
  code: string;
  description: string;
  programmeId: string;
  periodId: string;
  durationWeeks: string;
};
const emptyForm: FormState = { name: "", code: "", description: "", programmeId: "", periodId: "", durationWeeks: "" };

function statusTone(active: boolean): "success" | "neutral" {
  return active ? "success" : "neutral";
}

export default function AcademicCataloguePage({ page, role, notify }: Props) {
  const [programmes, setProgrammes] = useState<ProgrammeRecord[]>([]);
  const [courses, setCourses] = useState<CourseRecord[]>([]);
  const [periods, setPeriods] = useState<AcademicPeriodOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All records");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const isProgrammePage = page === "Programmes";
  const activeProgrammes = useMemo(() => programmes.filter(item => item.is_active), [programmes]);
  const activePeriods = useMemo(() => periods.filter(item => item.status !== "archived"), [periods]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await listAcademicCatalogue();
      setProgrammes(data.programmes);
      setCourses(data.courses);
      setPeriods(data.periods);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the academic catalogue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const openCreate = () => {
    setEditingId(null);
    setForm({ ...emptyForm, programmeId: activeProgrammes[0]?.id ?? "" });
    setFormError("");
    setModalOpen(true);
  };

  const openEditProgramme = (item: ProgrammeRecord) => {
    setEditingId(item.id);
    setForm({ ...emptyForm, name: item.name, code: item.code, description: item.description ?? "" });
    setFormError("");
    setModalOpen(true);
  };

  const openEditCourse = (item: CourseRecord) => {
    setEditingId(item.id);
    setForm({
      name: item.title,
      code: item.code,
      description: item.description ?? "",
      programmeId: item.programme_id,
      periodId: item.default_period_id ?? "",
      durationWeeks: item.duration_weeks ? String(item.duration_weeks) : "",
    });
    setFormError("");
    setModalOpen(true);
  };

  const updateField = (key: keyof FormState, value: string) =>
    setForm(current => ({ ...current, [key]: value }));

  const save = async () => {
    const name = form.name.trim();
    const code = form.code.trim();
    if (name.length < 2 || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(code)) {
      setFormError(isProgrammePage
        ? "Enter a programme name and a valid programme code."
        : "Enter a course title and a valid course code.");
      return;
    }
    const duration = form.durationWeeks.trim() ? Number(form.durationWeeks) : null;
    if (!isProgrammePage && (!form.programmeId || (duration !== null && (!Number.isInteger(duration) || duration < 1 || duration > 520)))) {
      setFormError("Choose a programme and enter a valid course duration, if applicable.");
      return;
    }

    setSaving(true);
    setFormError("");
    try {
      await manageAcademicCatalogue({
        p_action: editingId ? "update" : "create",
        p_entity: isProgrammePage ? "programme" : "course",
        p_record_id: editingId ?? undefined,
        p_name: name,
        p_code: code,
        p_description: form.description.trim() || null,
        p_programme_id: isProgrammePage ? null : form.programmeId,
        p_default_period_id: isProgrammePage ? null : form.periodId || null,
        p_duration_weeks: isProgrammePage ? null : duration,
      });
      setModalOpen(false);
      notify(isProgrammePage
        ? (editingId ? "Programme updated." : "Programme created.")
        : (editingId ? "Course updated." : "Course created."));
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Unable to save this record.");
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (id: string, active: boolean, name: string) => {
    const next = !active;
    if (!window.confirm(next
      ? "Reactivate " + name + "?"
      : "Deactivate " + name + "? Historical academic records will be retained.")) return;
    setError("");
    try {
      await manageAcademicCatalogue({
        p_action: "set_status",
        p_entity: isProgrammePage ? "programme" : "course",
        p_record_id: id,
        p_is_active: next,
      });
      notify(name + (next ? " reactivated." : " deactivated."));
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change this record's status.");
    }
  };

  const programmeRows = useMemo(() => programmes.filter(item => {
    const statusMatch = filter === "All records" || (filter === "Active" ? item.is_active : !item.is_active);
    return statusMatch && [item.name, item.code, item.description ?? ""].join(" ").toLowerCase().includes(search.toLowerCase());
  }), [programmes, filter, search]);

  const courseRows = useMemo(() => courses.filter(item => {
    const programme = programmes.find(candidate => candidate.id === item.programme_id);
    const period = periods.find(candidate => candidate.id === item.default_period_id);
    const statusMatch = filter === "All records" || (filter === "Active" ? item.is_active : !item.is_active);
    return statusMatch && [item.title, item.code, programme?.name ?? "", period?.name ?? ""].join(" ").toLowerCase().includes(search.toLowerCase());
  }), [courses, programmes, periods, filter, search]);

  if (role !== "Admin" && role !== "Super Admin") {
    return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only institutional administrators can manage programmes and courses."/></div>;
  }

  const total = isProgrammePage ? programmes.length : courses.length;
  const activeCount = isProgrammePage ? programmes.filter(item => item.is_active).length : courses.filter(item => item.is_active).length;
  const inactiveCount = total - activeCount;

  return <div className="academic-catalogue-page">
    <div className="hero-row">
      <div>
        <span className="page-title">{page}</span>
        <span className="page-subtitle">{isProgrammePage
          ? "Organise the institution's learning areas. Courses belong to programmes, and records are deactivated rather than deleted."
          : "Manage the courses delivered by each programme. A course can be used in multiple training batches and academic periods."}</span>
      </div>
      <Action icon="plus" onClick={openCreate} disabled={!isProgrammePage && activeProgrammes.length === 0}>
        Create {isProgrammePage ? "Programme" : "Course"}
      </Action>
    </div>

    <div className="kpi-grid">
      <Kpi label={isProgrammePage ? "Total programmes" : "Total courses"} value={String(total)} change="All institution records" icon="book" tone="blue"/>
      <Kpi label="Active" value={String(activeCount)} change="Available for new academic setup" icon="check" tone="green"/>
      <Kpi label="Inactive" value={String(inactiveCount)} change="Historical records retained" icon="clock" tone="amber"/>
      <Kpi label="Academic periods" value={String(periods.length)} change="Managed in Academic Periods" icon="calendar" tone="coral"/>
    </div>

    <div className="status-banner">
      <Icon name="shield"/>
      <div><strong>Institution academic catalogue</strong><span>{isProgrammePage
        ? "Create programmes first. Active courses are linked to one programme."
        : "Each course belongs to one active programme. Its default academic period is optional; individual batches select their own period."}</span></div>
      <Badge tone="success">{role} access</Badge>
    </div>

    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}

    <div className="card directory-card">
      <SectionTitle title={isProgrammePage ? "Programme catalogue" : "Course catalogue"} subtitle={isProgrammePage
        ? "Programme codes are unique within OnTels Academy."
        : "Course codes are unique within OnTels Academy."}
        action={<Action compact variant="secondary" icon="clock" onClick={() => void load()} disabled={loading}>Refresh</Action>}/>
      <div className="toolbar" style={{ marginTop: 14 }}>
        <div className="search editable"><Icon name="search" size={17}/><input aria-label={"Search " + page.toLowerCase()} placeholder={"Search " + page.toLowerCase() + "…"} value={search} onChange={event => setSearch(event.target.value)}/></div>
        <SelectControl options={["All records","Active","Inactive"]} value={filter} onChange={setFilter}/>
      </div>

      {loading ? <StateBlock icon="clock" title={"Loading " + page.toLowerCase()} detail="Retrieving the live academic catalogue."/> :
        isProgrammePage ? (programmeRows.length === 0
          ? <StateBlock icon="book" title={programmes.length ? "No matching programmes" : "No programmes yet"} detail={programmes.length ? "Try another search or filter." : "Create the first programme before adding courses."}/>
          : <div className="academic-catalogue-list">{programmeRows.map(item => <article className="academic-catalogue-row" key={item.id}>
              <div className="academic-catalogue-main"><div className="academic-catalogue-title"><strong>{item.name}</strong><Badge tone={statusTone(item.is_active)}>{item.is_active ? "Active" : "Inactive"}</Badge></div><span className="academic-catalogue-code">{item.code}</span>{item.description && <span className="academic-catalogue-description">{item.description}</span>}</div>
              <div className="academic-catalogue-actions"><Action compact variant="secondary" onClick={() => openEditProgramme(item)}>Edit</Action><Action compact variant="secondary" onClick={() => void toggleStatus(item.id,item.is_active,item.name)}>{item.is_active ? "Deactivate" : "Reactivate"}</Action></div>
            </article>)}</div>)
        : (courseRows.length === 0
          ? <StateBlock icon="book" title={courses.length ? "No matching courses" : "No courses yet"} detail={courses.length ? "Try another search or filter." : "Create a programme first, then add its courses."}/>
          : <div className="academic-catalogue-list">{courseRows.map(item => {
              const programme = programmes.find(candidate => candidate.id === item.programme_id);
              const period = periods.find(candidate => candidate.id === item.default_period_id);
              return <article className="academic-catalogue-row" key={item.id}>
                <div className="academic-catalogue-main"><div className="academic-catalogue-title"><strong>{item.title}</strong><Badge tone={statusTone(item.is_active)}>{item.is_active ? "Active" : "Inactive"}</Badge></div><span className="academic-catalogue-code">{item.code}</span><span className="academic-catalogue-description">{programme?.name ?? "Programme unavailable"} · {period?.name ?? "No default period"}{item.duration_weeks ? " · " + item.duration_weeks + " weeks" : ""}</span>{item.description && <span className="academic-catalogue-description">{item.description}</span>}</div>
                <div className="academic-catalogue-actions"><Action compact variant="secondary" onClick={() => openEditCourse(item)}>Edit</Action><Action compact variant="secondary" onClick={() => void toggleStatus(item.id,item.is_active,item.title)}>{item.is_active ? "Deactivate" : "Reactivate"}</Action></div>
              </article>;
            })}</div>)
      }
    </div>

    <div className="security-note"><Icon name="alert"/><div><strong>Record integrity</strong><span>Programmes and courses are stored in Supabase. Deactivation preserves existing batches, enrolments, timetables and attendance history. Course default periods are suggestions only; each training batch selects its own academic period.</span></div></div>

    {modalOpen && <div className="modal-backdrop"><div className="modal compact-modal academic-catalogue-modal">
      <div className="modal__head"><div><span className="section-title__main">{editingId ? "Edit " : "Create "}{isProgrammePage ? "Programme" : "Course"}</span><span>{isProgrammePage ? "Set up a learning programme." : "Add a course under an active programme."}</span></div><button className="icon-action" type="button" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <Field label={isProgrammePage ? "Programme name" : "Course title"} value={form.name} onChange={value => updateField("name",value)} placeholder={isProgrammePage ? "e.g. Software Development" : "e.g. Web Development"}/>
      <Field label={isProgrammePage ? "Programme code" : "Course code"} value={form.code} onChange={value => updateField("code",value.toUpperCase())} placeholder={isProgrammePage ? "e.g. PRG-TECH" : "e.g. WEB-101"}/>
      {!isProgrammePage && <>
        <SelectControl label="Programme" options={activeProgrammes.map(item => item.name + " · " + item.code)} value={activeProgrammes.find(item => item.id === form.programmeId) ? activeProgrammes.find(item => item.id === form.programmeId)!.name + " · " + activeProgrammes.find(item => item.id === form.programmeId)!.code : ""} onChange={value => updateField("programmeId",activeProgrammes.find(item => item.name + " · " + item.code === value)?.id ?? "")}/>
        <SelectControl label="Default academic period (optional)" options={["No default period",...activePeriods.map(item => item.name + " · " + item.code)]} value={activePeriods.find(item => item.id === form.periodId) ? activePeriods.find(item => item.id === form.periodId)!.name + " · " + activePeriods.find(item => item.id === form.periodId)!.code : "No default period"} onChange={value => updateField("periodId",activePeriods.find(item => item.name + " · " + item.code === value)?.id ?? "")}/>
        <label className="field"><span>Duration in weeks (optional)</span><input className="field__control" type="number" min="1" max="520" step="1" value={form.durationWeeks} onChange={event => updateField("durationWeeks",event.target.value)} placeholder="e.g. 12"/></label>
      </>}
      <label className="field"><span>Description (optional)</span><textarea className="field__control" rows={3} value={form.description} onChange={event => updateField("description",event.target.value)} maxLength={2000} placeholder="Briefly describe this programme or course."/></label>
      {formError && <div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : editingId ? "Save changes" : "Create record"}</Action></div>
    </div></div>}
  </div>;
}
