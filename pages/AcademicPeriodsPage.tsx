import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Kpi, SectionTitle, StateBlock, Icon } from "../components/ui";
import { getOrganisationProfileSettings } from "../src/services/organisationSettingsService";
import {
  changeAcademicPeriodStatus,
  createAcademicPeriod,
  listAcademicPeriods,
  updateAcademicPeriod,
  type AcademicPeriod,
  type AcademicPeriodInput,
  type AcademicPeriodStatus,
} from "../src/services/academicPeriodService";

type Props = { role: "Super Admin" | "Admin"; notify: (message: string) => void };
const emptyForm: AcademicPeriodInput = { name: "", code: "", starts_on: "", ends_on: "" };
const statusTone: Record<AcademicPeriodStatus, "success" | "warning" | "neutral" | "danger"> = {
  planned: "warning", active: "success", completed: "neutral", archived: "danger",
};
const statusLabel: Record<AcademicPeriodStatus, string> = {
  planned: "Planned", active: "Active", completed: "Completed", archived: "Archived",
};

function formatDate(value: string) {
  if (!value) return "—";
  return new Date(value + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function AcademicPeriodsPage({ role, notify }: Props) {
  const [periods, setPeriods] = useState<AcademicPeriod[]>([]);
  const [defaultPeriodId, setDefaultPeriodId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AcademicPeriod | null>(null);
  const [form, setForm] = useState<AcademicPeriodInput>(emptyForm);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [academicPeriods, organisation] = await Promise.all([
        listAcademicPeriods(),
        getOrganisationProfileSettings(),
      ]);
      setPeriods(academicPeriods);
      setDefaultPeriodId(organisation.default_academic_period_id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load academic periods.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const counts = useMemo(() => ({
    total: periods.length,
    active: periods.filter(item => item.status === "active").length,
    planned: periods.filter(item => item.status === "planned").length,
    completed: periods.filter(item => item.status === "completed" || item.status === "archived").length,
  }), [periods]);

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError("");
    setModalOpen(true);
  };
  const openEdit = (period: AcademicPeriod) => {
    setEditing(period);
    setForm({ name: period.name, code: period.code, starts_on: period.starts_on, ends_on: period.ends_on });
    setFormError("");
    setModalOpen(true);
  };
  const updateField = (key: keyof AcademicPeriodInput, value: string) =>
    setForm(current => ({ ...current, [key]: value }));

  const save = async () => {
    const name = form.name.trim();
    const code = form.code.trim();
    if (name.length < 2 || !/^[A-Za-z0-9][A-Za-z0-9_-]{1,31}$/.test(code) || !form.starts_on || !form.ends_on) {
      setFormError("Enter a period name, a valid code, and both dates.");
      return;
    }
    if (form.ends_on < form.starts_on) {
      setFormError("The end date must be on or after the start date.");
      return;
    }
    setSaving(true);
    setFormError("");
    try {
      const input = { ...form, name, code };
      if (editing) await updateAcademicPeriod(editing.id, input);
      else await createAcademicPeriod(input);
      setModalOpen(false);
      notify(editing ? "Academic period updated." : "Academic period created as Planned.");
      await load();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Unable to save this academic period.");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (period: AcademicPeriod, next: AcademicPeriodStatus) => {
    const prompts: Record<string, string> = {
      active: "Activate this academic period? Only one period can be active at a time.",
      completed: "Close this academic period? It will be marked Completed.",
      archived: "Archive this academic period? Archived periods remain in the historical record.",
    };
    if (!window.confirm(prompts[next])) return;
    setError("");
    try {
      await changeAcademicPeriodStatus(period.id, next);
      notify(next === "completed" ? "Academic period closed." : `Academic period ${statusLabel[next].toLowerCase()}.`);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change the academic-period status.");
    }
  };

  return <div className="academic-periods-page">
    <div className="hero-row">
      <div><span className="page-title">Academic Periods</span><span className="page-subtitle">Create and manage the institution's academic calendar. Courses and training batches will be linked to these periods.</span></div>
      {role === "Super Admin" && <Action icon="plus" onClick={openCreate}>Create Academic Period</Action>}
    </div>

    <div className="kpi-grid">
      <Kpi label="Total periods" value={String(counts.total)} change="All recorded periods" icon="calendar" tone="blue"/>
      <Kpi label="Active period" value={String(counts.active)} change="Institution's current period" icon="check" tone="green"/>
      <Kpi label="Planned" value={String(counts.planned)} change="Not yet activated" icon="clock" tone="amber"/>
      <Kpi label="Completed / archived" value={String(counts.completed)} change="Historical periods" icon="file" tone="coral"/>
    </div>

    <div className="status-banner"><Icon name="shield"/><div><strong>{role === "Super Admin" ? "Institution-wide control" : "Read-only academic calendar"}</strong><span>{role === "Super Admin" ? "Create and manage the institution's academic periods. Period changes are recorded in Audit Logs." : "View the institution's academic periods and their dates and statuses. Only the Super Admin can create, edit, activate, close or archive periods."}</span></div><Badge tone={role === "Super Admin" ? "success" : "neutral"}>{role}</Badge></div>

    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<button type="button" onClick={() => void load()}>Retry</button></div>}

    <div className="card directory-card academic-periods-card">
      <SectionTitle title="Academic calendar" subtitle="Periods are retained for historical course, batch, enrolment and attendance records." action={<Action variant="secondary" icon="clock" onClick={() => void load()} disabled={loading}>Refresh</Action>}/>
      {loading ? <StateBlock icon="clock" title="Loading academic periods" detail="Retrieving records from the OnTels Academy database."/> :
        periods.length === 0 ? <StateBlock icon="calendar" title="No academic periods yet" detail="Create the institution's first academic period. No sample periods have been added."/> :
        <div className="academic-period-list">
          {periods.map(period => <article className="academic-period-row" key={period.id}>
            <div className="academic-period-main">
              <div className="academic-period-title"><strong>{period.name}</strong><Badge tone={statusTone[period.status]}>{statusLabel[period.status]}</Badge>{defaultPeriodId === period.id && <Badge tone="info">Institution default</Badge>}</div>
              <span className="academic-period-code">{period.code}</span>
              <span className="academic-period-dates">{formatDate(period.starts_on)} <span>to</span> {formatDate(period.ends_on)}</span>
            </div>
            <div className="academic-period-actions">
              {role === "Super Admin" && <>
                {(period.status === "planned" || period.status === "active") && <Action compact variant="secondary" onClick={() => openEdit(period)}>Edit</Action>}
                {period.status === "planned" && <Action compact onClick={() => void changeStatus(period, "active")}>Activate</Action>}
                {period.status === "active" && <Action compact onClick={() => void changeStatus(period, "completed")}>Close Period</Action>}
                {(period.status === "planned" || period.status === "completed") && <Action compact variant="secondary" onClick={() => void changeStatus(period, "archived")}>Archive</Action>}
              </>}
            </div>
          </article>)}
        </div>
      }
    </div>
    <div className="security-note"><Icon name="alert"/><div><strong>Academic-period rules</strong><span>{role === "Super Admin" ? "A new period starts as Planned. Only one period may be Active at a time. Closing a period marks it Completed; archiving preserves it for historical reference. Periods are not deleted because other academic records may depend on them." : "These records are provided for planning and reference. Changes to the academic calendar are managed centrally by the Super Admin."}</span></div></div>

    {role === "Super Admin" && modalOpen && <div className="modal-backdrop"><div className="modal compact-modal academic-period-modal">
      <div className="modal__head"><div><span className="section-title__main">{editing ? "Edit Academic Period" : "Create Academic Period"}</span><span>{editing ? "Update the period details before it becomes active." : "New periods are saved as Planned until activated."}</span></div><button className="icon-action" type="button" onClick={() => setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <label className="field"><span>Academic period name</span><input className="field__control" value={form.name} onChange={event => updateField("name", event.target.value)} placeholder="e.g. 2026/2027 Academic Session" maxLength={120}/></label>
      <label className="field"><span>Period code</span><input className="field__control" value={form.code} onChange={event => updateField("code", event.target.value.toUpperCase())} placeholder="e.g. 2026-2027" maxLength={32}/><small>Use letters, numbers, hyphens or underscores. Codes must be unique.</small></label>
      <div className="form-grid"><label className="field"><span>Start date</span><input className="field__control" type="date" value={form.starts_on} onChange={event => updateField("starts_on", event.target.value)}/></label><label className="field"><span>End date</span><input className="field__control" type="date" value={form.ends_on} min={form.starts_on || undefined} onChange={event => updateField("ends_on", event.target.value)}/></label></div>
      {formError && <div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={() => void save()} disabled={saving}>{saving ? "Saving…" : editing ? "Save Changes" : "Create Period"}</Action></div>
    </div></div>}
  </div>;
}
