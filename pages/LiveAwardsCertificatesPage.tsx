import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Kpi, SelectControl, StateBlock } from "../components/ui";
import {
  calculateAwardEligibility, createAwardCriteria, getAwardWorkspace, listAwardEligibility, listMyCertificates,
  reviewAwardEligibility, type AwardCriteria, type AwardEligibilityRow, type AwardPeriodOption, type AwardSectionOption, type AwardCourseOption,
} from "../src/services/awardService";

type Props = { role: Role; notify: (message: string) => void };
type CertificateRow = { id: string; certificate_number: string; status: string; issued_at: string; attendance_percentage: number | null; criteria_snapshot: Record<string, unknown>; storage_path: string | null; course_id: string; batch_id: string };
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value + "T12:00:00"));
const numberValue = (value: string) => value.trim() === "" ? null : Number(value);

export default function LiveAwardsCertificatesPage({ role, notify }: Props) {
  const isStudent = role === "Student";
  const [courses, setCourses] = useState<AwardCourseOption[]>([]);
  const [sections, setSections] = useState<AwardSectionOption[]>([]);
  const [periods, setPeriods] = useState<AwardPeriodOption[]>([]);
  const [criteria, setCriteria] = useState<AwardCriteria[]>([]);
  const [certificates, setCertificates] = useState<CertificateRow[]>([]);
  const [rows, setRows] = useState<AwardEligibilityRow[]>([]);
  const [selectedRun, setSelectedRun] = useState("");
  const [selectedCriteria, setSelectedCriteria] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [courseId, setCourseId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [awardName, setAwardName] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<"academic_period" | "custom_range">("academic_period");
  const [fromDate, setFromDate] = useState("");
  const [throughDate, setThroughDate] = useState("");
  const [minimumAttendance, setMinimumAttendance] = useState("");
  const [maximumLate, setMaximumLate] = useState("");
  const [maximumAbsence, setMaximumAbsence] = useState("");
  const [excusedCounts, setExcusedCounts] = useState(false);
  const [reviewReason, setReviewReason] = useState("");

  const activeSections = useMemo(() => sections.filter(item => item.course_id === courseId && item.status === "active"), [sections, courseId]);
  const selectedSection = useMemo(() => sections.find(item => item.id === batchId) ?? null, [sections, batchId]);
  const eligibleRows = useMemo(() => rows.filter(row => row.is_eligible), [rows]);
  const approvedCount = useMemo(() => rows.filter(row => row.review_status === "approved").length, [rows]);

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
    if (!courseId || !batchId || !awardName.trim() || (mode === "academic_period" && !periodId) ||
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
      await createAwardCriteria({
        courseId, batchId, awardName, description, calculationMode: mode,
        academicPeriodId: periodId, fromDate, throughDate,
        minimumAttendance: min, maximumLate: late, maximumAbsence: absent,
        excusedCountsAsPresent: excusedCounts,
      });
      notify("Award criteria saved.");
      setAwardName(""); setDescription(""); setMinimumAttendance(""); setMaximumLate(""); setMaximumAbsence("");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save award criteria."); }
    finally { setSaving(false); }
  };

  const calculate = async (item: AwardCriteria) => {
    setSaving(true); setError("");
    try {
      const result = await calculateAwardEligibility(item.id);
      setSelectedCriteria(item.id);
      await openRun(result.calculation_run_id);
      notify("Eligibility calculated for " + result.result_count + " enrolled students; " + result.eligible_count + " currently meet the criteria.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to calculate eligibility."); }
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
          <Action variant="secondary" disabled={!cert.storage_path || cert.status !== "issued"} onClick={() => notify("The certificate PDF file has not been attached to this record yet.")}>Download certificate</Action>
        </div>)}</div>}
    </div>;
  }

  return <div className="live-workspace">
    <div className="hero-row"><div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Configure criteria, calculate eligibility from finalised attendance, and review students before issuing certificates.</span></div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>
    {error && <StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}
    <div className="kpi-grid">
      <Kpi label="Award criteria" value={String(criteria.length)} change="Configured rules" icon="award" tone="blue"/>
      <Kpi label="Eligible in current review" value={String(eligibleRows.length)} change="Based on latest calculation" icon="check" tone="green"/>
      <Kpi label="Approved for issuance" value={String(approvedCount)} change="Administrator-reviewed students" icon="shield" tone="amber"/>
      <Kpi label="Certificates issued" value="—" change="Issuance workflow is the next stage" icon="file" tone="blue"/>
    </div>
    <div className="card report-filters">
      <div className="section-heading"><div><h3>Create award criteria</h3><p>Use an academic period or a custom date range. At least one eligibility rule is required.</p></div><Badge tone="neutral">Draft criteria</Badge></div>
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
      <div className="hero-actions"><Action onClick={() => void createCriteria()} disabled={saving}>{saving ? "Saving…" : "Save award criteria"}</Action></div>
    </div>
    <div className="card">
      <div className="section-heading"><div><h3>Configured award criteria</h3><p>Calculate eligibility after the relevant sessions have been finalised.</p></div></div>
      {loading ? <StateBlock icon="clock" title="Loading criteria" detail="Reading the award criteria for your authorised Sections."/> :
        criteria.length === 0 ? <StateBlock icon="award" title="No award criteria configured" detail="Create a criterion above to calculate eligible students from real attendance records."/> :
        <div className="table-wrap"><table className="data-table"><thead><tr><th>Award</th><th>Rules</th><th>Calculation</th><th>Action</th></tr></thead><tbody>
          {criteria.map(item => <tr key={item.id}><td><strong>{item.award_name}</strong><small>{sections.find(section => section.id === item.batch_id)?.display_name ?? "Section"}</small></td><td>{item.minimum_attendance_percentage !== null ? "Attendance ≥ " + item.minimum_attendance_percentage + "% · " : ""}{item.maximum_late_count !== null ? "Late ≤ " + item.maximum_late_count + " · " : ""}{item.maximum_absence_count !== null ? "Absent ≤ " + item.maximum_absence_count : ""}</td><td>{item.calculation_mode === "academic_period" ? periods.find(period => period.id === item.academic_period_id)?.name ?? "Academic period" : item.custom_from_date + " to " + item.custom_through_date}</td><td><Action compact onClick={() => void calculate(item)} disabled={saving || !item.is_active}>Calculate eligibility</Action></td></tr>)}
        </tbody></table></div>}
    </div>
    {selectedRun && <div className="card">
      <div className="section-heading"><div><h3>Eligibility review</h3><p>Only finalised attendance records count. Cancelled sessions are excluded; excused records count only when configured.</p></div><Badge tone="success">{eligibleRows.length} eligible</Badge></div>
      {rows.length === 0 ? <StateBlock icon="users" title="No enrolled students found" detail="This Section has no active enrolments for the selected period, or no students with an eligible enrolment window."/> :
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Student</th><th>Attendance</th><th>Present / Late / Absent / Excused</th><th>Eligibility</th><th>Review</th></tr></thead><tbody>
        {rows.map(row => <tr key={row.eligibility_id}><td><strong>{row.student_name}</strong><small>{row.student_number}</small></td><td>{row.attendance_percentage.toFixed(1)}%<small>{row.attendance_total} finalised records</small></td><td>{row.present_count} / {row.late_count} / {row.absent_count} / {row.excused_count}</td><td><Badge tone={row.is_eligible ? "success" : "danger"}>{row.is_eligible ? "Eligible" : "Not eligible"}</Badge></td><td>{!row.is_eligible ? "—" : row.review_status === "pending" ? <div className="hero-actions"><Action compact onClick={() => void review(row,"approved")} disabled={saving}>Approve</Action><Action compact variant="danger" onClick={() => void review(row,"excluded")} disabled={saving || !reviewReason.trim()}>Exclude</Action></div> : <Badge tone={row.review_status === "approved" ? "success" : "neutral"}>{row.review_status}</Badge>}</td></tr>)}
      </tbody></table></div>}
      <div className="form-grid"><label className="full-width">Exclusion reason<input value={reviewReason} onChange={event => setReviewReason(event.target.value)} placeholder="Required when excluding a student"/></label></div>
    </div>}
    <p className="page-subtitle">Eligibility is a saved calculation snapshot. Recalculate after attendance corrections to create a fresh review run. Approval here is a review decision, not certificate issuance.</p>
  </div>;
}
