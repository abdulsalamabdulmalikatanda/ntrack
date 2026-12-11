import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, StateBlock } from "../components/ui";
import {
  calculateAwardEligibility, createAwardCriteria, updateAwardCriteria, getAwardWorkspace, listAwardEligibility, listMyCertificates, issueAwardCertificate, revokeAwardCertificate,
  type AwardCriteria, type AwardEligibilityRow, type AwardPeriodOption, type AwardCourseOption, type AwardSectionOption,
} from "../src/services/awardService";

type Props = { role: Role; notify: (message: string) => void };
type CertificateRow = { id: string; certificate_number: string; status: string; issued_at: string; attendance_percentage: number | null; criteria_snapshot: Record<string, unknown>; storage_path: string | null; course_id: string; batch_id: string; certificate_title: string; signatory_name: string | null; signatory_designation: string | null };
const numberValue = (value: string) => value.trim() === "" ? null : Number(value);

type ModalSelectOption = { value: string; label: string; description?: string };
function ModalSelect({ label, value, options, placeholder, onChange, searchable = true }: {
  label: string; value: string; options: ModalSelectOption[]; placeholder: string;
  onChange: (value: string) => void; searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = options.find(option => option.value === value);
  const filtered = options.filter(option => (option.label + " " + (option.description ?? "")).toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="award-modal-select">
    <span className="award-modal-select__label">{label}</span>
    <button type="button" className="award-modal-select__trigger" onClick={() => { setQuery(""); setOpen(true); }} aria-haspopup="dialog" aria-expanded={open}>
      <span className={selected ? "" : "is-placeholder"}>{selected?.label ?? placeholder}</span>
      <span className="award-modal-select__chevron" aria-hidden="true">⌄</span>
    </button>
    {open && <div className="award-picker-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="award-picker-modal" role="dialog" aria-modal="true" aria-label={label + " options"}>
        <div className="award-picker-modal__header">
          <div><span className="award-picker-modal__eyebrow">Select an option</span><h3>{label}</h3></div>
          <button type="button" className="award-picker-modal__close" onClick={() => setOpen(false)} aria-label="Close">×</button>
        </div>
        {searchable && <input autoFocus className="award-picker-modal__search" value={query} onChange={event => setQuery(event.target.value)} placeholder={"Search " + label.toLowerCase() + "…"} />}
        <div className="award-picker-modal__options">
          {filtered.length ? filtered.map(option => <button type="button" key={option.value} className={"award-picker-modal__option" + (option.value === value ? " is-selected" : "")} onClick={() => { onChange(option.value); setOpen(false); }}>
            <span><strong>{option.label}</strong>{option.description && <small>{option.description}</small>}</span>
            {option.value === value && <span className="award-picker-modal__check">✓</span>}
          </button>) : <p className="award-picker-modal__empty">No matching options found.</p>}
        </div>
        <div className="award-picker-modal__footer"><span>{filtered.length} option{filtered.length === 1 ? "" : "s"}</span><button type="button" onClick={() => setOpen(false)}>Close</button></div>
      </section>
    </div>}
  </div>;
}


export default function LiveAwardsCertificatesPage({ role, notify }: Props) {
  const isStudent = role === "Student";
  const [courses, setCourses] = useState<AwardCourseOption[]>([]);
  const [sections, setSections] = useState<AwardSectionOption[]>([]);
  const [periods, setPeriods] = useState<AwardPeriodOption[]>([]);
  const [criteria, setCriteria] = useState<AwardCriteria[]>([]);
  const [certificates, setCertificates] = useState<CertificateRow[]>([]);
  const [selectedCertificate, setSelectedCertificate] = useState<CertificateRow | null>(null);
  const [rows, setRows] = useState<AwardEligibilityRow[]>([]);
  const [selectedEligibilityIds, setSelectedEligibilityIds] = useState<string[]>([]);
  const [selectedRun, setSelectedRun] = useState("");
  const [selectedCriteriaId, setSelectedCriteriaId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [managementOpen, setManagementOpen] = useState(false);
  const [courseId, setCourseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [awardName, setAwardName] = useState("");
  const [editingCriteriaId, setEditingCriteriaId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"academic_period" | "custom_range">("academic_period");
  const [fromDate, setFromDate] = useState("");
  const [throughDate, setThroughDate] = useState("");
  const [minimumAttendance, setMinimumAttendance] = useState("");
  const [maximumLate, setMaximumLate] = useState("");
  const [maximumAbsence, setMaximumAbsence] = useState("");
  const [excusedCounts, setExcusedCounts] = useState(false);
  const [signatoryName, setSignatoryName] = useState("");
  const [signatoryDesignation, setSignatoryDesignation] = useState("");

  const activeSections = useMemo(() => sections.filter(item => item.course_id === courseId && item.status === "active"), [sections, courseId]);
  const selectedCriteria = useMemo(() => criteria.find(item => item.id === selectedCriteriaId) ?? null, [criteria, selectedCriteriaId]);
  const eligibleRows = useMemo(() => rows.filter(row => row.is_eligible && row.review_status !== "excluded").sort((a, b) => a.student_name.localeCompare(b.student_name)), [rows]);
  const selectedRows = useMemo(() => eligibleRows.filter(row => selectedEligibilityIds.includes(row.eligibility_id)), [eligibleRows, selectedEligibilityIds]);
  const issuableSelected = selectedRows.filter(row => !row.certificate_number);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (isStudent) {
        const result = await listMyCertificates();
        setCertificates(result as CertificateRow[]);
      } else {
        const data = await getAwardWorkspace();
        setCourses(data.courses);
        setSections(data.sections);
        setPeriods(data.periods);
        setCriteria(data.criteria);
        setSelectedCriteriaId(current => current && data.criteria.some(item => item.id === current)
          ? current
          : (data.criteria.find(item => item.is_active)?.id ?? data.criteria[0]?.id ?? ""));
        if (!courseId && data.courses.length) setCourseId(data.courses.find(item => item.is_active)?.id ?? data.courses[0].id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Awards & Certificates.");
    } finally {
      setLoading(false);
    }
  }, [isStudent, courseId]);

  useEffect(() => { void load(); }, [load]);

  const openRun = async (runId: string) => {
    setSelectedRun(runId);
    setSaving(true);
    setError("");
    try {
      setRows(await listAwardEligibility(runId));
      setSelectedEligibilityIds([]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load eligibility results.");
    } finally {
      setSaving(false);
    }
  };

  const createCriteria = async () => {
    const min = numberValue(minimumAttendance);
    const late = numberValue(maximumLate);
    const absent = numberValue(maximumAbsence);
    const organisationId = sections.find(item => item.id === batchId)?.organisation_id ?? "";
    if (!organisationId || !courseId || !batchId || !awardName.trim() ||
      (mode === "academic_period" && !periodId) ||
      (mode === "custom_range" && (!fromDate || !throughDate || fromDate > throughDate)) ||
      (min === null && late === null && absent === null) ||
      (min !== null && (!Number.isFinite(min) || min < 0 || min > 100)) ||
      (late !== null && (!Number.isInteger(late) || late < 0)) ||
      (absent !== null && (!Number.isInteger(absent) || absent < 0))) {
      setError("Complete the award name, course, Section, date basis and at least one valid eligibility rule.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const criteriaInput = {
        organisationId, courseId, batchId, awardName, description, calculationMode: mode,
        academicPeriodId: periodId, fromDate, throughDate,
        minimumAttendance: min, maximumLate: late, maximumAbsence: absent,
        excusedCountsAsPresent: excusedCounts,
      };
      const wasEditing = Boolean(editingCriteriaId);
      if (editingCriteriaId) await updateAwardCriteria({ id: editingCriteriaId, ...criteriaInput });
      else await createAwardCriteria(criteriaInput);
      notify(wasEditing ? "Award criteria updated. Previous calculation snapshots and issued certificates remain unchanged." : "Award category created.");
      setEditingCriteriaId(null);
      setAwardName("");
      setDescription("");
      setMinimumAttendance("");
      setMaximumLate("");
      setMaximumAbsence("");
      setSelectedCriteriaId("");
      setManagementOpen(false);
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save award criteria.");
    } finally {
      setSaving(false);
    }
  };

  const editCriteria = (item: AwardCriteria) => {
    setManagementOpen(true);
    setEditingCriteriaId(item.id);
    setAwardName(item.award_name);
    setDescription(item.description ?? "");
    setCourseId(item.course_id);
    setBatchId(item.batch_id);
    setMode(item.calculation_mode);
    setPeriodId(item.academic_period_id ?? "");
    setFromDate(item.custom_from_date ?? "");
    setThroughDate(item.custom_through_date ?? "");
    setMinimumAttendance(item.minimum_attendance_percentage === null ? "" : String(item.minimum_attendance_percentage));
    setMaximumLate(item.maximum_late_count === null ? "" : String(item.maximum_late_count));
    setMaximumAbsence(item.maximum_absence_count === null ? "" : String(item.maximum_absence_count));
    setExcusedCounts(item.excused_counts_as_present);
    document.getElementById("award-criteria-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const calculate = async (item: AwardCriteria) => {
    setSaving(true);
    setError("");
    setSelectedCriteriaId(item.id);
    try {
      const result = await calculateAwardEligibility(item.id);
      await openRun(result.calculation_run_id);
      notify("Attendance performance calculated for " + result.result_count + " enrolled students; " + result.eligible_count + " currently meet the award rules.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to calculate eligibility.");
    } finally {
      setSaving(false);
    }
  };

  const revoke = async (row: AwardEligibilityRow) => {
    if (!row.certificate_id) return;
    const reason = window.prompt("Enter the reason for revoking certificate " + row.certificate_number + ":");
    if (!reason?.trim()) return;
    setSaving(true);
    setError("");
    try {
      await revokeAwardCertificate(row.certificate_id, reason);
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      notify("Certificate " + row.certificate_number + " has been revoked.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to revoke certificate.");
    } finally {
      setSaving(false);
    }
  };

  const issueSelected = async () => {
    if (!signatoryName.trim() || !signatoryDesignation.trim()) {
      setError("Enter the authorised signatory name and designation before issuing.");
      return;
    }
    if (!issuableSelected.length) return;
    setSaving(true);
    setError("");
    try {
      for (const row of issuableSelected) {
        await issueAwardCertificate({ eligibilityId: row.eligibility_id, signatoryName, signatoryDesignation });
      }
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(issuableSelected.length + " certificates issued successfully.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to issue the selected certificates.");
    } finally {
      setSaving(false);
    }
  };

  if (isStudent) {
    return <div className="live-workspace">
      <div className="hero-row"><div><span className="page-title">My Awards &amp; Certificates</span><span className="page-subtitle">Your officially issued OnTells Academy certificates.</span></div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>
      {error && <StateBlock icon="alert" title="Certificates could not be loaded" detail={error}/>}
      {loading ? <StateBlock icon="clock" title="Loading certificates" detail="Checking your issued certificate records."/> :
        certificates.length === 0 ? <StateBlock icon="award" title="No certificates issued yet" detail="When an authorised administrator issues a certificate to you, it will appear here."/> :
        <div className="award-gallery">{certificates.map(cert => <div className="card award-card" key={cert.id}>
          <div className="award-seal"><span className="icon-placeholder">N</span></div>
          <strong>{String(cert.criteria_snapshot?.award_name ?? "Certificate of Achievement")}</strong>
          <span>{cert.certificate_number}</span>
          <Badge tone={cert.status === "issued" ? "success" : "danger"}>{cert.status === "issued" ? "Verified record" : "Revoked"}</Badge>
          <span>Issued {new Date(cert.issued_at).toLocaleDateString("en-NG")}</span>
          {cert.attendance_percentage !== null && <span>Attendance: {Number(cert.attendance_percentage).toFixed(1)}%</span>}
          <Action variant="secondary" disabled={cert.status !== "issued"} onClick={() => setSelectedCertificate(cert)}>View &amp; print certificate</Action>
        </div>)}</div>}
      {selectedCertificate && <div className="modal-backdrop certificate-print-overlay"><div className="certificate-modal">
        <div className="certificate">
          <img className="certificate-brand-logo" src="/ntells-logo.svg" alt="Ntells company logo"/><span className="cert-kicker">Issued by Ntells · OnTells Academy</span>
          <span className="cert-title">Certificate of Achievement</span>
          <span className="cert-copy">This certificate is proudly presented to</span>
          <strong>{String(selectedCertificate.criteria_snapshot?.student_name ?? "Student")}</strong>
          <span className="cert-award">{selectedCertificate.certificate_title}</span>
          <span className="cert-copy">{String(selectedCertificate.criteria_snapshot?.description ?? "In recognition of meeting the Academy's award criteria.")}</span>
          <span className="cert-copy">Student ID: {String(selectedCertificate.criteria_snapshot?.student_number ?? "—")} · {String(selectedCertificate.criteria_snapshot?.course_title ?? "Course")}</span>
          <span className="cert-copy">{String(selectedCertificate.criteria_snapshot?.academic_period_name ?? "Custom award period")} · Attendance: {selectedCertificate.attendance_percentage === null ? "—" : Number(selectedCertificate.attendance_percentage).toFixed(1) + "%"}</span>
          <span className="cert-copy">Verify: {window.location.origin}/verify-certificate/{selectedCertificate.certificate_number}</span>
          <div className="cert-meta"><span>{selectedCertificate.signatory_name ?? String(selectedCertificate.criteria_snapshot?.signatory_name ?? "Authorised signatory")}<br/>{selectedCertificate.signatory_designation ?? String(selectedCertificate.criteria_snapshot?.signatory_designation ?? "")}</span><span>{selectedCertificate.certificate_number}<br/>Issued {new Date(selectedCertificate.issued_at).toLocaleDateString("en-NG")}<br/>Issued by Ntells</span></div>
        </div>
        <div className="modal__actions"><Action variant="secondary" onClick={() => setSelectedCertificate(null)}>Close</Action><Action icon="download" onClick={() => window.print()}>Print / save PDF</Action></div>
      </div></div>}
    </div>;
  }

  return <div className="live-workspace awards-workspace">
    <div className="hero-row">
      <div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Calculate eligibility, prepare certificates and issue recognition.</span></div>
      <Action variant="secondary" icon="arrow" onClick={() => void load()} disabled={loading || saving}>Refresh</Action>
    </div>
    {error && <StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}

    <section className="card award-category-picker">
      <div className="award-category-picker__heading">
        <div><h3>Award category</h3><p>Select the award you want the system to calculate.</p></div>
        <Action compact variant="secondary" onClick={() => { setManagementOpen(value => !value); setEditingCriteriaId(null); }}>
          {managementOpen ? "Close settings" : "Manage categories"}
        </Action>
      </div>
      {loading ? <StateBlock icon="clock" title="Loading award categories" detail="Reading configured award categories."/> :
        criteria.length === 0 ? <StateBlock icon="award" title="No award categories yet" detail="Create an award category in settings to begin."/> :
        <div className="award-category-picker__controls">
          <ModalSelect label="Award category" value={selectedCriteriaId} placeholder="Choose an award category"
            options={criteria.map(item => ({ value: item.id, label: item.award_name, description: (sections.find(section => section.id === item.batch_id)?.display_name ?? "Award category") + (item.is_active ? "" : " · Inactive") }))}
            onChange={value => { setSelectedCriteriaId(value); setSelectedRun(""); setRows([]); setSelectedEligibilityIds([]); }} />
          <Action onClick={() => selectedCriteria && void calculate(selectedCriteria)} disabled={!selectedCriteria || saving || !selectedCriteria.is_active}>
            {saving ? "Calculating…" : "Calculate eligibility"}
          </Action>
        </div>}
      {selectedCriteria && <p className="award-category-context">
        {sections.find(item => item.id === selectedCriteria.batch_id)?.display_name ?? "Section"}
        <span>·</span>
        {selectedCriteria.calculation_mode === "academic_period"
          ? periods.find(item => item.id === selectedCriteria.academic_period_id)?.name ?? "Academic period"
          : (selectedCriteria.custom_from_date ?? "") + " – " + (selectedCriteria.custom_through_date ?? "")}
      </p>}
    </section>

    {managementOpen && <section className="card award-category-management" id="award-criteria-editor">
      <div className="award-category-picker__heading">
        <div><h3>{editingCriteriaId ? "Edit award category" : "Award settings"}</h3><p>Set the award title, certificate description and eligibility rules here.</p></div>
        <Action compact variant="secondary" onClick={() => { setManagementOpen(false); setEditingCriteriaId(null); }}>Done</Action>
      </div>
      {criteria.length > 0 && <div className="award-category-list">
        {criteria.map(item => <div className="award-category-list__row" key={item.id}>
          <div><strong>{item.award_name}</strong><span>{sections.find(section => section.id === item.batch_id)?.display_name ?? "Section"} · {item.is_active ? "Active" : "Inactive"}</span></div>
          <Action compact variant="secondary" onClick={() => editCriteria(item)} disabled={saving}>Edit</Action>
        </div>)}
      </div>}
      <div className="award-editor-divider"/>
      <div className="form-grid">
        <label>Certificate / award title<input value={awardName} onChange={event => setAwardName(event.target.value)} placeholder="e.g. Certificate of Completion"/></label>
        <ModalSelect label="Course" value={courseId} placeholder="Choose a course" options={courses.filter(item => item.is_active).map(item => ({ value: item.id, label: item.title, description: item.code }))} onChange={value => { setCourseId(value); setBatchId(""); }} />
        <ModalSelect label="Section" value={batchId} placeholder="Choose a section" options={activeSections.map(item => ({ value: item.id, label: item.display_name, description: item.status === "active" ? "Active section" : item.status }))} onChange={value => { setBatchId(value); const section = sections.find(item => item.id === value); if (section?.academic_period_id) setPeriodId(section.academic_period_id); }} />
        <ModalSelect label="Calculation basis" value={mode} placeholder="Choose a calculation basis" searchable={false} options={[{ value: "academic_period", label: "Academic period", description: "Use a saved academic period" }, { value: "custom_range", label: "Custom date range", description: "Choose the start and end dates" }]} onChange={value => setMode(value as "academic_period" | "custom_range")} />
        {mode === "academic_period" ? <ModalSelect label="Academic period" value={periodId} placeholder="Choose an academic period" options={periods.map(item => ({ value: item.id, label: item.name, description: item.code }))} onChange={setPeriodId} /> : <><label>From date<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label><label>Through date<input type="date" value={throughDate} min={fromDate} onChange={event => setThroughDate(event.target.value)}/></label></>}
        <ModalSelect label="Minimum attendance %" value={minimumAttendance} placeholder="Choose the required attendance"
          searchable={false} options={[
            { value: "", label: "No minimum requirement" },
            ...[50, 60, 65, 70, 75, 80, 85, 90, 95, 100].map(value => ({ value: String(value), label: value + "%" })),
          ]} onChange={setMinimumAttendance} />
        <ModalSelect label="Maximum late arrivals" value={maximumLate} placeholder="Choose the allowed late arrivals"
          searchable={false} options={[
            { value: "", label: "No limit" },
            ...[0, 1, 2, 3, 4, 5, 7, 10, 15, 20].map(value => ({ value: String(value), label: value + (value === 1 ? " arrival" : " arrivals") })),
          ]} onChange={setMaximumLate} />
        <ModalSelect label="Maximum absences" value={maximumAbsence} placeholder="Choose the allowed absences"
          searchable={false} options={[
            { value: "", label: "No limit" },
            ...[0, 1, 2, 3, 4, 5, 7, 10, 15, 20].map(value => ({ value: String(value), label: value + (value === 1 ? " absence" : " absences") })),
          ]} onChange={setMaximumAbsence} />
        <ModalSelect label="Count excused records as attendance" value={excusedCounts ? "yes" : "no"} placeholder="Choose yes or no"
          searchable={false} options={[
            { value: "yes", label: "Yes", description: "Excused records count towards attendance." },
            { value: "no", label: "No", description: "Excused records do not count towards attendance." },
          ]} onChange={value => setExcusedCounts(value === "yes")} />
        <ModalSelect label="Certificate description" value={description} placeholder="Choose a description"
          options={[
            { value: "This certificate recognises the successful completion of the programme and achievement of its learning outcomes.", label: "Programme completion", description: "Recognises successful completion and learning outcomes." },
            { value: "Awarded in recognition of outstanding commitment, consistent participation and dedication to learning.", label: "Commitment to learning", description: "Recognises dedication and consistent participation." },
            { value: "Presented in recognition of excellent attendance, active participation and commitment to academic progress.", label: "Attendance and participation", description: "Recognises attendance and active participation." },
            { value: "This certificate is awarded for successfully meeting the attendance and performance requirements for this award.", label: "Award requirements", description: "Recognises meeting the award requirements." },
            { value: "Awarded in recognition of dedication, progress and successful completion of the required course activities.", label: "Course achievement", description: "Recognises progress and course achievement." },
          ]} onChange={setDescription} />
        <label className="full-width">Edit certificate description (optional)<textarea rows={3} value={description} onChange={event => setDescription(event.target.value)} placeholder="Select a description above, then edit the wording here if needed."/></label>
      </div>
      <div className="award-criteria-actions">
        <Action onClick={() => void createCriteria()} disabled={saving}>{saving ? "Saving…" : editingCriteriaId ? "Save changes" : "Create award category"}</Action>
        <Action variant="secondary" onClick={() => setPreviewOpen(true)}>Preview certificate</Action>
        {editingCriteriaId && <Action variant="secondary" onClick={() => { setEditingCriteriaId(null); setAwardName(""); setDescription(""); setMinimumAttendance(""); setMaximumLate(""); setMaximumAbsence(""); }}>Cancel edit</Action>}
      </div>
    </section>}

    {selectedRun && <section className="card award-performance-panel">
      <div className="award-category-picker__heading">
        <div><h3>Eligible students</h3><p>{selectedCriteria?.award_name ?? "Selected award"} · Select students to prepare certificates.</p></div>
        <Badge tone="success">{eligibleRows.length} eligible</Badge>
      </div>
      {eligibleRows.length === 0 ? <StateBlock icon="users" title="No eligible students" detail="No students met the configured award criteria for this calculation."/> : <>
        <div className="award-eligible-list__toolbar">
          <span>{eligibleRows.length} students qualify</span>
          <div>
            <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds(eligibleRows.filter(row => !row.certificate_number).map(row => row.eligibility_id))}>Select all available</Action>
            {selectedEligibilityIds.length > 0 && <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds([])}>Clear selection</Action>}
          </div>
        </div>
        <div className="award-eligible-list">
          {eligibleRows.map(row => <div className="award-eligible-row" key={row.eligibility_id}>
            <div className="award-eligible-row__person">
              {!row.certificate_number && <input aria-label={"Select " + row.student_name} type="checkbox" checked={selectedEligibilityIds.includes(row.eligibility_id)} disabled={saving} onChange={event => setSelectedEligibilityIds(current => event.target.checked ? [...current, row.eligibility_id] : current.filter(id => id !== row.eligibility_id))}/>}
              <div><strong>{row.student_name}</strong><span>{row.student_number}</span></div>
            </div>
            {row.certificate_number
              ? <Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Certificate issued" : "Revoked"}</Badge>
              : <Badge tone="success">Eligible</Badge>}
          </div>)}
        </div>
      </>}
      {issuableSelected.length > 0 && <div className="award-issue-panel">
        <div><strong>Issue certificates</strong><span>{issuableSelected.length} selected student{issuableSelected.length === 1 ? "" : "s"}</span></div>
        <div className="form-grid">
          <label>Authorised signatory name<input value={signatoryName} onChange={event => setSignatoryName(event.target.value)} placeholder="Full name"/></label>
          <label>Signatory designation<input value={signatoryDesignation} onChange={event => setSignatoryDesignation(event.target.value)} placeholder="e.g. Academic Director"/></label>
        </div>
        <div className="award-criteria-actions">
          <Action onClick={() => void issueSelected()} disabled={saving || !signatoryName.trim() || !signatoryDesignation.trim()}>{saving ? "Issuing…" : "Issue selected certificates"}</Action>
          <Action variant="secondary" onClick={() => setSelectedEligibilityIds([])}>Cancel selection</Action>
        </div>
      </div>}
      {eligibleRows.some(row => row.certificate_number) && <div className="award-issued-register">
        <h3>Issued certificates</h3>
        {eligibleRows.filter(row => row.certificate_number).map(row => <div className="award-issued-row" key={row.eligibility_id}>
          <div><strong>{row.student_name}</strong><span>{row.certificate_number}</span></div>
          <Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Issued" : "Revoked"}</Badge>
          {row.certificate_status === "issued" && <Action compact variant="danger" onClick={() => void revoke(row)} disabled={saving}>Revoke</Action>}
        </div>)}
      </div>}
    </section>}

    {previewOpen && <div className="modal-backdrop certificate-print-overlay" role="dialog" aria-modal="true" aria-label="Certificate preview"><div className="certificate-modal">
      <div className="certificate">
        <img className="certificate-brand-logo" src="/ntells-logo.svg" alt="Ntells company logo"/>
        <span className="cert-kicker">Issued by Ntells · OnTells Academy</span>
        <span className="cert-title">Certificate of Achievement</span>
        <span className="cert-copy">This certificate is proudly presented to</span>
        <strong>Student Full Name</strong>
        <span className="cert-award">{awardName.trim() || "Your award title"}</span>
        <span className="cert-copy">{description.trim() || "In recognition of achievement and commitment to learning."}</span>
        <span className="cert-copy">Programme / Course · Section · Academic Period</span>
        <div className="cert-meta"><span>{signatoryName.trim() || "Authorised signatory"}<br/>{signatoryDesignation.trim() || "Designation"}</span><span>Certificate number assigned on issue<br/>Issue date assigned on issue<br/>Issued by Ntells</span></div>
        <span className="cert-copy">A unique verification reference is generated for every issued certificate.</span>
      </div>
      <div className="modal__actions"><Action variant="secondary" onClick={() => setPreviewOpen(false)}>Close preview</Action></div>
    </div></div>}
  </div>;
}
