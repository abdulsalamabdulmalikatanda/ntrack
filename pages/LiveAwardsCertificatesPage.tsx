import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, StateBlock } from "../components/ui";
import ShiftAwardsAdminWorkspace from "./ShiftAwardsAdminWorkspace";
import {
  getAwardWorkspace, listAwardEligibility, listMyCertificates, getCertificateById,
  getLatestSectionAwardRun, approveSectionAward, issueAwardCertificate, revokeAwardCertificate,
  listAwardAdminNotifications, markAwardAdminNotificationRead, type AwardAdminNotification,
  type AwardSectionOption, type AwardPeriodOption, type AwardEligibilityRow,
} from "../src/services/awardService";

type Props = { role: Role; notify: (message: string) => void };
type CertificateRow = {
  id: string; certificate_number: string; status: string; issued_at: string;
  attendance_percentage: number | null; criteria_snapshot: Record<string, unknown>;
  storage_path: string | null; course_id: string; batch_id: string;
  certificate_title: string; signatory_name: string | null; signatory_designation: string | null;
};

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

const awardTitle = (rank: number) => rank === 1 ? "Outstanding Attendance Award" : rank === 2 ? "Excellent Attendance Award" : "Consistent Attendance Award";

function formatAwardDate(value: string, style: "short" | "long" = "short") {
  return new Intl.DateTimeFormat("en-NG", {
    timeZone: "Africa/Lagos",
    day: "numeric",
    month: style === "long" ? "long" : "short",
    year: "numeric",
  }).format(new Date(value));
}

export default function LiveAwardsCertificatesPage({ role, notify }: Props) {
  const isStudent = role === "Student";
  const [sections, setSections] = useState<AwardSectionOption[]>([]);
  const [awardNotifications, setAwardNotifications] = useState<AwardAdminNotification[]>([]);
  const [periods, setPeriods] = useState<AwardPeriodOption[]>([]);
  const [certificates, setCertificates] = useState<CertificateRow[]>([]);
  const [selectedCertificate, setSelectedCertificate] = useState<CertificateRow | null>(null);
  const [rows, setRows] = useState<AwardEligibilityRow[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState("");
  const [selectedRun, setSelectedRun] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [awardsLoading, setAwardsLoading] = useState(false);
  const [error, setError] = useState("");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [issueTarget, setIssueTarget] = useState<AwardEligibilityRow | null>(null);
  const [signatoryName, setSignatoryName] = useState("");
  const [signatoryDesignation, setSignatoryDesignation] = useState("");

  const selectedSection = useMemo(() => sections.find(item => item.id === selectedSectionId) ?? null, [sections, selectedSectionId]);
  const rankedWinners = useMemo(
    () => rows.filter(row => row.is_eligible && row.rank_position !== null).sort((a, b) => (a.rank_position ?? 99) - (b.rank_position ?? 99)),
    [rows],
  );
  const pendingWinners = rankedWinners.filter(row => row.review_status === "pending" && !row.certificate_number);
  const approvedAwaitingCertificate = rankedWinners.filter(row => row.review_status === "approved" && !row.certificate_number);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (isStudent) {
        setCertificates(await listMyCertificates() as CertificateRow[]);
      } else {
        const [data, notifications] = await Promise.all([getAwardWorkspace(), listAwardAdminNotifications()]);
        setAwardNotifications(notifications);
        // Award review is a completed-Section workspace. Active Sections stay out of this list.
        const availableSections = data.sections.filter(item => item.status === "completed");
        setSections(availableSections);
        setPeriods(data.periods);
        setSelectedSectionId(current => current && availableSections.some(item => item.id === current)
          ? current : (availableSections[0]?.id ?? ""));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load Awards & Certificates.");
    } finally {
      setLoading(false);
    }
  }, [isStudent, selectedSectionId]);

  useEffect(() => { if (isStudent) void load(); }, [load, isStudent]);

  useEffect(() => {
    let cancelled = false;
    const refreshAwards = async () => {
      if (!selectedSection || selectedSection.status !== "completed" || !selectedSection.academic_period_id) {
        setSelectedRun("");
        setRows([]);
        setAwardsLoading(false);
        return;
      }
      setAwardsLoading(true);
      try {
        const run = await getLatestSectionAwardRun(selectedSection.id, selectedSection.academic_period_id);
        if (cancelled) return;
        if (!run) {
          setSelectedRun("");
          setRows([]);
          return;
        }
        setSelectedRun(run.id);
        const eligibilityRows = await listAwardEligibility(run.id);
        if (cancelled) return;
        setRows(eligibilityRows);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Unable to load the automatic Section award results.");
      } finally {
        if (!cancelled) setAwardsLoading(false);
      }
    };
    void refreshAwards();
    const timer = window.setInterval(() => { void refreshAwards(); }, 60000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [selectedSection?.id, selectedSection?.academic_period_id, selectedSection?.status]);

  const openAwardNotification = async (item: AwardAdminNotification) => {
    try {
      if (!item.read_at) await markAwardAdminNotificationRead(item.id);
      setAwardNotifications(current => current.map(n => n.id === item.id ? { ...n, read_at: n.read_at ?? new Date().toISOString() } : n));
      setSelectedSectionId(item.batch_id);
      setSelectedRun(item.calculation_run_id);
      setRows(await listAwardEligibility(item.calculation_run_id));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to open this award notification.");
    }
  };

  const approveWinners = async () => {
    if (!pendingWinners.length) return;
    setSaving(true);
    setError("");
    try {
      for (const row of pendingWinners) {
        await approveSectionAward(row.eligibility_id);
      }
      if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      setApprovalOpen(false);
      notify(pendingWinners.length + " attendance award winner(s) approved. You can now issue their certificates.");
    } catch (cause) {
      if (selectedRun) {
        try { setRows(await listAwardEligibility(selectedRun)); } catch { /* keep the original action error */ }
      }
      setError(cause instanceof Error ? cause.message : "Unable to approve the selected award winners.");
    } finally {
      setSaving(false);
    }
  };

  const issueCertificate = async () => {
    if (!issueTarget || !signatoryName.trim() || !signatoryDesignation.trim()) return;
    setSaving(true);
    setError("");
    try {
      const issued = await issueAwardCertificate({
        eligibilityId: issueTarget.eligibility_id,
        signatoryName,
        signatoryDesignation,
      });
      setIssueTarget(null);
      setSignatoryName("");
      setSignatoryDesignation("");
      notify("Certificate " + issued.certificate_number + " issued successfully.");
      try {
        if (selectedRun) setRows(await listAwardEligibility(selectedRun));
      } catch {
        setError("The certificate was issued successfully, but the award list could not be refreshed. Refresh the page to update it.");
      }
      try {
        const certificate = await getCertificateById(issued.certificate_id);
        setSelectedCertificate(certificate as CertificateRow);
      } catch {
        setError("The certificate was issued successfully, but its preview could not be loaded. Refresh the page and open it from the issued register.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to issue this certificate.");
    } finally {
      setSaving(false);
    }
  };

  const openCertificate = async (certificateId: string) => {
    setSaving(true);
    try { setSelectedCertificate(await getCertificateById(certificateId) as CertificateRow); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to open certificate."); }
    finally { setSaving(false); }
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

  if (isStudent) {
    return <div className="live-workspace">
      <div className="hero-row"><div><span className="page-title">My Awards &amp; Certificates</span><span className="page-subtitle">Your officially approved nTells awards and certificates.</span></div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>
      {error && <StateBlock icon="alert" title="Certificates could not be loaded" detail={error}/>}
      {loading ? <StateBlock icon="clock" title="Loading certificates" detail="Checking your issued certificate records."/> :
        certificates.length === 0 ? <StateBlock icon="award" title="No awards issued yet" detail="When an administrator approves an attendance award for your shift, your certificate will appear here."/> :
        <div className="award-gallery">{certificates.map(cert => <div className="card award-card" key={cert.id}>
          <div className="award-seal award-seal--premium"><span className="icon-placeholder">✦</span></div>
          <span className="award-card__eyebrow">nTells · OFFICIAL RECOGNITION</span>
          <strong>{String(cert.criteria_snapshot?.award_name ?? cert.certificate_title ?? "Attendance Award")}</strong>
          <span className="award-card__number">{cert.certificate_number}</span>
          <Badge tone={cert.status === "issued" ? "success" : "danger"}>{cert.status === "issued" ? "Verified certificate" : "Revoked certificate"}</Badge>
          <div className="award-card__details">
            {cert.criteria_snapshot?.award_mode === "shift_attendance_period" ? <>
              <span>Shift: {String(cert.criteria_snapshot?.shift_name ?? "Shift not recorded")}</span>
              <span>Period: {String(cert.criteria_snapshot?.period_name ?? "Attendance award period")}</span>
            </> : <>
              <span>{String(cert.criteria_snapshot?.course_title ?? "Course")}</span>
              <span>{String(cert.criteria_snapshot?.section_name ?? "Section")}</span>
              <span>{String(cert.criteria_snapshot?.academic_period_name ?? "Academic period")}</span>
            </>}
            <span>{cert.attendance_percentage === null ? "Attendance record unavailable" : Number(cert.attendance_percentage).toFixed(1) + "% attendance"}</span>
          </div>
          <span>Issued {formatAwardDate(cert.issued_at)}</span>
          <Action variant="secondary" disabled={cert.status !== "issued"} onClick={() => void openCertificate(cert.id)}>View &amp; print certificate</Action>
        </div>)}</div>}
      {selectedCertificate && <CertificatePreview certificate={selectedCertificate!} onClose={() => setSelectedCertificate(null)}/>} 
    </div>;
  }

  return <ShiftAwardsAdminWorkspace notify={notify} />;

  /* Legacy section-award admin UI retained temporarily for migration reference. */
  const sectionOptions = sections.map(item => ({ value: item.id, label: item.display_name, description: [item.course_code, item.course_title, item.active_student_count + " active student" + (item.active_student_count === 1 ? "" : "s"), /test/i.test(item.display_name) ? "Development/test Section" : periods.find(period => period.id === item.academic_period_id)?.name ?? "Academic period"].filter(Boolean).join(" · ") }));
  return <div className="live-workspace awards-workspace">
    <div className="hero-row">
      <div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Review the top three attendance performers in each Section.</span></div>
      <Action variant="secondary" icon="arrow" onClick={() => void load()} disabled={loading || saving}>Refresh</Action>
    </div>
    {error && <StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}
    {awardNotifications.length > 0 && <section className="card award-notification-panel">
      <div className="award-category-picker__heading">
        <div><h3>Award notifications</h3><p>New alerts appear here when a Section's top three have been calculated.</p></div>
        <Badge tone={awardNotifications.some(item => !item.read_at) ? "warning" : "neutral"}>{awardNotifications.filter(item => !item.read_at).length} unread</Badge>
      </div>
      <div className="award-notification-list">
        {awardNotifications.map(item => <button type="button" className={"award-notification-item" + (!item.read_at ? " is-unread" : "")} key={item.id} onClick={() => void openAwardNotification(item)}>
          <strong>{item.title}</strong><span>{item.message}</span><small>{new Date(item.created_at).toLocaleString("en-NG")}</small>
        </button>)}
      </div>
    </section>}
    <section className="card award-category-picker">
      <div className="award-category-picker__heading">
        <div><h3>Section award results</h3><p>Select a completed Section to review its automatically calculated top attendance performers.</p></div>
      </div>
      {loading ? <StateBlock icon="clock" title="Loading Sections" detail="Reading completed Sections and award results."/> :
        sections.length === 0
          ? <StateBlock icon="award" title="No completed Sections yet" detail="Completed Sections will appear here when the Admin closes a Section and its attendance sessions are finalised."/>
          : <div className="award-category-picker__controls section-award-filters">
              <ModalSelect label="Section" value={selectedSectionId} placeholder="Choose a Section" options={sectionOptions}
                onChange={value => { setSelectedSectionId(value); setSelectedRun(""); setRows([]); }} />
            </div>}
      {selectedSection && <div className="award-category-context"><strong>{selectedSection?.display_name}</strong><span>·</span>{selectedSection?.course_title}<span>·</span>{selectedSection?.active_student_count} active student{selectedSection?.active_student_count === 1 ? "" : "s"}<span>·</span>{periods.find(item => item.id === selectedSection?.academic_period_id)?.name ?? "Academic period"}{/test/i.test(selectedSection?.display_name ?? "") && <Badge tone="warning">Development/test Section</Badge>}</div>}
    </section>
    {selectedSection?.status === "completed" && !selectedRun && <section className="card"><StateBlock icon="clock" title={awardsLoading ? "Checking award results" : "Waiting for attendance finalisation"} detail="Awards will appear once the Section is completed and all relevant attendance sessions have been finalised."/></section>}
    {selectedRun && <section className="card award-performance-panel">
      <div className="award-category-picker__heading">
        <div><h3>Attendance award ranking</h3><p>Top three students for {selectedSection?.display_name ?? "the selected Section"}. Review and approve the results to issue certificates.</p></div>
        <Badge tone={rankedWinners.length ? "success" : "neutral"}>{rankedWinners.length} of 3 positions filled</Badge>
      </div>
      {rankedWinners.length === 0 ? <StateBlock icon="award" title="No award positions available" detail="No students in this Section have finalized attendance records for the selected academic period yet."/> : <>
        <div className="section-award-table-wrap">
          <table className="section-award-table">
            <thead><tr><th>Position</th><th>Student</th><th>Student ID</th><th>Decision</th></tr></thead>
            <tbody>{rankedWinners.map(row => <tr key={row.eligibility_id}>
              <td><strong>{row.rank_position === 1 ? "1st" : row.rank_position === 2 ? "2nd" : "3rd"}</strong><span>{awardTitle(row.rank_position ?? 0)}</span></td>
              <td>{row.student_name}</td>
              <td>{row.student_number}</td>
              <td>{row.certificate_number
                ? <Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Approved · certificate issued" : "Certificate revoked"}</Badge>
                : row.review_status === "approved"
                  ? <Badge tone="success">Approved</Badge>
                  : row.review_status === "excluded"
                    ? <Badge tone="danger">Excluded</Badge>
                    : <Badge tone="warning">Awaiting approval</Badge>}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {pendingWinners.length > 0 && <div className="award-issue-panel">
          <div><strong>Approve the top three</strong><span>Approval confirms the system-ranked winners. You can issue each certificate after confirming the authorised signatory details.</span></div>
          <div className="award-criteria-actions"><Action onClick={() => setApprovalOpen(true)} disabled={saving}>Review and approve awards</Action></div>
        </div>}
        {approvedAwaitingCertificate.length > 0 && <div className="award-issued-register award-awaiting-issue-register">
          <h3>Approved — ready for certificate issuance</h3>
          <p>These winners have been approved. Issue each certificate with the authorised signatory details.</p>
          {approvedAwaitingCertificate.map(row => <div className="award-issued-row" key={row.eligibility_id}>
            <div><strong>{row.student_name}</strong><span>{row.student_number} · {awardTitle(row.rank_position ?? 0)}</span></div>
            <Badge tone="success">Approved</Badge>
            <div className="award-issued-actions"><Action compact onClick={() => { setIssueTarget(row); setSignatoryName(""); setSignatoryDesignation(""); }}>Issue certificate</Action></div>
          </div>)}
        </div>}
        {rankedWinners.some(row => row.certificate_number && row.certificate_status === "issued") && <div className="award-issued-register">
          <h3>Issued attendance awards</h3>
          {rankedWinners.filter(row => row.certificate_number).map(row => <div className="award-issued-row" key={row.eligibility_id}>
            <div><strong>{row.student_name}</strong><span>{row.certificate_number}</span></div>
            <Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>{row.certificate_status === "issued" ? "Issued" : "Revoked"}</Badge>
            {row.certificate_status === "issued" && <div className="award-issued-actions"><Action compact variant="secondary" onClick={() => void openCertificate(row.certificate_id!)} disabled={saving}>View / print</Action><Action compact variant="danger" onClick={() => void revoke(row)} disabled={saving}>Revoke</Action></div>}
          </div>)}
        </div>}
      </>}
    </section>}
    {selectedCertificate && <CertificatePreview certificate={selectedCertificate!} onClose={() => setSelectedCertificate(null)}/>}

    {issueTarget && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setIssueTarget(null); }}>
      <section className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="certificate-issue-title">
        <div className="modal__head"><div><span className="section-title__main" id="certificate-issue-title">Issue attendance certificate</span><span>Confirm the authorised signatory details for {issueTarget?.student_name}.</span></div><button className="icon-action" type="button" onClick={() => setIssueTarget(null)} disabled={saving} aria-label="Close">×</button></div>
        <div className="form-grid">
          <label>Signatory name<input value={signatoryName} onChange={event => setSignatoryName(event.target.value)} placeholder="Full name" maxLength={120} required /></label>
          <label>Signatory designation<input value={signatoryDesignation} onChange={event => setSignatoryDesignation(event.target.value)} placeholder="e.g. Academic Director" maxLength={120} required /></label>
        </div>
        <p className="page-subtitle">The certificate will be recorded as officially issued and appear in the student’s Awards &amp; Certificates page.</p>
        <div className="modal__actions"><Action variant="secondary" onClick={() => setIssueTarget(null)} disabled={saving}>Cancel</Action><Action onClick={() => void issueCertificate()} disabled={saving || !signatoryName.trim() || !signatoryDesignation.trim()}>{saving ? "Issuing…" : "Issue certificate"}</Action></div>
      </section>
    </div>}

    {approvalOpen && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setApprovalOpen(false); }}>
      <section className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="section-award-approval-title">
        <div className="modal__head"><div><span className="section-title__main" id="section-award-approval-title">Approve attendance awards</span><span>{pendingWinners.length} ranked student(s) will be approved. No certificates will be issued yet.</span></div><button className="icon-action" type="button" onClick={() => setApprovalOpen(false)} aria-label="Close">×</button></div>
        <div className="modal__actions"><Action variant="secondary" onClick={() => setApprovalOpen(false)}>Cancel</Action><Action onClick={() => void approveWinners()} disabled={saving}>{saving ? "Approving…" : "Approve winners"}</Action></div>
      </section>
    </div>}
  </div>;
}


function ordinalAwardPosition(rank: number) { return rank === 1 ? "1st" : rank === 2 ? "2nd" : rank === 3 ? "3rd" : rank + "th"; }

function CertificatePreview({ certificate, onClose }: { certificate: CertificateRow; onClose: () => void }) {
  const snapshot = certificate.criteria_snapshot ?? {};
  const studentName = String(snapshot.student_name ?? "Student");
  const studentNumber = String(snapshot.student_number ?? "—");
  const isShiftAward = snapshot.award_mode === "shift_attendance_period";
  const course = isShiftAward ? "Shift attendance" : (snapshot.course_title ? String(snapshot.course_title) : "Course attendance");
  const section = isShiftAward ? String(snapshot.shift_name ?? "Shift not recorded") : (snapshot.section_name ? String(snapshot.section_name) : "Section not recorded");
  const period = String(snapshot.period_name ?? snapshot.academic_period_name ?? "Attendance award period");
  const signatory = certificate.signatory_name ?? String(snapshot.signatory_name ?? "Authorised signatory");
  const designation = certificate.signatory_designation ?? String(snapshot.signatory_designation ?? "");
  const institutionName = String(snapshot.institution_name ?? "nTells");
  return <div className="modal-backdrop certificate-print-overlay">
    <div className="certificate-modal certificate-preview-shell">
      <div className="certificate certificate--premium">
        <div className="certificate__topline"><img className="certificate-brand-logo" src="/ntells-logo.svg" alt="Ntells company logo"/><span>OFFICIAL CERTIFICATE</span><span>{institutionName} · ISSUING BODY</span></div>
        <div className="certificate__ornament" aria-hidden="true"><span>✦</span></div>
        <span className="cert-kicker">CERTIFICATE OF RECOGNITION</span>
        <span className="cert-title">Award of Excellence</span>
        <span className="cert-copy">This certificate is proudly presented to</span>
        <strong className="certificate__student">{studentName}</strong>
        <span className="cert-award">{certificate.certificate_title || String(snapshot.award_name ?? "Attendance Award")}</span>
        <span className="cert-copy">In recognition of verified attendance, punctuality and consistency throughout the award period.</span>
        <div className="certificate__details">
          <div><span>STUDENT ID</span><strong>{studentNumber}</strong></div>
          <div><span>AWARD BASIS</span><strong>{course}</strong></div>
          <div><span>SHIFT</span><strong>{section}</strong></div>
          <div><span>AWARD PERIOD</span><strong>{period}</strong></div>
          <div><span>ATTENDANCE</span><strong>{certificate.attendance_percentage === null ? "—" : Number(certificate.attendance_percentage).toFixed(1) + "%"}</strong></div>
          {snapshot.on_time_percentage !== undefined && <div><span>ON-TIME ATTENDANCE</span><strong>{Number(snapshot.on_time_percentage).toFixed(1)}%</strong></div>}
          {snapshot.rank_position !== undefined && <div><span>AWARD POSITION</span><strong>{ordinalAwardPosition(Number(snapshot.rank_position))}</strong></div>}
          <div><span>DATE ISSUED</span><strong>{formatAwardDate(certificate.issued_at, "long")}</strong></div>
        </div>
        <div className="certificate__footer">
          <div className="certificate__signature"><span className="certificate__signature-line"></span><strong>{signatory}</strong><span>{designation}</span><small>Authorised Signatory</small></div>
          <div className="certificate__verification"><span className="certificate__seal">N</span><strong>{certificate.certificate_number}</strong><span>Verify authenticity online</span><small>{window.location.origin}/verify-certificate/{certificate.certificate_number}</small></div>
        </div>
      </div>
      <div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action icon="download" onClick={() => window.print()}>Print / save as PDF</Action></div>
    </div>
  </div>;
}
