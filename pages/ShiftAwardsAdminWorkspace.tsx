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
  const [signatoryName,setSignatoryName]=useState("");
  const [signatoryDesignation,setSignatoryDesignation]=useState("");
  const [previewRank,setPreviewRank]=useState<1|2|null>(null);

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
    setSaving(true);setError("");
    try{
      const result=await issueShiftAttendanceAwardCertificate({resultId:issueTarget.id,signatoryName,signatoryDesignation});
      setIssueTarget(null);setSignatoryName("");setSignatoryDesignation("");
      if(run)setRows(await listShiftAwardResults(run.id));
      notify("Certificate "+result.certificate_number+" issued successfully.");
    }catch(cause){setError(cause instanceof Error?cause.message:"Unable to issue this certificate.");}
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
                  <Action compact onClick={() => { setIssueTarget(row); setSignatoryName(""); setSignatoryDesignation(""); }} disabled={saving}>Issue certificate</Action>
                </div>
              ) : null}
            </td>
          </tr>
        ))}</tbody></table></div>}
      <p className="page-subtitle">Rankings are calculated separately within each shift. The two highest-ranked students are eligible for awards.</p>
    </section>}
    {previewRank&&<div className="modal-backdrop certificate-print-overlay"><div className="certificate-preview-shell"><ShiftAttendanceCertificate studentName="" awardTitle={awardName(previewRank)} rank={previewRank} issuedDate="2 January 2027" sample/><div className="modal__actions"><Action variant="secondary" onClick={()=>setPreviewRank(null)}>Close preview</Action><Action variant="secondary" onClick={()=>setPreviewRank(previewRank===1?2:1)}>Preview {previewRank===1?"second":"first"} award</Action><Action onClick={()=>window.print()}>Download PDF</Action></div></div></div>}
    {issueTarget&&<div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setIssueTarget(null);}}>
      <section className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="shift-award-issue-title">
        <div className="modal__head"><div><span className="section-title__main" id="shift-award-issue-title">Issue attendance certificate</span><span>{issueTarget.student_name} · {awardName(issueTarget.rank_position)}</span></div><button className="icon-action" type="button" onClick={()=>setIssueTarget(null)} aria-label="Close">×</button></div>
        <div className="form-grid"><label>Director name<input value={signatoryName} onChange={e=>setSignatoryName(e.target.value)} maxLength={120}/></label><label>Director designation<input value={signatoryDesignation} onChange={e=>setSignatoryDesignation(e.target.value)} maxLength={120}/></label></div>
        <div className="modal__actions"><Action variant="secondary" onClick={()=>setIssueTarget(null)}>Cancel</Action><Action onClick={()=>void issue()} disabled={saving||!signatoryName.trim()||!signatoryDesignation.trim()}>{saving?"Issuing…":"Issue certificate"}</Action></div>
      </section>
    </div>}
  </div>;
}
