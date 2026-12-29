import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";

type StudentRow = { profile_id: string; student_number: string; status: string; full_name: string; email: string; is_active: boolean; approval_status: string };
type ShiftRow = { id: string; name: string; sort_order: number; is_active: boolean };
type AssignmentRow = { id: string; student_profile_id: string; shift_id: string; ended_at: string | null };

type Props = { role: Role; notify: (message: string) => void };

export default function LiveStudentShiftAssignmentsPage({ role, notify }: Props) {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [selectedStudent, setSelectedStudent] = useState("");
  const [selectedShifts, setSelectedShifts] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [changeReason, setChangeReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Sign in again to manage student shifts.");
      const { data: actor, error: actorError } = await supabase.from("profiles").select("organisation_id,role,is_active,approval_status").eq("id", auth.user.id).single();
      if (actorError) throw actorError;
      if (!actor.is_active || actor.approval_status !== "approved" || !["admin", "super_admin"].includes(actor.role)) throw new Error("Only active Admin and Super Admin accounts can manage shift assignments.");
      let organisationId = actor.organisation_id as string | null;
      if (!organisationId && role === "Super Admin") {
        const { data: org, error: orgError } = await supabase.from("organisations").select("id").eq("slug", "ontels-academy").single();
        if (orgError) throw orgError;
        organisationId = org.id;
      }
      if (!organisationId) throw new Error("Your account is not linked to an institution.");

      const [studentResult, shiftResult, assignmentResult] = await Promise.all([
        supabase.from("student_profiles").select("profile_id,student_number,status,profiles!inner(full_name,email,is_active,approval_status,organisation_id,role)").eq("organisation_id", organisationId).eq("profiles.role", "student").order("student_number"),
        supabase.from("training_shifts").select("id,name,sort_order,is_active").eq("organisation_id", organisationId).order("sort_order"),
        supabase.from("student_shift_assignments").select("id,student_profile_id,shift_id,ended_at").eq("organisation_id", organisationId),
      ]);
      if (studentResult.error) throw studentResult.error;
      if (shiftResult.error) throw shiftResult.error;
      if (assignmentResult.error) throw assignmentResult.error;
      const mapped = (studentResult.data ?? []).map((row: any) => ({
        profile_id: row.profile_id, student_number: row.student_number, status: row.status,
        full_name: row.profiles?.full_name ?? "Student", email: row.profiles?.email ?? "",
        is_active: row.profiles?.is_active === true, approval_status: row.profiles?.approval_status ?? "pending",
      })) as StudentRow[];
      setStudents(mapped);
      setShifts((shiftResult.data ?? []) as ShiftRow[]);
      setAssignments((assignmentResult.data ?? []) as AssignmentRow[]);
      setSelectedStudent(current => mapped.some(item => item.profile_id === current) ? current : mapped[0]?.profile_id ?? "");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load student shift assignments.");
    } finally { setLoading(false); }
  }, [role]);

  useEffect(() => { void load(); }, [load]);

  const activeStudents = useMemo(() => students.filter(item => item.is_active && item.approval_status === "approved" && item.status === "active"), [students]);
  const filteredStudents = useMemo(() => activeStudents.filter(item => [item.full_name,item.student_number,item.email].join(" ").toLowerCase().includes(query.trim().toLowerCase())), [activeStudents,query]);
  const currentAssignments = assignments.filter(item => item.student_profile_id === selectedStudent && !item.ended_at);
  const currentIds = currentAssignments.map(item => item.shift_id);
  useEffect(() => { setSelectedShifts(currentIds); }, [selectedStudent, assignments]);

  const save = async () => {
    if (!selectedStudent || saving) return;
    if (selectedShifts.length === 0) { setError("Assign at least one active shift to this student."); return; }
    if (selectedShifts.length > 3) { setError("A student can be assigned to a maximum of three shifts."); return; }
    setSaving(true); setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Your session has expired. Sign in again.");
      const { data: actor, error: actorError } = await supabase.from("profiles").select("organisation_id").eq("id", auth.user.id).single();
      if (actorError) throw actorError;
      let organisationId = actor.organisation_id as string | null;
      if (!organisationId && role === "Super Admin") {
        const { data: org, error: orgError } = await supabase.from("organisations").select("id").eq("slug", "ontels-academy").single();
        if (orgError) throw orgError;
        organisationId = org.id;
      }
      if (!organisationId) throw new Error("Your account is not linked to an institution.");
      const now = new Date().toISOString();
      const toEnd = currentAssignments.filter(item => !selectedShifts.includes(item.shift_id));
      const toAdd = selectedShifts.filter(id => !currentIds.includes(id));
      for (const assignment of toEnd) {
        const { error: updateError } = await supabase.from("student_shift_assignments").update({ ended_at: now, ended_by: auth.user.id, change_reason: changeReason.trim() || "Shift assignment updated by institution administrator." }).eq("id", assignment.id).is("ended_at", null);
        if (updateError) throw updateError;
      }
      if (toAdd.length) {
        const { error: insertError } = await supabase.from("student_shift_assignments").insert(toAdd.map(shift_id => ({
          organisation_id: organisationId, student_profile_id: selectedStudent, shift_id, assigned_by: auth.user!.id,
          change_reason: changeReason.trim() || null,
        })));
        if (insertError) throw insertError;
      }
      notify("Student shift assignments saved. Previous assignments remain in history.");
      setChangeReason("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save these shift assignments.");
    } finally { setSaving(false); }
  };

  const selected = students.find(item => item.profile_id === selectedStudent);
  if (role !== "Admin" && role !== "Super Admin") return <StateBlock icon="shield" title="Access restricted" detail="Only Admin and Super Admin accounts can manage student shifts."/>;
  if (loading) return <div className="card"><StateBlock icon="clock" title="Loading shift assignments" detail="Retrieving active students, shifts and assignment history."/></div>;

  return <>
    <div className="hero-row"><div><span className="page-title">Student Shift Assignments</span><span className="page-subtitle">Assign each active student to one or more institution shifts. Changes are saved to the database with assignment history retained.</span></div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Institution-controlled shift access</strong><span>Students can only check in for shifts currently assigned to their account. Removing a shift ends the assignment; it does not erase its history.</span></div><Badge tone="success">{role}</Badge></div>
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
    <div className="card directory-card" style={{display:"grid",gridTemplateColumns:"minmax(240px, .85fr) minmax(300px, 1.15fr)",gap:22}}>
      <section>
        <div className="section-title"><div><span className="section-title__main">Active students</span><span className="section-title__sub">{activeStudents.length} approved active accounts</span></div></div>
        <div className="search editable" style={{marginTop:14}}><Icon name="search" size={17}/><input aria-label="Search students" placeholder="Search name, student ID or email" value={query} onChange={event=>setQuery(event.target.value)}/></div>
        <div style={{display:"grid",gap:7,marginTop:12,maxHeight:520,overflowY:"auto"}}>
          {filteredStudents.map(student=><button type="button" key={student.profile_id} onClick={()=>setSelectedStudent(student.profile_id)} aria-pressed={selectedStudent===student.profile_id} style={{textAlign:"left",padding:12,borderRadius:10,border:selectedStudent===student.profile_id?"2px solid var(--color-primary, #2563eb)":"1px solid var(--border, #e5e7eb)",background:"var(--surface, #fff)",cursor:"pointer"}}>
            <strong style={{display:"block"}}>{student.full_name}</strong><span style={{fontSize:12,opacity:.75}}>{student.student_number} · {student.email}</span>
            <span style={{display:"block",marginTop:5}}><Badge tone="success">{assignments.filter(a=>a.student_profile_id===student.profile_id&&!a.ended_at).length} assigned shift(s)</Badge></span>
          </button>)}
          {filteredStudents.length===0&&<StateBlock icon="users" title="No matching active students" detail="Try another search or check that student accounts are active and approved."/>}
        </div>
      </section>
      <section>
        <div className="section-title"><div><span className="section-title__main">Assign shifts</span><span className="section-title__sub">{selected?.full_name ?? "Select a student"} · Multiple shifts are allowed</span></div></div>
        {!selected ? <StateBlock icon="person" title="Select a student" detail="Choose an active student from the list to manage their shifts."/> : <>
          <div style={{display:"grid",gap:10,marginTop:16}}>
            {shifts.map(shift=><label key={shift.id} style={{display:"flex",alignItems:"center",gap:12,padding:13,border:"1px solid var(--border, #e5e7eb)",borderRadius:10,opacity:shift.is_active?1:.55}}>
              <input type="checkbox" disabled={!shift.is_active} checked={selectedShifts.includes(shift.id)} onChange={event=>setSelectedShifts(current=>event.target.checked?[...current,shift.id]:current.filter(id=>id!==shift.id))}/>
              <span style={{flex:1}}><strong>{shift.name}</strong><small style={{display:"block",opacity:.7}}>{shift.is_active?"Available for assignment":"Inactive shift — existing history only"}</small></span>
              {currentIds.includes(shift.id)&&<Badge tone="success">Currently assigned</Badge>}
            </label>)}
          </div>
          <label className="field" style={{marginTop:16}}><span>Reason for change (optional)</span><input className="field__control" value={changeReason} maxLength={500} onChange={event=>setChangeReason(event.target.value)} placeholder="e.g. Student moved to afternoon shift"/></label>
          <div className="data-note" style={{marginTop:12}}><Icon name="alert" size={15}/> Select at least one active shift. A student may belong to Morning and Afternoon, for example. Each shift attendance is recorded separately.</div>
          <div className="modal__actions" style={{justifyContent:"flex-start",marginTop:18}}><Action disabled={saving||selectedShifts.length===0} onClick={()=>void save()}>{saving?"Saving…":"Save assignments"}</Action></div>
        </>}
      </section>
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>Assignment history is preserved</strong><span>Every change is made under the signed-in Admin or Super Admin account. Ended assignments remain in the database and cannot authorise future check-ins.</span></div></div>
  </>;
}
