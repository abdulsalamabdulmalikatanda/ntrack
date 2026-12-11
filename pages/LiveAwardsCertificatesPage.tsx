import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, StateBlock } from "../components/ui";
import {
  calculateAwardEligibility, createAwardCriteria, updateAwardCriteria, getAwardWorkspace, listAwardEligibility, listMyCertificates, issueAwardCertificate, revokeAwardCertificate,
  reviewAwardEligibility, type AwardCriteria, type AwardEligibilityRow, type AwardPeriodOption, type AwardCourseOption, type AwardSectionOption,
} from "../src/services/awardService";

type Props = { role: Role; notify: (message: string) => void };
type CertificateRow = { id: string; certificate_number: string; status: string; issued_at: string; attendance_percentage: number | null; criteria_snapshot: Record<string, unknown>; storage_path: string | null; course_id: string; batch_id: string; certificate_title: string; signatory_name: string | null; signatory_designation: string | null };
const numberValue = (value: string) => value.trim() === "" ? null : Number(value);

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
  const eligibleRows = useMemo(() => rows.filter(row => row.is_eligible), [rows]);
  const issuedCount = useMemo(() => rows.filter(row => row.certificate_number).length, [rows]);
  const rankedRows = useMemo(() => [...rows].sort((a, b) => {
    const scoreA = a.present_count * 2 + a.late_count;
    const scoreB = b.present_count * 2 + b.late_count;
    return scoreB - scoreA || b.attendance_percentage - a.attendance_percentage || a.late_count - b.late_count || a.absent_count - b.absent_count || a.student_name.localeCompare(b.student_name);
  }), [rows]);
  const selectedRows = useMemo(() => rankedRows.filter(row => selectedEligibilityIds.includes(row.eligibility_id)), [rankedRows, selectedEligibilityIds]);
  const pendingSelected = selectedRows.filter(row => row.is_eligible && row.review_status === "pending" && !row.certificate_number);
  const approvedSelected = selectedRows.filter(row => row.is_eligible && row.review_status === "approved" && !row.certificate_number);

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
        if (data.criteria.length === 0) setManagementOpen(true);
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

  const approveSelected = async () => {
    if (!pendingSelected.length) return;
    setSaving(true);
    setError("");
    try {
      for (const row of pendingSelected) await reviewAwardEligibility({ eligibilityId: row.eligibility_id, status: "approved" });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(pendingSelected.length + " students approved for certificate review.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to approve the selected students.");
    } finally {
      setSaving(false);
    }
  };

  const excludeSelected = async () => {
    if (!pendingSelected.length) return;
    const reason = window.prompt("Enter a reason for excluding the selected students:");
    if (!reason?.trim()) return;
    setSaving(true);
    setError("");
    try {
      for (const row of pendingSelected) await reviewAwardEligibility({ eligibilityId: row.eligibility_id, status: "excluded", reason });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(pendingSelected.length + " students excluded from this award review.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to exclude the selected students.");
    } finally {
      setSaving(false);
    }
  };

  const issueSelected = async () => {
    if (!signatoryName.trim() || !signatoryDesignation.trim()) {
      setError("Enter the authorised signatory name and designation before issuing.");
      return;
    }
    if (!approvedSelected.length) return;
    setSaving(true);
    setError("");
    try {
      for (const row of approvedSelected) await issueAwardCertificate({ eligibilityId: row.eligibility_id, signatoryName, signatoryDesignation });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(approvedSelected.length + " certificates issued successfully.");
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
      <div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Review attendance and manage award recipients.</span></div>
      <Action variant="secondary" icon="arrow" onClick={() => void load()} disabled={loading || saving}>Refresh</Action>
    </div>
    {error && <StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}

    <section className="card award-category-picker">
      <div className="award-category-picker__heading">
        <div><h3>Award category</h3><p>Choose a category to view student attendance performance.</p></div>
        <Action compact variant="secondary" onClick={() => { setManagementOpen(value => !value); setEditingCriteriaId(null); }}>
          {managementOpen ? "Close category settings" : "Manage categories"}
        </Action>
      </div>
      {loading ? <StateBlock icon="clock" title="Loading award categories" detail="Reading your configured award categories."/> :
        criteria.length === 0 ? <StateBlock icon="award" title="No award categories yet" detail="Create an award category to begin reviewing student attendance."/> :
        <div className="award-category-picker__controls">
          <label className="award-category-select">Select category
            <select value={selectedCriteriaId} onChange={event => { setSelectedCriteriaId(event.target.value); setSelectedRun(""); setRows([]); setSelectedEligibilityIds([]); }}>
              {criteria.map(item => <option key={item.id} value={item.id}>{item.award_name}</option>)}
            </select>
          </label>
          <Action onClick={() => selectedCriteria && void calculate(selectedCriteria)} disabled={!selectedCriteria || saving || !selectedCriteria.is_active}>
            {saving ? "Calculating…" : "View attendance performance"}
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
        <div><h3>{editingCriteriaId ? "Edit award category" : "Award category settings"}</h3><p>Category rules are kept here so they do not crowd the student performance screen.</p></div>
        <Action compact variant="secondary" onClick={() => { setManagementOpen(false); setEditingCriteriaId(null); }}>Done</Action>
      </div>
      {criteria.length > 0 && <div className="award-category-list">
        {criteria.map(item => <div className="award-category-list__row" key={item.id}>
          <div><strong>{item.award_name}</strong><span>{sections.find(section => section.id === item.batch_id)?.display_name ?? "Section"} · {item.is_active ? "Active" : "Inactive"}</span></div>
          <Action compact variant="secondary" onClick={() => editCriteria(item)} disabled={saving}>Edit</Action>
        </div>)}
      </div>}
      <div className="award-editor-divider"/>
      <div className="section-heading"><div><h3>{editingCriteriaId ? "Update category rules" : "Create a category"}</h3></div></div>
      <div className="form-grid">
        <label>Award title<input value={awardName} onChange={event => setAwardName(event.target.value)} placeholder="e.g. Outstanding Attendance"/></label>
        <label>Course<select value={courseId} onChange={event => { setCourseId(event.target.value); setBatchId(""); }}><option value="">Choose course</option>{courses.filter(item => item.is_active).map(item => <option key={item.id} value={item.id}>{item.code} · {item.title}</option>)}</select></label>
        <label>Section<select value={batchId} onChange={event => { setBatchId(event.target.value); const section = sections.find(item => item.id === event.target.value); if (section?.academic_period_id) setPeriodId(section.academic_period_id); }}><option value="">Choose Section</option>{activeSections.map(item => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select></label>
        <label>Calculation basis<select value={mode} onChange={event => setMode(event.target.value as "academic_period" | "custom_range")}><option value="academic_period">Academic period</option><option value="custom_range">Custom date range</option></select></label>
        {mode === "academic_period" ? <label>Academic period<select value={periodId} onChange={event => setPeriodId(event.target.value)}><option value="">Choose academic period</option>{periods.map(item => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}</select></label> : <><label>From date<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label><label>Through date<input type="date" value={throughDate} min={fromDate} onChange={event => setThroughDate(event.target.value)}/></label></>}
        <label>Minimum attendance %<input type="number" min="0" max="100" step="0.01" value={minimumAttendance} onChange={event => setMinimumAttendance(event.target.value)} placeholder="e.g. 90"/></label>
        <label>Maximum late arrivals<input type="number" min="0" step="1" value={maximumLate} onChange={event => setMaximumLate(event.target.value)} placeholder="No limit"/></label>
        <label>Maximum absences<input type="number" min="0" step="1" value={maximumAbsence} onChange={event => setMaximumAbsence(event.target.value)} placeholder="No limit"/></label>
        <label className="checkbox-field"><input type="checkbox" checked={excusedCounts} onChange={event => setExcusedCounts(event.target.checked)}/> Count excused records as attendance</label>
        <label className="full-width">Description<input value={description} onChange={event => setDescription(event.target.value)} placeholder="Optional description shown on the certificate"/></label>
      </div>
      <div className="award-criteria-actions">
        <Action onClick={() => void createCriteria()} disabled={saving}>{saving ? "Saving…" : editingCriteriaId ? "Save category changes" : "Create category"}</Action>
        <Action variant="secondary" onClick={() => setPreviewOpen(true)}>Preview certificate</Action>
        {editingCriteriaId && <Action variant="secondary" onClick={() => { setEditingCriteriaId(null); setAwardName(""); setDescription(""); setMinimumAttendance(""); setMaximumLate(""); setMaximumAbsence(""); }}>Cancel edit</Action>}
      </div>
    </section>}

    {selectedRun && <section className="card award-performance-panel">
      <div className="award-category-picker__heading">
        <div><h3>Student attendance performance</h3><p>{selectedCriteria?.award_name ?? "Selected award"} · {rows.length} students reviewed</p></div>
        <Badge tone="success">{eligibleRows.length} eligible</Badge>
      </div>
      {rows.length === 0 ? <StateBlock icon="users" title="No enrolled students found" detail="There are no active enrolments for this award period, or no attendance records to review."/> : <>
        <div className="award-performance-summary">
          <span>{rows.length} students</span><span>{eligibleRows.length} meet the award rules</span><span>{issuedCount} certificates issued</span>
        </div>
        {selectedRows.length > 0 && <div className="award-review-toolbar">
          <div><strong>{selectedRows.length} selected</strong><span>Choose an action for the selected students.</span></div>
          <div className="hero-actions">
            {pendingSelected.length > 0 && <Action compact onClick={() => void approveSelected()} disabled={saving}>Approve ({pendingSelected.length})</Action>}
            {pendingSelected.length > 0 && <Action compact variant="danger" onClick={() => void excludeSelected()} disabled={saving}>Exclude ({pendingSelected.length})</Action>}
            {approvedSelected.length > 0 && <Action compact onClick={() => void issueSelected()} disabled={saving || !signatoryName.trim() || !signatoryDesignation.trim()}>Issue ({approvedSelected.length})</Action>}
            <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds([])}>Clear selection</Action>
          </div>
        </div>}
        {approvedSelected.length > 0 && <div className="award-signatory-fields">
          <p>Authorised signatory details for the selected certificates</p>
          <div className="form-grid">
            <label>Signatory name<input value={signatoryName} onChange={event => setSignatoryName(event.target.value)} placeholder="Full name"/></label>
            <label>Designation<input value={signatoryDesignation} onChange={event => setSignatoryDesignation(event.target.value)} placeholder="e.g. Academic Director"/></label>
          </div>
        </div>}
        <div className="award-student-list">
          <div className="award-student-list__tools">
            <span>Select eligible students</span>
            <div>
              <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds(rankedRows.filter(row => row.is_eligible && !row.certificate_number && row.review_status !== "excluded").map(row => row.eligibility_id))}>Select all eligible</Action>
              {selectedEligibilityIds.length > 0 && <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds([])}>Clear</Action>}
            </div>
          </div>
          {rankedRows.map(row => {
            const canSelect = row.is_eligible && !row.certificate_number && row.review_status !== "excluded";
            return <div className="award-student-row" key={row.eligibility_id}>
              <div className="award-student-row__identity">
                {canSelect && <input aria-label={"Select " + row.student_name} type="checkbox" checked={selectedEligibilityIds.includes(row.eligibility_id)} disabled={saving} onChange={event => setSelectedEligibilityIds(current => event.target.checked ? [...current,row.eligibility_id] : current.filter(id => id !== row.eligibility_id))}/>}
                <div><strong>{row.student_name}</strong><span>{row.student_number}</span></div>
              </div>
              <div className="award-student-row__attendance"><strong>{row.attendance_percentage.toFixed(1)}%</strong><span>Attendance</span></div>
              <div className="award-student-row__breakdown"><span>{row.present_count} present</span><span>{row.late_count} late</span><span>{row.absent_count} absent</span>{row.excused_count > 0 && <span>{row.excused_count} excused</span>}</div>
              <div className="award-student-row__status">
                {row.certificate_number ? <><Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Certificate issued" : "Revoked"}</Badge>{row.certificate_status === "issued" && <Action compact variant="danger" onClick={() => void revoke(row)} disabled={saving}>Revoke</Action>}</> :
                  <Badge tone={!row.is_eligible ? "neutral" : row.review_status === "approved" ? "success" : row.review_status === "excluded" ? "danger" : "warning"}>{!row.is_eligible ? "Not eligible" : row.review_status === "approved" ? "Approved" : row.review_status === "excluded" ? "Excluded" : "Pending review"}</Badge>}
              </div>
            </div>;
          })}
        </div>
      </>}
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
        <span className="cert-copy">Achievement details will be populated from the approved attendance calculation.</span>
        <div className="cert-meta"><span>{signatoryName.trim() || "Authorised signatory"}<br/>{signatoryDesignation.trim() || "Designation"}</span><span>Certificate number assigned on issue<br/>Award date assigned on issue<br/>Issued by Ntells</span></div>
        <span className="cert-copy">Official verification reference is generated when the certificate is issued.</span>
      </div>
      <div className="modal__actions"><Action variant="secondary" onClick={() => setPreviewOpen(false)}>Close preview</Action></div>
    </div></div>}
  </div>;
}
