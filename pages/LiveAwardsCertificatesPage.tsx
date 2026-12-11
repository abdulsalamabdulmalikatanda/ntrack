import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Kpi, StateBlock } from "../components/ui";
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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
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
  const [reviewReason, setReviewReason] = useState("");
  const [signatoryName, setSignatoryName] = useState("");
  const [signatoryDesignation, setSignatoryDesignation] = useState("");

  const activeSections = useMemo(() => sections.filter(item => item.course_id === courseId && item.status === "active"), [sections, courseId]);
  const eligibleRows = useMemo(() => rows.filter(row => row.is_eligible), [rows]);
  const approvedCount = useMemo(() => rows.filter(row => row.review_status === "approved" && !row.certificate_number).length, [rows]);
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
    setLoading(true); setError("");
    try {
      if (isStudent) {
        const result = await listMyCertificates();
        setCertificates(result as CertificateRow[]);
      } else {
        const data = await getAwardWorkspace();
        setCourses(data.courses); setSections(data.sections); setPeriods(data.periods); setCriteria(data.criteria);
        if (!courseId && data.courses.length) setCourseId(data.courses.find(item => item.is_active)?.id ?? data.courses[0].id);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Awards & Certificates.");
    } finally { setLoading(false); }
  }, [isStudent, courseId]);

  useEffect(() => { void load(); }, [load]);

  const openRun = async (runId: string) => {
    setSelectedRun(runId); setSaving(true); setError("");
    try { setRows(await listAwardEligibility(runId)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load eligibility results."); }
    finally { setSaving(false); }
  };

  const createCriteria = async () => {
    const min = numberValue(minimumAttendance), late = numberValue(maximumLate), absent = numberValue(maximumAbsence);
    const organisationId = sections.find(item => item.id === batchId)?.organisation_id ?? "";
    if (!organisationId || !courseId || !batchId || !awardName.trim() || (mode === "academic_period" && !periodId) ||
        (mode === "custom_range" && (!fromDate || !throughDate || fromDate > throughDate)) ||
        (min === null && late === null && absent === null) ||
        (min !== null && (!Number.isFinite(min) || min < 0 || min > 100)) ||
        (late !== null && (!Number.isInteger(late) || late < 0)) ||
        (absent !== null && (!Number.isInteger(absent) || absent < 0))) {
      setError("Complete the award name, course, Section, date basis and at least one valid eligibility rule.");
      return;
    }
    setSaving(true); setError("");
    try {
      const criteriaInput = {
        organisationId,
        courseId, batchId, awardName, description, calculationMode: mode,
        academicPeriodId: periodId, fromDate, throughDate,
        minimumAttendance: min, maximumLate: late, maximumAbsence: absent,
        excusedCountsAsPresent: excusedCounts,
      };
      if (editingCriteriaId) await updateAwardCriteria({ id: editingCriteriaId, ...criteriaInput });
      else await createAwardCriteria(criteriaInput);
      notify(editingCriteriaId ? "Award criteria updated. Previous calculation snapshots and issued certificates remain unchanged." : "Award criteria saved.");
      setEditingCriteriaId(null);
      setAwardName(""); setDescription(""); setMinimumAttendance(""); setMaximumLate(""); setMaximumAbsence("");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save award criteria."); }
    finally { setSaving(false); }
  };

  const editCriteria = (item: AwardCriteria) => {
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
    setSaving(true); setError("");
    try {
      const result = await calculateAwardEligibility(item.id);
      setSelectedEligibilityIds([]);
      await openRun(result.calculation_run_id);
      notify("Eligibility calculated for " + result.result_count + " enrolled students; " + result.eligible_count + " currently meet the criteria.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to calculate eligibility."); }
    finally { setSaving(false); }
  };

  const issue = async (row: AwardEligibilityRow) => {
    if (!signatoryName.trim() || !signatoryDesignation.trim()) { setError("Enter the authorised signatory name and designation before issuing."); return; }
    setSaving(true); setError("");
    try {
      const result = await issueAwardCertificate({ eligibilityId: row.eligibility_id, signatoryName, signatoryDesignation });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      notify("Certificate " + result.certificate_number + " issued for " + row.student_name + ".");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to issue certificate."); }
    finally { setSaving(false); }
  };

  const revoke = async (row: AwardEligibilityRow) => {
    if (!row.certificate_id) return;
    const reason = window.prompt("Enter the reason for revoking certificate " + row.certificate_number + ":");
    if (!reason?.trim()) return;
    setSaving(true); setError("");
    try {
      await revokeAwardCertificate(row.certificate_id, reason);
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      notify("Certificate " + row.certificate_number + " has been revoked.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to revoke certificate."); }
    finally { setSaving(false); }
  };

  const review = async (row: AwardEligibilityRow, status: "approved" | "excluded") => {
    if (status === "excluded" && !reviewReason.trim()) { setError("Enter a reason before excluding a student."); return; }
    setSaving(true); setError("");
    try {
      await reviewAwardEligibility({ eligibilityId: row.eligibility_id, status, reason: status === "excluded" ? reviewReason : undefined });
      setReviewReason("");
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      notify(row.student_name + " marked " + status + " for certificate review.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save the review."); }
    finally { setSaving(false); }
  };

const approveSelected = async () => {
    if (!pendingSelected.length) return;
    setSaving(true); setError("");
    try {
      for (const row of pendingSelected) await reviewAwardEligibility({ eligibilityId: row.eligibility_id, status: "approved" });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(pendingSelected.length + " students approved for certificate review.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to approve the selected students."); }
    finally { setSaving(false); }
  };

  const issueSelected = async () => {
    if (!signatoryName.trim() || !signatoryDesignation.trim()) { setError("Enter the authorised signatory name and designation before issuing."); return; }
    if (!approvedSelected.length) return;
    setSaving(true); setError("");
    try {
      for (const row of approvedSelected) await issueAwardCertificate({ eligibilityId: row.eligibility_id, signatoryName, signatoryDesignation });
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setSelectedEligibilityIds([]);
      notify(approvedSelected.length + " certificates issued successfully.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to issue the selected certificates."); }
    finally { setSaving(false); }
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
          <span className="cert-copy">Verify: {window.location.origin}/verify-certificate/{selectedCertificate.certificate_number}</span><div className="cert-meta"><span>{selectedCertificate.signatory_name ?? String(selectedCertificate.criteria_snapshot?.signatory_name ?? "Authorised signatory")}<br/>{selectedCertificate.signatory_designation ?? String(selectedCertificate.criteria_snapshot?.signatory_designation ?? "")}</span><span>{selectedCertificate.certificate_number}<br/>Issued {new Date(selectedCertificate.issued_at).toLocaleDateString("en-NG")}<br/>Issued by Ntells</span></div>
        </div>
        <div className="modal__actions"><Action variant="secondary" onClick={() => setSelectedCertificate(null)}>Close</Action><Action icon="download" onClick={() => window.print()}>Print / save PDF</Action></div>
      </div></div>}
    </div>; 
  }

  return <div className="live-workspace">
    <div className="hero-row"><div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Configure criteria, calculate eligibility from finalised attendance, and review students before issuing certificates.</span></div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>
    {error && <StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}
    <div className="kpi-grid">
      <Kpi label="Award criteria" value={String(criteria.length)} change="Configured rules" icon="award" tone="blue"/>
      <Kpi label="Eligible in current review" value={String(eligibleRows.length)} change="Based on latest calculation" icon="check" tone="green"/>
      <Kpi label="Approved for issuance" value={String(approvedCount)} change="Administrator-reviewed students" icon="shield" tone="amber"/>
      <Kpi label="Certificates issued" value={String(issuedCount)} change="Issued in this calculation run" icon="file" tone="blue"/>
    </div>
    <div className="card report-filters" id="award-criteria-editor">
      <div className="section-heading"><div><h3>{editingCriteriaId ? "Edit award criteria" : "Create award criteria"}</h3><p>Use an academic period or a custom date range. At least one eligibility rule is required.</p></div><Badge tone="neutral">Draft criteria</Badge></div>
      <div className="form-grid">
        <label>Award title<input value={awardName} onChange={event => setAwardName(event.target.value)} placeholder="e.g. Outstanding Attendance"/></label>
        <label>Course<select value={courseId} onChange={event => { setCourseId(event.target.value); setBatchId(""); }}><option value="">Choose course</option>{courses.filter(item => item.is_active).map(item => <option key={item.id} value={item.id}>{item.code} · {item.title}</option>)}</select></label>
        <label>Section<select value={batchId} onChange={event => { setBatchId(event.target.value); const section = sections.find(item => item.id === event.target.value); if (section?.academic_period_id) setPeriodId(section.academic_period_id); }}><option value="">Choose Section</option>{activeSections.map(item => <option key={item.id} value={item.id}>{item.display_name}</option>)}</select></label>
        <label>Calculation basis<select value={mode} onChange={event => setMode(event.target.value as "academic_period" | "custom_range")}><option value="academic_period">Academic period</option><option value="custom_range">Custom date range</option></select></label>
        {mode === "academic_period" ? <label>Academic period<select value={periodId} onChange={event => setPeriodId(event.target.value)}><option value="">Choose academic period</option>{periods.map((item: AwardPeriodOption) => <option key={item.id} value={item.id}>{item.name} · {item.code}</option>)}</select></label> : <><label>From date<input type="date" value={fromDate} onChange={event => setFromDate(event.target.value)}/></label><label>Through date<input type="date" value={throughDate} min={fromDate} onChange={event => setThroughDate(event.target.value)}/></label></>}
        <label>Minimum attendance %<input type="number" min="0" max="100" step="0.01" value={minimumAttendance} onChange={event => setMinimumAttendance(event.target.value)} placeholder="e.g. 90"/></label>
        <label>Maximum late arrivals<input type="number" min="0" step="1" value={maximumLate} onChange={event => setMaximumLate(event.target.value)} placeholder="No limit"/></label>
        <label>Maximum absences<input type="number" min="0" step="1" value={maximumAbsence} onChange={event => setMaximumAbsence(event.target.value)} placeholder="No limit"/></label>
        <label className="checkbox-field"><input type="checkbox" checked={excusedCounts} onChange={event => setExcusedCounts(event.target.checked)}/> Count excused records as attendance</label>
        <label className="full-width">Description<input value={description} onChange={event => setDescription(event.target.value)} placeholder="Optional description shown in the award record"/></label>
      </div>
      <div className="hero-actions"><Action variant="secondary" onClick={() => setPreviewOpen(true)}>Preview certificate</Action><Action onClick={() => void createCriteria()} disabled={saving}>{saving ? "Saving…" : editingCriteriaId ? "Update award criteria" : "Save award criteria"}</Action>{editingCriteriaId && <Action variant="secondary" onClick={() => { setEditingCriteriaId(null); setAwardName(""); setDescription(""); setMinimumAttendance(""); setMaximumLate(""); setMaximumAbsence(""); }}>Cancel edit</Action>}</div>
    </div>
    <div className="card">
      <div className="section-heading"><div><h3>Configured award criteria</h3><p>Calculate eligibility after the relevant sessions have been finalised.</p></div></div>
      {loading ? <StateBlock icon="clock" title="Loading criteria" detail="Reading the award criteria for your authorised Sections."/> :
        criteria.length === 0 ? <StateBlock icon="award" title="No award criteria configured" detail="Create a criterion above to calculate eligible students from real attendance records."/> :
        <div className="table-wrap"><table className="data-table"><thead><tr><th>Award</th><th>Rules</th><th>Calculation</th><th>Action</th></tr></thead><tbody>
          {criteria.map(item => <tr key={item.id}><td><strong>{item.award_name}</strong><small>{sections.find(section => section.id === item.batch_id)?.display_name ?? "Section"}</small></td><td>{item.minimum_attendance_percentage !== null ? "Attendance ≥ " + item.minimum_attendance_percentage + "% · " : ""}{item.maximum_late_count !== null ? "Late ≤ " + item.maximum_late_count + " · " : ""}{item.maximum_absence_count !== null ? "Absent ≤ " + item.maximum_absence_count : ""}</td><td>{item.calculation_mode === "academic_period" ? periods.find(period => period.id === item.academic_period_id)?.name ?? "Academic period" : item.custom_from_date + " to " + item.custom_through_date}</td><td><div className="award-criteria-actions"><Action compact variant="secondary" onClick={() => editCriteria(item)} disabled={saving}>Edit</Action><Action compact onClick={() => void calculate(item)} disabled={saving || !item.is_active}>Calculate eligibility</Action></div></td></tr>)}
        </tbody></table></div>}
    </div>
    {selectedRun && <div className="card">
      <div className="section-heading"><div><h3>Performance ranking &amp; certificate review</h3><p>Points: present on time = 2, late = 1, absent = 0. Excused sessions are excluded from points. Ties are resolved by attendance rate, fewer late arrivals, then fewer absences. Only finalised sessions count; cancelled sessions are excluded.</p></div><Badge tone="success">{eligibleRows.length} eligible</Badge></div>
      <div className="form-grid"><label>Authorised signatory name<input value={signatoryName} onChange={event => setSignatoryName(event.target.value)} placeholder="Full name"/></label><label>Signatory designation<input value={signatoryDesignation} onChange={event => setSignatoryDesignation(event.target.value)} placeholder="e.g. Academic Director"/></label></div>
      {rows.length === 0 ? <StateBlock icon="users" title="No enrolled students found" detail="This Section has no active enrolments for the selected period, or no students with an eligible enrolment window."/> : <>
        <div className="award-review-toolbar">
          <div><strong>{selectedRows.length} selected</strong><span>Select eligible students for approval or certificate issuance.</span></div>
          <div className="hero-actions">
            <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds(rankedRows.filter(row => row.is_eligible && !row.certificate_number && row.review_status !== "excluded").map(row => row.eligibility_id))}>Select eligible</Action>
            <Action compact variant="secondary" onClick={() => setSelectedEligibilityIds([])}>Clear</Action>
            <Action compact onClick={() => void approveSelected()} disabled={saving || !pendingSelected.length}>Approve selected ({pendingSelected.length})</Action>
            <Action compact onClick={() => void issueSelected()} disabled={saving || !approvedSelected.length || !signatoryName.trim() || !signatoryDesignation.trim()}>Issue selected ({approvedSelected.length})</Action>
          </div>
        </div>
        <div className="table-wrap"><table className="data-table award-ranking-table">
          <thead><tr><th>Rank</th><th>Select</th><th>Student</th><th>Points</th><th>Attendance</th><th>Present / Late / Absent / Excused</th><th>Eligibility</th><th>Review / certificate</th></tr></thead>
          <tbody>{rankedRows.map((row,index) => {
            const points = row.present_count * 2 + row.late_count;
            const possible = (row.present_count + row.late_count + row.absent_count) * 2;
            const canSelect = row.is_eligible && !row.certificate_number && row.review_status !== "excluded";
            const isTopEligible = index === rankedRows.findIndex(item => item.is_eligible);
            return <tr key={row.eligibility_id} className={isTopEligible ? "award-ranking-leader" : ""}>
              <td><strong>#{index+1}</strong>{isTopEligible && <small>Top eligible score</small>}</td>
              <td><input aria-label={"Select " + row.student_name} type="checkbox" checked={selectedEligibilityIds.includes(row.eligibility_id)} disabled={!canSelect} onChange={event => setSelectedEligibilityIds(current => event.target.checked ? [...current,row.eligibility_id] : current.filter(id => id !== row.eligibility_id))}/></td>
              <td><strong>{row.student_name}</strong><small>{row.student_number}</small></td>
              <td><strong>{points}</strong><small>of {possible} possible</small></td>
              <td>{row.attendance_percentage.toFixed(1)}%<small>{row.attendance_total} finalised records</small></td>
              <td>{row.present_count} / {row.late_count} / {row.absent_count} / {row.excused_count}</td>
              <td><Badge tone={row.is_eligible ? "success" : "danger"}>{row.is_eligible ? "Eligible" : "Not eligible"}</Badge></td>
              <td>{row.certificate_number ? <><Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Issued" : "Revoked"}</Badge><small>{row.certificate_number}</small>{row.certificate_status === "issued" && <Action compact variant="danger" onClick={() => void revoke(row)} disabled={saving}>Revoke</Action>}</> : !row.is_eligible ? "—" : row.review_status === "pending" ? <div className="hero-actions"><Action compact onClick={() => void review(row,"approved")} disabled={saving}>Approve</Action><Action compact variant="danger" onClick={() => void review(row,"excluded")} disabled={saving || !reviewReason.trim()}>Exclude</Action></div> : row.review_status === "approved" ? <Action compact onClick={() => void issue(row)} disabled={saving || !signatoryName.trim() || !signatoryDesignation.trim()}>Issue certificate</Action> : <Badge tone="neutral">Excluded</Badge>}</td>
            </tr>;
          })}</tbody>
        </table></div>
      </>}
      <div className="form-grid"><label className="full-width">Exclusion reason<input value={reviewReason} onChange={event => setReviewReason(event.target.value)} placeholder="Required when excluding a student"/></label></div>
    </div>}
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
    <p className="page-subtitle">Eligibility is a saved calculation snapshot. Recalculate after attendance corrections to create a fresh review run. Approved students can be issued a numbered certificate after the authorised signatory is entered. Certificates are immutable after issue except for formal revocation.</p>
  </div>;
}
