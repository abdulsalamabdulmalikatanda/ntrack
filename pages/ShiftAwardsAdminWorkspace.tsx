import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, StateBlock } from "../components/ui";
import ShiftAttendanceCertificate from "../components/ShiftAttendanceCertificate";
import {
  getShiftAwardWorkspace, saveShiftAwardSettings, createShiftAwardPeriod,
  calculateShiftAttendanceAwards, listShiftAwardResults, reviewShiftAttendanceAward,
  issueShiftAttendanceAwardCertificate, getLatestShiftAwardRun,
  type ShiftAwardPeriod, type ShiftAwardResult,
} from "../src/services/awardService";

type Props = { notify: (message: string) => void };
type Run = { id: string; calculated_at: string; result_count: number };

const ordinal = (rank: number | null) => rank === 1 ? "1st" : rank === 2 ? "2nd" : rank === 3 ? "3rd" : rank ? rank + "th" : "—";
const awardName = (rank: number | null) => rank === 1 ? "Outstanding Attendance Award" : "Excellent Attendance Award";
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-NG",{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Lagos"}).format(new Date(value+"T12:00:00"));

export default function ShiftAwardsAdminWorkspace({ notify }: Props) {
  const [periods,setPeriods]=useState<ShiftAwardPeriod[]>([]);
  const [selectedId,setSelectedId]=useState("");
  const [periodMonths,setPeriodMonths]=useState(2);
  const [minimum,setMinimum]=useState(5);
  const [startDate,setStartDate]=useState(new Date().toISOString().slice(0,10));
  const [run,setRun]=useState<Run|null>(null);
  const [rows,setRows]=useState<ShiftAwardResult[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [issueTarget,setIssueTarget]=useState<ShiftAwardResult|null>(null);
  const [issueError,setIssueError]=useState("");
  const [signatoryName,setSignatoryName]=useState("");
  const [signatoryDesignation,setSignatoryDesignation]=useState("");
  const [previewRank,setPreviewRank]=useState<1|2|null>(null);
  const downloadCertificatePdf=()=>{
    const source=document.querySelector(".certificate-preview-shell .shift-certificate");
    if(!source){notify("Open a certificate preview before downloading.");return;}
    const printWindow=window.open("","_blank");
    if(!printWindow){notify("Allow pop-ups for NTrack to download the certificate PDF.");return;}
    const stylesheetLinks=Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .map(link=>link.outerHTML).join("\\n");
    const inlineStyles=Array.from(document.querySelectorAll("style"))
      .map(style=>style.outerHTML).join("\\n");
    const printStyles=`
      @page{size:A4 landscape;margin:0}
      *{box-sizing:border-box!important;-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
      html,body{margin:0!important;padding:0!important;width:297mm!important;height:210mm!important;min-width:297mm!important;min-height:210mm!important;background:#fff!important;overflow:hidden!important}
      body{display:block!important}
      .shift-certificate{position:relative!important;display:flex!important;flex-direction:column!important;justify-content:flex-start!important;align-items:center!important;gap:0!important;width:297mm!important;height:210mm!important;min-width:297mm!important;min-height:210mm!important;max-width:297mm!important;max-height:210mm!important;aspect-ratio:auto!important;margin:0!important;padding:13mm 20mm 34mm!important;overflow:hidden!important;border:1px solid #b9cde6!important;border-radius:0!important;box-shadow:none!important;break-inside:avoid!important;page-break-inside:avoid!important}
      .shift-certificate:before{inset:3mm!important}
      .shift-certificate__brand{flex:0 0 auto!important;margin:0 0 3mm!important}
      .shift-certificate__brand img{display:block!important;width:54mm!important;height:19mm!important;max-height:19mm!important;object-fit:contain!important}
      .shift-certificate__brand span{font-size:8pt!important}
      .shift-certificate__rule{flex:0 0 auto!important;margin:2mm 0 3mm!important}
      .shift-certificate__eyebrow{font-size:13pt!important;margin:0!important}
      .shift-certificate h1{font-size:28pt!important;margin:3mm 0!important;line-height:1.1!important}
      .shift-certificate__name-block{flex:0 0 auto!important;margin-top:2mm!important}
      .shift-certificate__presented{font-size:11pt!important;margin-bottom:2mm!important}
      .shift-certificate__recipient{font-size:27pt!important;min-height:13mm!important}
      .shift-certificate__recognition{font-size:11pt!important;line-height:1.4!important;max-width:78%!important;margin:4mm auto 0!important}
      .shift-certificate__footer{position:absolute!important;left:20mm!important;right:20mm!important;bottom:17mm!important;display:grid!important;grid-template-columns:1fr .8fr 1fr!important;align-items:end!important;gap:12mm!important;width:auto!important;margin:0!important}
      .shift-certificate__signature{display:flex!important;flex-direction:column!important;align-items:center!important;gap:2mm!important}
      .shift-certificate__signature span{display:block!important;width:100%!important;height:1px!important;background:#294f7c!important}
      .shift-certificate__signature strong{font-size:10pt!important}
      .shift-certificate__issue{display:flex!important;flex-direction:column!important;gap:2mm!important;padding:0 3mm 1mm!important}
      .shift-certificate__issue small{font-size:8pt!important}
      .shift-certificate__issue strong{font-size:10pt!important}
      .shift-certificate__sample{display:none!important}
      .shift-certificate__accent{pointer-events:none!important}
      @media print{html,body{width:297mm!important;height:210mm!important}.shift-certificate{break-after:avoid!important;page-break-after:avoid!important}}
    `;
    printWindow.onload=()=>{
      const images=Array.from(printWindow.document.images);
      void Promise.all([
        ...images.map(image=>image.decode().catch(()=>undefined)),
        printWindow.document.fonts?.ready??Promise.resolve()
      ]).then(()=>{
        printWindow.focus();
        printWindow.print();
      });
    };
    printWindow.document.open();
    printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>NTrack Attendance Award Certificate</title>${stylesheetLinks}${inlineStyles}<style>${printStyles}</style></head><body>${source.outerHTML}</body></html>`);
    printWindow.document.close();
    printWindow.addEventListener("afterprint",()=>printWindow.close(),{once:true});
  };


  const selected=useMemo(()=>periods.find(p=>p.id===selectedId)??null,[periods,selectedId]);
  const winners=rows.filter(r=>r.is_winner);
  const latestPeriod=periods.reduce<ShiftAwardPeriod|null>((latest,p)=>!latest||p.ends_on>latest.ends_on?p:latest,null);
  const nextPeriodStart=latestPeriod?(()=>{const date=new Date(latestPeriod.ends_on+"T12:00:00");date.setDate(date.getDate()+1);return date.toISOString().slice(0,10);})():null;
  const load=useCallback(async()=>{
    setLoading(true);setError("");
    try{
      const data=await getShiftAwardWorkspace();
      setPeriods(data.periods);setPeriodMonths(data.settings.period_months);setMinimum(data.settings.minimum_expected_shifts);
      setSelectedId(current=>current&&data.periods.some(p=>p.id===current)?current:(data.periods[0]?.id??""));
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to load attendance award settings.");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void load();},[load]);

  const loadSelected=useCallback(async()=>{
    if(!selectedId){setRun(null);setRows([]);return;}
    try{
      const latest=await getLatestShiftAwardRun(selectedId);
      setRun(latest);
      setRows(latest?await listShiftAwardResults(latest.id):[]);
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to load award results.");}
  },[selectedId]);
  useEffect(()=>{void loadSelected();},[loadSelected]);

  const saveSettings=async()=>{
    setSaving(true);setError("");
    try{await saveShiftAwardSettings(periodMonths,minimum);notify("Attendance award settings saved.");await load();}
    catch(cause){setError(cause instanceof Error?cause.message:"Unable to save award settings.");}
    finally{setSaving(false);}
  };
  const createPeriod=async()=>{
    if(!startDate)return;
    setSaving(true);setError("");
    try{
      const created=await createShiftAwardPeriod(startDate);
      notify("Award period created: "+created.name);
      await load();setSelectedId(created.id);
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to create award period.");}
    finally{setSaving(false);}
  };
  const calculate=async()=>{
    if(!selected)return;
    setSaving(true);setError("");
    try{
      const result=await calculateShiftAttendanceAwards(selected.id);
      setRun({id:result.calculation_run_id,calculated_at:new Date().toISOString(),result_count:result.result_count});
      setRows(await listShiftAwardResults(result.calculation_run_id));
      notify("Attendance rankings calculated. "+result.winner_count+" award position result(s) are ready for review.");
      await load();
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to calculate attendance awards.");}
    finally{setSaving(false);}
  };
  const approve=async(row:ShiftAwardResult)=>{
    setSaving(true);setError("");
    try{await reviewShiftAttendanceAward(row.id,"approved");if(run)setRows(await listShiftAwardResults(run.id));notify("Award approved for "+row.student_name+".");}
    catch(cause){setError(cause instanceof Error?cause.message:"Unable to approve this award.");}
    finally{setSaving(false);}
  };
  const issue=async()=>{
    if(!issueTarget||!signatoryName.trim()||!signatoryDesignation.trim())return;
    setSaving(true);setError("");setIssueError("");
    try{
      const result=await issueShiftAttendanceAwardCertificate({resultId:issueTarget.id,signatoryName,signatoryDesignation});
      setIssueTarget(null);setSignatoryName("");setSignatoryDesignation("");
      notify("Certificate "+result.certificate_number+" was saved and verified successfully.");
      if(run){
        try{
          setRows(await listShiftAwardResults(run.id));
        }catch(refreshCause){
          setError("Certificate "+result.certificate_number+" was issued and verified, but the award table could not refresh. Use Refresh to reload the latest certificate status. "+(refreshCause instanceof Error?refreshCause.message:""));
        }
      }
    }catch(cause){
      const message=cause instanceof Error?cause.message:"Unable to issue this certificate. Please try again.";
      setIssueError(message);
      setError("Certificate not issued: "+message);
    }
    finally{setSaving(false);}
  };

  return <div className="live-workspace awards-workspace">
    <div className="hero-row"><div><span className="page-title">Awards &amp; Certificates</span><span className="page-subtitle">Manage attendance award periods and recognise consistent shift attendance.</span></div><Action variant="secondary" icon="arrow" onClick={()=>{void load();void loadSelected();}} disabled={loading||saving}>Refresh</Action></div>
    {error&&<StateBlock icon="alert" title="Awards workspace needs attention" detail={error}/>}
    <section className="card award-category-picker">
      <div className="award-category-picker__heading"><div><h3>Award settings</h3><p>These settings apply to new award periods. Existing periods and issued awards remain unchanged.</p></div><Badge tone="success">Institution settings</Badge></div>
      <div className="form-grid">
        <label>Award period
          <select value={periodMonths} onChange={e=>setPeriodMonths(Number(e.target.value))}>
            {[1,2,3,4,6].map(month=><option key={month} value={month}>{month} {month===1?"month":"months"}</option>)}
          </select>
        </label>
        <label>Minimum expected shifts
          <input type="number" min="1" max="366" value={minimum} onChange={e=>setMinimum(Number(e.target.value))}/>
        </label>
      </div>
      <div className="award-criteria-actions"><Action onClick={()=>void saveSettings()} disabled={saving||minimum<1||minimum>366}>Save award settings</Action></div>
    </section>
    <section className="card award-category-picker">
      <div className="award-category-picker__heading"><div><h3>Create an award period</h3><p>Choose its starting date. NTrack calculates the end date using the saved institution duration.</p></div></div>
      <div className="award-category-picker__controls">
        <label>Period start date<input type="date" value={startDate} onChange={e=>setStartDate(e.target.value)}/></label>
        <Action onClick={()=>void createPeriod()} disabled={saving||!startDate}>Create {periodMonths}-month period</Action>
      </div>
    </section>
    <section className="card award-category-picker">
      <div className="award-category-picker__heading"><div><h3>Attendance award periods</h3><p>Review completed periods and recognise the top two attendance performers in each shift.</p></div></div>
      {loading?<StateBlock icon="clock" title="Loading award periods" detail="Reading institution award settings and shift periods."/>:
      periods.length===0?<StateBlock icon="award" title="No award periods yet" detail="Save the award settings, then create the first attendance award period."/>:
      <div className="award-category-picker__controls">
        <label>Select award period
          <select value={selectedId} onChange={e=>setSelectedId(e.target.value)}>
            {periods.map(p=><option key={p.id} value={p.id}>{p.name} · {dateLabel(p.starts_on)} – {dateLabel(p.ends_on)}</option>)}
          </select>
        </label>
      </div>}
      <div className="award-template-preview-actions"><strong>Certificate design preview</strong><span>Preview both award positions before issuing certificates.</span><div><Action variant="secondary" onClick={()=>setPreviewRank(1)}>Preview first award</Action><Action variant="secondary" onClick={()=>setPreviewRank(2)}>Preview second award</Action></div></div>
      {selected&&<div className="award-category-context"><strong>{selected.name}</strong><span>·</span>{selected.period_months} months<span>·</span>{dateLabel(selected.starts_on)} – {dateLabel(selected.ends_on)}<Badge tone={selected.status==="ready_for_review"||selected.status==="closed"?"success":selected.status==="active"?"info":"neutral"}>{selected.status.replaceAll("_"," ")}</Badge></div>}
      {nextPeriodStart&&<p className="page-subtitle">Next award period starts: <strong>{dateLabel(nextPeriodStart)}</strong>. The saved duration and minimum-shift setting will be applied when that future period is created; existing periods remain unchanged.</p>}
      {selected&&!run&&<div className="award-issue-panel"><div><strong>Ready to calculate?</strong><span>Calculation becomes available after the award period ends. Only expected shifts within this period and each student's active shift assignment are counted.</span></div><div className="award-criteria-actions"><Action onClick={()=>void calculate()} disabled={saving||selected.ends_on>=new Date().toISOString().slice(0,10)}>{saving?"Calculating…":"Calculate attendance awards"}</Action></div></div>}
    </section>
    {run&&selected&&<section className="card award-performance-panel">
      <div className="award-category-picker__heading"><div><h3>Attendance award rankings</h3><p>{selected.name} · Calculated {new Date(run.calculated_at).toLocaleString("en-NG")}</p></div><Badge tone="success">{winners.length} winner results</Badge></div>
      {rows.length===0?<StateBlock icon="award" title="No eligible students found" detail="No students met the minimum expected-shift requirement for this period."/>:
      <div className="section-award-table-wrap"><table className="section-award-table"><thead><tr><th>Rank</th><th>Student</th><th>Shift</th><th>Student ID</th><th>Attendance</th><th>On time</th><th>Expected</th><th>Decision</th></tr></thead>
        <tbody>{rows.map(row => (
          <tr key={row.id}>
            <td><strong>{row.is_winner ? ordinal(row.rank_position) : "—"}</strong>{row.is_winner && <span>{awardName(row.rank_position)}</span>}</td>
            <td>{row.student_name}</td>
            <td>{row.shift_name}</td>
            <td>{row.student_number || "—"}</td>
            <td>{Number(row.attendance_percentage).toFixed(2)}%</td>
            <td>{Number(row.on_time_percentage).toFixed(2)}%</td>
            <td>{row.expected_shift_count}</td>
            <td>
              {row.certificate_number ? (
                <Badge tone={row.certificate_status === "issued" ? "success" : "danger"}>
                  {row.certificate_status === "issued" ? "Certificate issued" : "Certificate revoked"}
                </Badge>
              ) : row.review_status === "approved" ? (
                <Badge tone="success">Approved</Badge>
              ) : row.review_status === "excluded" ? (
                <Badge tone="danger">Excluded</Badge>
              ) : row.is_winner ? (
                <Action compact onClick={() => void approve(row)} disabled={saving}>Approve</Action>
              ) : (
                <Badge tone="neutral">Not in top two</Badge>
              )}
              {row.is_winner && row.review_status === "approved" && !row.certificate_number ? (
                <div className="award-issued-actions">
                  <Action compact onClick={() => { setIssueTarget(row); setIssueError(""); setSignatoryName(""); setSignatoryDesignation(""); }} disabled={saving}>Issue certificate</Action>
                </div>
              ) : null}
            </td>
          </tr>
        ))}</tbody></table></div>}
      <p className="page-subtitle">Rankings are calculated separately within each shift. The two highest-ranked students are eligible for awards.</p>
    </section>}
    {previewRank&&<div className="modal-backdrop certificate-print-overlay"><div className="certificate-preview-shell"><ShiftAttendanceCertificate studentName="" awardTitle={awardName(previewRank)} rank={previewRank} issuedDate="2 January 2027" sample/><div className="modal__actions"><Action variant="secondary" onClick={()=>setPreviewRank(null)}>Close preview</Action><Action variant="secondary" onClick={()=>setPreviewRank(previewRank===1?2:1)}>Preview {previewRank===1?"second":"first"} award</Action><Action onClick={downloadCertificatePdf}>Download PDF</Action></div></div></div>}
    {issueTarget&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setIssueTarget(null);}}>
      <form className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="shift-award-issue-title" onSubmit={e=>{e.preventDefault();void issue();}}>
        <div className="modal__head"><div><span className="section-title__main" id="shift-award-issue-title">Issue attendance certificate</span><span>{issueTarget.student_name} · {awardName(issueTarget.rank_position)}</span></div><button className="icon-action" type="button" onClick={()=>setIssueTarget(null)} aria-label="Close" disabled={saving}>×</button></div>
        <p className="page-subtitle">Enter the Director's details exactly as they should appear on this certificate. The certificate is saved only after you confirm below.</p>
        <div className="form-grid">
          <label>Director name<input name="directorName" autoComplete="name" value={signatoryName} onChange={e=>{setSignatoryName(e.target.value);setIssueError("");}} maxLength={120} required disabled={saving}/></label>
          <label>Director designation<input name="directorDesignation" value={signatoryDesignation} onChange={e=>{setSignatoryDesignation(e.target.value);setIssueError("");}} maxLength={120} required disabled={saving}/></label>
        </div>
        {issueError&&<div className="form-error" role="alert" aria-live="assertive"><strong>Certificate was not confirmed as issued.</strong><span>{issueError}</span></div>}
        <div className="modal__actions"><button type="button" className="action action--secondary" onClick={()=>setIssueTarget(null)} disabled={saving}>Cancel</button><button type="submit" className="action action--primary" disabled={saving||!signatoryName.trim()||!signatoryDesignation.trim()}>{saving?"Issuing certificate…":"Confirm and issue certificate"}</button></div>
      </form>
    </div>}
  </div>;
}
