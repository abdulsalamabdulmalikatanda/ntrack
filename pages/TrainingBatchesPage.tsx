import { useState, type Dispatch, type SetStateAction } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock, Field } from "../components/ui";
import type { TrainingBatch, TrainingShift } from "../data/trainingBatches";
import type { AcademicCourse } from "../data/academicData";

export default function TrainingBatchesPage({batches,setBatches,shifts,courses,role,notify}:{batches:TrainingBatch[];setBatches:Dispatch<SetStateAction<TrainingBatch[]>>;shifts:TrainingShift[];courses:AcademicCourse[];role:Role;notify:(message:string)=>void}) {
 const activeCourses=courses.filter(c=>c.status==="Active");
 const [creating,setCreating]=useState(false),[name,setName]=useState(""),[courseCode,setCourseCode]=useState(activeCourses[0]?.code||""),[period,setPeriod]=useState("2026/2027"),[shiftId,setShiftId]=useState(shifts.find(s=>s.status==="Active")?.id||""),[capacity,setCapacity]=useState(""),[search,setSearch]=useState(""),[error,setError]=useState("");
 const activeShifts=shifts.filter(s=>s.status==="Active"),activeCount=batches.filter(b=>b.status==="Active").length,course=activeCourses.find(c=>c.code===courseCode)||activeCourses[0],shift=activeShifts.find(s=>s.id===shiftId);
 const openCreate=()=>{setName("");setCourseCode(activeCourses[0]?.code||"");setPeriod("2026/2027");setShiftId(activeShifts[0]?.id||"");setCapacity("");setError("");setCreating(true);};
 const save=()=>{
  const clean=name.trim(),cap=capacity.trim()?Number(capacity):undefined;
  if(!clean||!courseCode||!activeCourses.some(c=>c.code===courseCode)||!period||!shiftId){setError("Complete the batch name, course, academic period and shift.");return;}
  if(!activeShifts.some(s=>s.id===shiftId)){setError("Choose an active shift.");return;}
  if(batches.some(b=>b.courseCode===courseCode&&b.academicPeriod===period&&b.name.toLowerCase()===clean.toLowerCase())){setError("A batch with this name already exists for this course and academic period.");return;}
  if(capacity.trim()&&(!Number.isInteger(cap)||Number(cap)<1)){setError("Capacity must be a whole number greater than zero.");return;}
  setBatches(prev=>[...prev,{id:"BATCH-"+courseCode+"-"+Date.now().toString(36).toUpperCase(),name:clean,courseCode,academicPeriod:period,shiftId,status:"Active",...(cap?{capacity:cap}:{}),createdAt:new Date().toISOString()}]);
  setCreating(false);notify("Training batch created in this preview. Instructor assignments and enrolments will be connected in later stages.");
 };
 const toggle=(b:TrainingBatch)=>{const status=b.status==="Active"?"Inactive":"Active";setBatches(prev=>prev.map(x=>x.id===b.id?{...x,status}:x));notify("Training batch "+status.toLowerCase()+". Historical records will be retained.");};
 const rows=batches.filter(b=>{const c=courses.find(x=>x.code===b.courseCode),s=shifts.find(x=>x.id===b.shiftId);return [b.id,b.name,b.courseCode,c?.name||"",b.academicPeriod,s?.name||"",b.status].join(" ").toLowerCase().includes(search.toLowerCase());});
 return <div>
  <div className="hero-row"><div><span className="page-title">Training Batches</span><span className="page-subtitle">Create student groups within each course and academic period. Morning, Afternoon and Evening identify the batch group; the timetable controls each individual class time.</span></div><Action icon="plus" onClick={openCreate} disabled={!activeShifts.length||!activeCourses.length}>Create Training Batch</Action></div>
  <div className="kpi-grid"><Kpi label="Total batches" value={String(batches.length)} change="Across all courses and periods" icon="calendar" tone="blue"/><Kpi label="Active batches" value={String(activeCount)} change="Available for administration" icon="check" tone="green"/><Kpi label="Inactive batches" value={String(batches.length-activeCount)} change="Historical records retained" icon="clock" tone="amber"/><Kpi label="Available shifts" value={String(activeShifts.length)} change="Configured by Super Admin" icon="clock" tone="coral"/></div>
  <div className="card directory-card"><SectionTitle title="Institution training batches" subtitle="A course can have multiple batches, such as Morning, Afternoon and Evening. The batch ID—not its display name—is its stable identity."/>
   <div className="toolbar" style={{marginTop:16}}><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search training batches" placeholder="Search batches, courses or shifts…" value={search} onChange={e=>setSearch(e.target.value)}/></div><Badge tone="info">{role} workspace</Badge></div>
   <div className="data-table" style={{marginTop:14}}><div className="data-table__head" style={{gridTemplateColumns:"1.15fr 1.1fr 1fr .9fr .9fr .7fr"}}><span>Batch</span><span>Course</span><span>Academic period</span><span>Shift</span><span>Status</span><span>Actions</span></div>
    {rows.map(b=>{const c=courses.find(x=>x.code===b.courseCode),s=shifts.find(x=>x.id===b.shiftId);return <div className="data-table__row" key={b.id} style={{gridTemplateColumns:"1.15fr 1.1fr 1fr .9fr .9fr .7fr"}}><span><strong className="strong-cell">{b.name}</strong><small style={{display:"block",opacity:.65}}>{b.id}</small></span><span>{c?c.code+" · "+c.name:b.courseCode}</span><span>{b.academicPeriod}</span><span>{s?.name||"Unavailable shift"}</span><span><Badge tone={b.status==="Active"?"success":"neutral"}>{b.status}</Badge></span><span><Action compact variant="secondary" onClick={()=>toggle(b)}>{b.status==="Active"?"Deactivate":"Activate"}</Action></span></div>;})}
    {!rows.length&&<StateBlock icon="calendar" title={batches.length?"No matching batches":"No training batches yet"} detail={batches.length?"Try another search term.":"Create the first batch after confirming the course and active shift."}/>}
   </div>
  </div>
  <div className="security-note" style={{marginTop:16}}><Icon name="alert"/><div><strong>How this fits the NTrack structure</strong><span>Each batch belongs to one course and academic period and references a shift by its unique ID. Shift times are defaults only; the timetable remains the source of truth. Instructor assignments, student enrolments, transfers and attendance migration will be connected in later stages. This page currently uses temporary frontend preview state, not permanent storage.</span></div></div>
  {creating&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Create Training Batch</span><span>Set up a named group for one course.</span></div><div className="icon-action" role="button" tabIndex={0} onClick={()=>setCreating(false)}><Icon name="close"/></div></div>
   <Field label="Training batch name" value={name} onChange={setName} placeholder="e.g. Morning Cohort 1"/>
   <SelectControl label="Course" options={activeCourses.map(c=>c.code+" · "+c.name)} value={course?course.code+" · "+course.name:""} onChange={v=>setCourseCode(v.split(" · ")[0])}/>
   <SelectControl label="Academic period" options={["2026/2027","2025/2026"]} value={period} onChange={setPeriod}/>
   <SelectControl label="Training shift" options={activeShifts.map(s=>s.name+" · "+s.defaultStartTime+"–"+s.defaultEndTime)} value={shift?shift.name+" · "+shift.defaultStartTime+"–"+shift.defaultEndTime:""} onChange={v=>{const found=activeShifts.find(s=>v===s.name+" · "+s.defaultStartTime+"–"+s.defaultEndTime);if(found)setShiftId(found.id);}}/>
   {shift&&<div className="status-banner" style={{marginTop:10}}><Icon name="clock"/><div><strong>Shift operating window</strong><span>{shift.defaultStartTime} – {shift.defaultEndTime}. This identifies the general shift window; each course's actual class start and end times remain controlled by the timetable.</span></div></div>}
   <label className="field"><span>Optional batch capacity</span><input className="field__control" type="number" min="1" step="1" value={capacity} placeholder="e.g. 30" onChange={e=>setCapacity(e.target.value)}/></label>
   {error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}
   <div className="modal__actions"><Action variant="secondary" onClick={()=>setCreating(false)}>Cancel</Action><Action onClick={save}>Create batch</Action></div>
  </div></div>}
 </div>;
}
