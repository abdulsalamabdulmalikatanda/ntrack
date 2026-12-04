import { useState, type Dispatch, type SetStateAction } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock } from "../components/ui";
import type { AcademicCourse, AcademicInstructor } from "../data/academicData";
import type { TrainingBatch, TrainingBatchInstructorAssignment, TrainingShift } from "../data/trainingBatches";

export default function InstructorAssignmentsPage({assignments,setAssignments,batches,shifts,courses,instructors,role,notify}:{assignments:TrainingBatchInstructorAssignment[];setAssignments:Dispatch<SetStateAction<TrainingBatchInstructorAssignment[]>>;batches:TrainingBatch[];shifts:TrainingShift[];courses:AcademicCourse[];instructors:AcademicInstructor[];role:Role;notify:(message:string)=>void}) {
 const activeBatches=batches.filter(batch=>batch.status==="Active");
 const activeInstructors=instructors.filter(instructor=>instructor.status==="Active");
 const [creating,setCreating]=useState(false);
 const [batchId,setBatchId]=useState(activeBatches[0]?.id||"");
 const [instructorId,setInstructorId]=useState(activeInstructors[0]?.id||"");
 const [assignmentRole,setAssignmentRole]=useState<TrainingBatchInstructorAssignment["role"]>("Lead instructor");
 const [search,setSearch]=useState("");
 const [error,setError]=useState("");
 const selectedBatch=activeBatches.find(batch=>batch.id===batchId);
 const selectedInstructor=activeInstructors.find(instructor=>instructor.id===instructorId);
 const courseFor=(batch:TrainingBatch)=>courses.find(course=>course.code===batch.courseCode);
 const shiftFor=(batch:TrainingBatch)=>shifts.find(shift=>shift.id===batch.shiftId);
 const openCreate=()=>{setBatchId(activeBatches[0]?.id||"");setInstructorId(activeInstructors[0]?.id||"");setAssignmentRole("Lead instructor");setError("");setCreating(true);};
 const save=()=>{
  if(!selectedBatch||!selectedInstructor){setError("Choose an active training batch and an active instructor.");return;}
  if(assignments.some(item=>item.batchId===batchId&&item.instructorId===instructorId&&item.status==="Active")){setError("This instructor is already actively assigned to this batch.");return;}
  if(assignmentRole==="Lead instructor"&&assignments.some(item=>item.batchId===batchId&&item.role==="Lead instructor"&&item.status==="Active")){setError("This batch already has an active lead instructor. Deactivate or change that assignment first.");return;}
  const next:TrainingBatchInstructorAssignment={id:"BIA-"+Date.now().toString(36).toUpperCase(),batchId,instructorId,role:assignmentRole,status:"Active"};
  setAssignments(previous=>[...previous,next]);setCreating(false);
  notify("Instructor assigned to "+selectedBatch.name+" in this preview. The assignment is linked by stable batch and instructor IDs.");
 };
 const toggle=(item:TrainingBatchInstructorAssignment)=>{
  const next=item.status==="Active"?"Inactive":"Active";
  if(next==="Active"){
   const batch=batches.find(value=>value.id===item.batchId),instructor=instructors.find(value=>value.id===item.instructorId);
   if(!batch||batch.status!=="Active"||!instructor||instructor.status!=="Active"){notify("Only active batches and active instructors can hold an active assignment.");return;}
   if(item.role==="Lead instructor"&&assignments.some(other=>other.id!==item.id&&other.batchId===item.batchId&&other.role==="Lead instructor"&&other.status==="Active")){notify("This batch already has an active lead instructor.");return;}
   if(assignments.some(other=>other.id!==item.id&&other.batchId===item.batchId&&other.instructorId===item.instructorId&&other.status==="Active")){notify("This instructor already has an active assignment in this batch.");return;}
  }
  setAssignments(previous=>previous.map(value=>value.id===item.id?{...value,status:next}:value));
  notify("Instructor assignment "+next.toLowerCase()+". The assignment record is retained.");
 };
 const rows=assignments.filter(item=>{
  const batch=batches.find(value=>value.id===item.batchId),instructor=instructors.find(value=>value.id===item.instructorId),course=batch?courseFor(batch):undefined,shift=batch?shiftFor(batch):undefined;
  return [batch?.name||item.batchId,batch?.id||"",course?.code||batch?.courseCode||"",course?.name||"",instructor?.name||item.instructorId,instructor?.staffId||"",item.role,item.status,shift?.name||""].join(" ").toLowerCase().includes(search.toLowerCase());
 });
 return <div>
  <div className="hero-row"><div><span className="page-title">Instructor Assignments</span><span className="page-subtitle">Assign active instructors to specific Training Batches. A batch can have multiple instructors, with one active Lead instructor.</span></div><Action icon="plus" onClick={openCreate} disabled={!activeBatches.length||!activeInstructors.length}>Assign Instructor</Action></div>
  <div className="kpi-grid"><Kpi label="Total assignments" value={String(assignments.length)} change="Including inactive history" icon="users" tone="blue"/><Kpi label="Active assignments" value={String(assignments.filter(item=>item.status==="Active").length)} change="Current teaching responsibilities" icon="check" tone="green"/><Kpi label="Training batches" value={String(activeBatches.length)} change="Active batches available" icon="calendar" tone="blue"/><Kpi label="Available instructors" value={String(activeInstructors.length)} change="Active staff records" icon="users" tone="coral"/></div>
  <div className="card directory-card"><SectionTitle title="Batch instructor directory" subtitle="Assignments reference unique batch and instructor IDs. Deactivating an assignment preserves its history."/>
   <div className="toolbar" style={{marginTop:16}}><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search instructor assignments" placeholder="Search instructor, batch or course…" value={search} onChange={event=>setSearch(event.target.value)}/></div><Badge tone="info">{role} workspace</Badge></div>
   <div className="data-table" style={{marginTop:14}}><div className="data-table__head" style={{gridTemplateColumns:"1.15fr 1.1fr 1.1fr .85fr .85fr .7fr"}}><span>Instructor</span><span>Training batch</span><span>Course</span><span>Role</span><span>Status</span><span>Actions</span></div>
    {rows.map(item=>{const batch=batches.find(value=>value.id===item.batchId),instructor=instructors.find(value=>value.id===item.instructorId),course=batch?courseFor(batch):undefined,shift=batch?shiftFor(batch):undefined;return <div className="data-table__row" key={item.id} style={{gridTemplateColumns:"1.15fr 1.1fr 1.1fr .85fr .85fr .7fr"}}><span><strong className="strong-cell">{instructor?.name||"Unknown instructor"}</strong><small style={{display:"block",opacity:.65}}>{instructor?.staffId||item.instructorId}</small></span><span><strong className="strong-cell">{batch?.name||"Unavailable batch"}</strong><small style={{display:"block",opacity:.65}}>{batch?.id||item.batchId}{shift?" · "+shift.name:""}</small></span><span>{course?course.code+" · "+course.name:batch?.courseCode||"—"}<small style={{display:"block",opacity:.65}}>{batch?.academicPeriod||""}</small></span><span>{item.role}</span><span><Badge tone={item.status==="Active"?"success":"neutral"}>{item.status}</Badge></span><span><Action compact variant="secondary" onClick={()=>toggle(item)}>{item.status==="Active"?"Deactivate":"Reactivate"}</Action></span></div>;})}
    {!rows.length&&<StateBlock icon="users" title={assignments.length?"No matching assignments":"No instructor assignments yet"} detail={assignments.length?"Try another search term.":activeBatches.length?"Assign an active instructor to a training batch to get started.":"Create an active Training Batch first. Instructor assignments are attached to batches, not the legacy Sections list."}/>}
   </div>
  </div>
  <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Assignment rules</strong><span>Only active instructors can be assigned to active batches. Multiple instructors may support one batch, but only one active Lead instructor is allowed. Inactive assignments are retained rather than deleted. This is frontend preview state; permanent storage and server-side access enforcement are not connected.</span></div></div>
  {creating&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Assign Instructor</span><span>Choose a training batch and the instructor responsible for it.</span></div><button type="button" className="icon-action" onClick={()=>setCreating(false)} aria-label="Close"><Icon name="close"/></button></div>
   <SelectControl label="Training batch" options={activeBatches.map(batch=>{const course=courseFor(batch),shift=shiftFor(batch);return batch.id+" · "+batch.name+" · "+(course?.code||batch.courseCode)+" · "+(shift?.name||"No shift");})} value={selectedBatch?selectedBatch.id+" · "+selectedBatch.name+" · "+(courseFor(selectedBatch)?.code||selectedBatch.courseCode)+" · "+(shiftFor(selectedBatch)?.name||"No shift"):""} onChange={value=>setBatchId(value.split(" · ")[0])}/>
   <SelectControl label="Instructor" options={activeInstructors.map(instructor=>instructor.id+" · "+instructor.name+" · "+instructor.staffId)} value={selectedInstructor?selectedInstructor.id+" · "+selectedInstructor.name+" · "+selectedInstructor.staffId:""} onChange={value=>setInstructorId(value.split(" · ")[0])}/>
   <SelectControl label="Assignment role" options={["Lead instructor","Instructor","Assistant"]} value={assignmentRole} onChange={value=>setAssignmentRole(value as TrainingBatchInstructorAssignment["role"])}/>
   {error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}
   <div className="modal__actions"><Action variant="secondary" onClick={()=>setCreating(false)}>Cancel</Action><Action onClick={save}>Save assignment</Action></div>
  </div></div>}
 </div>;
}
