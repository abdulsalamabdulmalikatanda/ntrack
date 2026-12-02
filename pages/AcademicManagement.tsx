import { useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, DataTable, Field, SectionTitle, SelectControl, StateBlock, toneFor } from "../components/ui";

type Row = { id:string; name:string; detail:string; status:string };
const initial = {
  periods: [
    { id:"AY-2026", name:"2026/2027", detail:"1 September 2026 – 31 July 2027", status:"Active" },
    { id:"AY-2025", name:"2025/2026", detail:"1 September 2025 – 31 July 2026", status:"Completed" },
  ],
  programmes: [
    { id:"PRG-CS", name:"Computer Science", detail:"Faculty of Computing · 4 years", status:"Active" },
    { id:"PRG-BUS", name:"Business Administration", detail:"Faculty of Management · 4 years", status:"Active" },
    { id:"PRG-DES", name:"Graphic Design", detail:"Faculty of Creative Arts · 3 years", status:"Active" },
  ],
  courses: [
    { id:"CSC-201", name:"Computer Studies", detail:"Computer Science · 3 credits · 2026/2027", status:"Active" },
    { id:"BUS-105", name:"Business Fundamentals", detail:"Business Administration · 2 credits · 2026/2027", status:"Active" },
    { id:"DES-110", name:"Design Principles", detail:"Graphic Design · 3 credits · 2026/2027", status:"Active" },
    { id:"MAT-203", name:"Applied Mathematics", detail:"Computer Science · 3 credits · 2026/2027", status:"Draft" },
  ],
  sections: [
    { id:"CSC-201-A", name:"CSC-201 · Section A", detail:"Computer Studies · 2026/2027 · 42 students", status:"Active" },
    { id:"BUS-105-A", name:"BUS-105 · Section A", detail:"Business Fundamentals · 2026/2027 · 38 students", status:"Active" },
    { id:"DES-110-A", name:"DES-110 · Section A", detail:"Design Principles · 2026/2027 · 31 students", status:"Active" },
  ],
  assignments: [
    { id:"INS-048", name:"Dr. Maya Chen", detail:"CSC-201 · Section A · 2026/2027", status:"Active" },
    { id:"INS-052", name:"James Okafor", detail:"BUS-105 · Section A · 2026/2027", status:"Active" },
    { id:"INS-061", name:"Amara Bello", detail:"DES-110 · Section A · 2026/2027", status:"Active" },
  ],
};
type Tab = keyof typeof initial;
const labels:Record<Tab,string> = { periods:"Academic periods", programmes:"Programmes", courses:"Courses", sections:"Sections", assignments:"Instructor assignments" };

export default function AcademicManagement({ role, notify }:{ role:Role; notify:(message:string)=>void }) {
  const [tab,setTab]=useState<Tab>("courses");
  const [records,setRecords]=useState(initial);
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("All records");
  const [formOpen,setFormOpen]=useState(false);
  const [name,setName]=useState("");
  const [code,setCode]=useState("");
  const [detail,setDetail]=useState("");
  const [error,setError]=useState("");
  const rows=records[tab];
  const visible=useMemo(()=>rows.filter(r=>(r.name+" "+r.id+" "+r.detail).toLowerCase().includes(search.toLowerCase())&&(filter==="All records"||r.status===filter)),[rows,search,filter]);
  const headers=tab==="periods"?["Period ID","Academic period","Dates","Status"]:tab==="programmes"?["Programme ID","Programme","Faculty / duration","Status"]:tab==="courses"?["Course code","Course","Programme / credits / period","Status"]:tab==="sections"?["Section ID","Section","Course / period / size","Status"]:["Instructor ID","Instructor","Course / section / period","Status"];
  const openForm=()=>{setName("");setCode("");setDetail("");setError("");setFormOpen(true);};
  const save=()=>{
    if(!name.trim()||!code.trim()||!detail.trim()){setError("Complete all three fields before saving.");return;}
    const record:Row={id:code.trim().toUpperCase(),name:name.trim(),detail:detail.trim(),status:"Draft"};
    setRecords(prev=>({...prev,[tab]:[record,...prev[tab]]}));
    setFormOpen(false);notify(`${labels[tab]} record added to this local preview as Draft.`);
  };
  const titles:Record<Tab,string>={periods:"Create academic period",programmes:"Create programme",courses:"Create course",sections:"Create section",assignments:"Create instructor assignment"};
  return <><div className="hero-row"><div><span className="page-title">Academic structure</span><span className="page-subtitle">Manage the relationships that connect academic periods, programmes, courses, sections and instructors.</span></div><Action icon="plus" onClick={openForm}>Add {tab==="periods"?"period":tab==="programmes"?"programme":tab==="courses"?"course":tab==="sections"?"section":"assignment"}</Action></div>
    <div className="status-banner"><span><strong>Academic hierarchy</strong><span>Institution → Academic period → Programme → Course → Section → Instructor assignment and student enrolment.</span></span><Badge tone="warning">Local preview</Badge></div>
    <div className="card directory-card"><div className="tabs">{(Object.keys(labels) as Tab[]).map(key=><span role="button" tabIndex={0} className={tab===key?"active":""} key={key} onClick={()=>{setTab(key);setSearch("");setFilter("All records");}}>{labels[key]}</span>)}</div>
      <div className="toolbar"><div className="search editable"><span>⌕</span><input aria-label="Search academic records" placeholder={`Search ${labels[tab].toLowerCase()}…`} value={search} onChange={e=>setSearch(e.target.value)}/></div><SelectControl options={["All records","Active","Draft","Completed"]} value={filter} onChange={setFilter}/><Action variant="secondary" onClick={()=>notify("Academic records export is available after backend integration.")}>Export</Action></div>
      <SectionTitle title={labels[tab]} subtitle={`${visible.length} displayed · Draft records are not published to students.`}/>
      {visible.length?<DataTable headers={headers} rows={visible.map(r=>[r.id,r.name,r.detail,r.status])}/>:<StateBlock icon="search" title="No matching records" detail="Change your search or filter."/>}
    </div>
    <div className="security-note"><span><strong>Publishing and permissions</strong><span>Admins manage academic records. Super Admins have institution-wide oversight. Instructor assignments define the scope used for class and student access. Final enforcement belongs to backend policies.</span></span></div>
    {formOpen&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{titles[tab]}</span><span>New records are created as Draft in this preview.</span></div><button className="icon-action" onClick={()=>setFormOpen(false)} aria-label="Close">×</button></div>
      <Field label={tab==="assignments"?"Instructor name":tab==="periods"?"Academic period name":tab==="programmes"?"Programme name":tab==="sections"?"Section name":"Course name"} value={name} onChange={setName} placeholder="Enter a name"/>
      <Field label={tab==="assignments"?"Instructor ID":tab==="periods"?"Period code":tab==="programmes"?"Programme code":tab==="sections"?"Section code":"Course code"} value={code} onChange={setCode} placeholder="e.g. CSC-201"/>
      <Field label={tab==="assignments"?"Course, section and academic period":tab==="periods"?"Start and end dates":tab==="programmes"?"Faculty and duration":tab==="sections"?"Course, period and capacity":"Programme, credits and academic period"} value={detail} onChange={setDetail} placeholder="Enter relationship details"/>
      {error&&<div className="form-message error">{error}</div>}<div className="modal__actions"><Action variant="secondary" onClick={()=>setFormOpen(false)}>Cancel</Action><Action onClick={save}>Save draft</Action></div>
    </div></div>}
  </>;
}
