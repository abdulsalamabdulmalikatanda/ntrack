import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock } from "../components/ui";
import {
  listTimetableWorkspace, manageTimetable, publishTimetable, pauseTimetable,
  type TimetableEntry, type TimetableScheduleType, type TimetableStatus,
  type TimetableSectionOption, type TimetableCourseOption, type TimetablePeriodOption, type TimetableShiftOption, type TimetableInstructorAssignment, type TimetableDeliveryMode, type TimetableProgrammeOption,
} from "../src/services/timetableService";

type Props = { role: Role; notify: (message: string) => void };
type FormState = {
  batchId: string; instructorProfileId: string; deliveryMode: TimetableDeliveryMode; scheduleType: TimetableScheduleType; title: string;
  weekdays: number[]; oneTimeDate: string; startsOn: string; endsOn: string;
  startTime: string; endTime: string; room: string; meetingUrl: string; closeoutMinutes: string;
};
const today = () => new Date().toLocaleDateString("en-CA");
const emptyForm = (): FormState => ({
  batchId: "", instructorProfileId: "", deliveryMode: "in_person", scheduleType: "weekly", title: "", weekdays: [1,3,5],
  oneTimeDate: today(), startsOn: today(), endsOn: "", startTime: "09:00",
  endTime: "11:00", room: "", meetingUrl: "", closeoutMinutes: "15",
});
const dayNames = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const statusTone: Record<TimetableStatus,string> = { draft:"warning", published:"success", paused:"neutral", archived:"neutral" };
const statusLabel: Record<TimetableStatus,string> = { draft:"Draft", published:"Published", paused:"Paused", archived:"Archived" };
const weekdaysLabel = (days: number[] | null) => (days ?? []).map(day => dayNames[day-1]).join(", ");

function sectionLabel(section: TimetableSectionOption, courses: TimetableCourseOption[], periods: TimetablePeriodOption[]) {
  const course = courses.find(item => item.id === section.course_id);
  const period = periods.find(item => item.id === section.academic_period_id);
  return [section.display_name, section.batch_code, course ? course.code + " · " + course.title : "", period?.name ?? ""].filter(Boolean).join(" — ");
}

export default function LiveTimetablePage({ role, notify }: Props) {
  const [entries,setEntries] = useState<TimetableEntry[]>([]);
  const [sections,setSections] = useState<TimetableSectionOption[]>([]);
  const [courses,setCourses] = useState<TimetableCourseOption[]>([]);\n  const [programmes,setProgrammes] = useState<TimetableProgrammeOption[]>([]);
  const [periods,setPeriods] = useState<TimetablePeriodOption[]>([]);
  const [shifts,setShifts] = useState<TimetableShiftOption[]>([]);
  const [instructors,setInstructors] = useState<{id:string;full_name:string;employee_number:string|null;email:string}[]>([]);
  const [assignments,setAssignments] = useState<TimetableInstructorAssignment[]>([]);
  const [timezone,setTimezone] = useState("UTC");
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [formError,setFormError] = useState("");
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("All schedules");
  const [modalOpen,setModalOpen] = useState(false);
  const [editing,setEditing] = useState<TimetableEntry|null>(null);
  const [form,setForm] = useState<FormState>(emptyForm());

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await listTimetableWorkspace();
      setEntries(data.entries); setSections(data.sections); setCourses(data.courses); setProgrammes(data.programmes); setPeriods(data.periods);
      setShifts(data.shifts); setInstructors(data.instructors); setAssignments(data.assignments); setTimezone(data.timezone);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load timetables.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selectableSections = useMemo(() => sections.filter(section => section.status === "planned" || section.status === "active"), [sections]);
  const update = (key: keyof FormState, value: string | number[]) => setForm(current => ({...current,[key]:value}));
  const instructorsForSection = (sectionId: string) => assignments.filter(item => item.batch_id === sectionId && item.status === "active").filter(item => !item.ends_on || item.ends_on >= today()).map(item => instructors.find(person => person.id === item.instructor_profile_id)).filter((person): person is NonNullable<typeof person> => Boolean(person && person.id));
  const shiftForSection = (sectionId: string) => { const section=sections.find(item=>item.id===sectionId); return shifts.find(item=>item.id===section?.shift_id); };
  const openCreate = () => {
    setEditing(null);
    const batchId=selectableSections.find(item=>item.status==="active")?.id ?? selectableSections[0]?.id ?? "";
    setForm({...emptyForm(),batchId,instructorProfileId:instructorsForSection(batchId)[0]?.id ?? ""});
    setFormError(""); setModalOpen(true);
  };
  const openEdit = (entry: TimetableEntry) => {
    setEditing(entry);
    setForm({
      batchId:entry.batch_id,instructorProfileId:entry.instructor_profile_id ?? "",deliveryMode:entry.delivery_mode ?? "in_person",scheduleType:entry.schedule_type,title:entry.title,
      weekdays:entry.weekday_numbers ?? [],oneTimeDate:entry.one_time_date ?? today(),
      startsOn:entry.starts_on ?? today(),endsOn:entry.ends_on ?? "",
      startTime:entry.start_time.slice(0,5),endTime:entry.end_time.slice(0,5),
      room:entry.room ?? "",meetingUrl:entry.meeting_url ?? "",closeoutMinutes:String(entry.closeout_minutes),
    });
    setFormError(""); setModalOpen(true);
  };
  const save = async () => {
    const closeout = Number(form.closeoutMinutes);
    if (!form.batchId || !form.instructorProfileId || form.title.trim().length < 2 || !form.startTime || !form.endTime || form.endTime <= form.startTime) {
      setFormError("Choose a Section and its assigned instructor, enter a timetable title, and provide a valid start and end time."); return;
    }
    if (form.scheduleType === "weekly" && (!form.weekdays.length || !form.startsOn || (form.endsOn && form.endsOn < form.startsOn))) {
      setFormError("Choose at least one weekday and a valid weekly date range."); return;
    }
    if (form.scheduleType === "one_time" && !form.oneTimeDate) {
      setFormError("Choose the date for this one-time class."); return;
    }
    if (!Number.isInteger(closeout) || closeout < 0 || closeout > 240) {
      setFormError("Automatic closeout must be between 0 and 240 minutes."); return;
    }
    if (form.deliveryMode !== "in_person" && !form.meetingUrl.trim()) {
      setFormError("Online and hybrid classes require an online meeting link."); return;
    }
    if (form.deliveryMode !== "online" && !form.room.trim()) {
      setFormError("Physical and hybrid classes require a classroom or venue."); return;
    }
    if (form.meetingUrl.trim() && !/^https:\/\//i.test(form.meetingUrl.trim())) {
      setFormError("Meeting links must start with https://."); return;
    }
    setSaving(true); setFormError("");
    try {
      await manageTimetable({
        p_action:editing?"update":"create",p_timetable_id:editing?.id ?? null,p_batch_id:form.batchId,
        p_schedule_type:form.scheduleType,p_title:form.title.trim(),
        p_weekday_numbers:form.scheduleType==="weekly"?form.weekdays:null,
        p_one_time_date:form.scheduleType==="one_time"?form.oneTimeDate:null,
        p_starts_on:form.scheduleType==="weekly"?form.startsOn:null,
        p_ends_on:form.scheduleType==="weekly"?(form.endsOn||null):null,
        p_start_time:form.startTime,p_end_time:form.endTime,
        p_room:form.deliveryMode==="online"?null:form.room.trim()||null,p_meeting_url:form.deliveryMode==="in_person"?null:form.meetingUrl.trim()||null,p_closeout_minutes:closeout,
        p_instructor_profile_id:form.instructorProfileId,p_delivery_mode:form.deliveryMode,
      });
      setModalOpen(false); notify(editing?"Timetable draft updated.":"Timetable saved as a draft."); await load();
    } catch (cause) {
      setFormError(cause instanceof Error?cause.message:"Unable to save timetable.");
    } finally { setSaving(false); }
  };
  const publish = async (entry: TimetableEntry) => {
    const section = sections.find(item=>item.id===entry.batch_id);
    if (section?.status !== "active") { setError("Activate the Section before publishing its timetable. Planned Sections can have draft schedules, but sessions are generated only for active Sections."); return; }
    if (!window.confirm("Publish this timetable? The system will generate upcoming class sessions from its schedule.")) return;
    setError("");
    try { const count=await publishTimetable(entry.id); notify("Timetable published. "+count+" upcoming session(s) generated."); await load(); }
    catch(cause) { setError(cause instanceof Error?cause.message:"Unable to publish timetable."); }
  };
  const pause = async (entry: TimetableEntry) => {
    const reason=window.prompt("Why are you pausing this timetable?");
    if (!reason?.trim()) return;
    setError("");
    try { const count=await pauseTimetable(entry.id,reason.trim()); notify("Timetable paused. "+count+" future session(s) cancelled."); await load(); }
    catch(cause) { setError(cause instanceof Error?cause.message:"Unable to pause timetable."); }
  };

  const visible = useMemo(() => entries.filter(entry => {
    const section=sections.find(item=>item.id===entry.batch_id);
    const course=section?courses.find(item=>item.id===section.course_id):undefined;
    const statusMatch=filter==="All schedules"||statusLabel[entry.status]===filter;
    return statusMatch && [entry.title,section?.display_name??"",section?.batch_code??"",course?.title??"",course?.code??"",entry.room??"",statusLabel[entry.status]].join(" ").toLowerCase().includes(search.toLowerCase());
  }),[entries,sections,courses,filter,search]);
  const published=entries.filter(item=>item.status==="published").length;
  const drafts=entries.filter(item=>item.status==="draft").length;

  if (role!=="Admin" && role!=="Super Admin") return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only Admin and Super Admin can manage institutional timetables."/></div>;

  return <div className="training-batches-page">
    <div className="hero-row"><div><span className="page-title">Timetable</span><span className="page-subtitle">Create schedules for each Section. Published timetables generate the class sessions used by instructors, students and attendance.</span></div><Action icon="plus" onClick={openCreate} disabled={!selectableSections.length}>Create timetable</Action></div>
    <div className="kpi-grid">
      <Kpi label="Total schedules" value={String(entries.length)} change="Across all Sections" icon="calendar" tone="blue"/>
      <Kpi label="Published" value={String(published)} change="Live schedules" icon="check" tone="green"/>
      <Kpi label="Drafts" value={String(drafts)} change="Not visible to students" icon="clock" tone="amber"/>
      <Kpi label="Sections available" value={String(selectableSections.length)} change="Planned or active" icon="book" tone="coral"/>
    </div>
    <div className="status-banner"><Icon name="calendar"/><div><strong>Timetable → Class Sessions → Attendance</strong><span>One schedule can generate recurring sessions. Instructor and student access follows the Section's active assignments and enrolments.</span></div><Badge tone="success">{role} workspace</Badge></div>
    {!selectableSections.length && <div className="security-note"><Icon name="alert"/><div><strong>Create or activate a Section first</strong><span>Timetables are attached to Sections, not directly to courses. This keeps course, cohort, instructor and student schedules connected.</span></div></div>}
    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={()=>void load()}>Refresh</Action></div>}
    <div className="card directory-card">
      <SectionTitle title="Institution timetable" subtitle="Weekly schedules and one-time classes. Drafts can be edited; published schedules can be paused." action={<Action compact variant="secondary" icon="clock" onClick={()=>void load()} disabled={loading}>Refresh</Action>}/>
      <div className="toolbar" style={{marginTop:14}}><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search timetables" placeholder="Search title, Section, course or room…" value={search} onChange={event=>setSearch(event.target.value)}/></div><SelectControl options={["All schedules","Draft","Published","Paused","Archived"]} value={filter} onChange={setFilter}/></div>
      {loading?<StateBlock icon="clock" title="Loading timetables" detail="Retrieving the institution's saved schedules."/>:
        visible.length===0?<StateBlock icon="calendar" title={entries.length?"No matching schedules":"No timetables created yet"} detail={entries.length?"Try another search or status filter.":"Create the first Section timetable. It will remain a draft until an administrator publishes it."}/>:
        <div className="training-batches-table-wrap"><div className="training-batches-table">
          <div className="training-batches-row training-batches-row--head"><span>Schedule</span><span>Section / course</span><span>Instructor / shift</span><span>Days / date</span><span>Time</span><span>Delivery / venue</span><span>Status</span><span>Actions</span></div>
          {visible.map(entry=>{
            const section=sections.find(item=>item.id===entry.batch_id);
            const course=section?courses.find(item=>item.id===section.course_id):undefined;
            const period=section?periods.find(item=>item.id===section.academic_period_id):undefined;
            const days=entry.schedule_type==="weekly"?weekdaysLabel(entry.weekday_numbers):entry.one_time_date??"—";
            const sectionName=section?section.display_name+" · "+(course?.code??""):"Section unavailable";
            const instructor=instructors.find(item=>item.id===entry.instructor_profile_id);
            const shift=section?shifts.find(item=>item.id===section.shift_id):undefined;
            return <div className="training-batches-row" key={entry.id}>
              <span><strong>{entry.title}</strong><small>{period?.name??"Academic period unavailable"} · {entry.schedule_type==="weekly"?"Weekly":"One-time"}</small></span>
              <span>{sectionName}<small>{section?.batch_code??""}</small></span>
              <span>{instructor?.full_name??"Instructor not set"}<small>{shift?.name??"No shift assigned"}</small></span>
              <span>{days}{entry.schedule_type==="weekly"&&<small>{entry.starts_on} → {entry.ends_on??"No end date"}</small>}</span>
              <span>{entry.start_time.slice(0,5)}–{entry.end_time.slice(0,5)}</span>
              <span>{entry.delivery_mode==="online"?"Online class":entry.delivery_mode==="hybrid"?"Hybrid class":"On-site"}<small>{entry.room??entry.meeting_url??"Venue not set"}</small></span>
              <span><Badge tone={statusTone[entry.status]}>{statusLabel[entry.status]}</Badge></span>
              <span className="training-batches-actions">
                {(entry.status==="draft"||entry.status==="paused")&&<Action compact variant="secondary" onClick={()=>openEdit(entry)}>Edit</Action>}
                {(entry.status==="draft"||entry.status==="paused")&&<Action compact onClick={()=>void publish(entry)}>Publish</Action>}
                {entry.status==="published"&&<Action compact variant="danger" onClick={()=>void pause(entry)}>Pause</Action>}
              </span>
            </div>;
          })}
        </div></div>}
    </div>
    {modalOpen&&<div className="modal-backdrop timetable-modal-backdrop"><div className="modal timetable-modal" role="dialog" aria-modal="true" aria-label="Timetable editor">
      <div className="modal__head"><div><span className="section-title__main">{editing?"Edit timetable draft":"Create timetable"}</span><span>Schedules are saved as drafts until published.</span></div><button className="icon-action" type="button" onClick={()=>setModalOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
      <div className="form-grid timetable-form-grid">
        <label className="field field--full"><span>Section</span><select className="select-control" value={form.batchId} onChange={e=>{const batchId=e.target.value;update("batchId",batchId);update("instructorProfileId",instructorsForSection(batchId)[0]?.id??"");}}>{selectableSections.map(section=><option key={section.id} value={section.id}>{sectionLabel(section,courses,periods)}</option>)}</select></label>
        <div className="field field--full timetable-context"><span>Academic details from the selected Section</span><div><strong>{programmes.find(item=>item.id===courses.find(course=>course.id===sections.find(section=>section.id===form.batchId)?.course_id)?.programme_id)?.name ?? "Programme not assigned"} · {courses.find(item=>item.id===sections.find(section=>section.id===form.batchId)?.course_id)?.title ?? "Course not selected"}</strong><small>{periods.find(item=>item.id===sections.find(section=>section.id===form.batchId)?.academic_period_id)?.name ?? "Academic period unavailable"} · {sections.find(section=>section.id===form.batchId)?.display_name ?? "Section unavailable"} · {shiftForSection(form.batchId)?.name ?? "No shift assigned"} · Time zone: {timezone}</small></div></div>
        <label className="field field--full"><span>Assigned instructor</span><select className="select-control" value={form.instructorProfileId} onChange={e=>update("instructorProfileId",e.target.value)}><option value="">Choose an assigned instructor</option>{instructorsForSection(form.batchId).map(person=><option key={person.id} value={person.id}>{person.full_name}{person.employee_number?" · "+person.employee_number:""}</option>)}</select><small>Only active instructors assigned to this Section are available.</small></label>
        <label className="field field--full"><span>Timetable title</span><input className="field__control" value={form.title} onChange={e=>update("title",e.target.value)} placeholder="e.g. Web Development — Core Sessions"/></label>
        <label className="field"><span>Schedule type</span><select className="select-control" value={form.scheduleType} onChange={e=>update("scheduleType",e.target.value as TimetableScheduleType)}><option value="weekly">Weekly recurring</option><option value="one_time">One-time class</option></select></label>
        {form.scheduleType==="weekly"?<>
          <div className="field field--full"><span>Teaching days</span><div className="toolbar">{dayNames.map((day,index)=><label key={day} className="timetable-day"><input type="checkbox" checked={form.weekdays.includes(index+1)} onChange={e=>update("weekdays",e.target.checked?[...form.weekdays,index+1]:form.weekdays.filter(value=>value!==index+1))}/>{day.slice(0,3)}</label>)}</div></div>
          <label className="field"><span>Starts on</span><input className="field__control" type="date" value={form.startsOn} onChange={e=>update("startsOn",e.target.value)}/></label>
          <label className="field"><span>Ends on (optional)</span><input className="field__control" type="date" value={form.endsOn} onChange={e=>update("endsOn",e.target.value)}/></label>
        </>:<label className="field field--full"><span>Class date</span><input className="field__control" type="date" value={form.oneTimeDate} onChange={e=>update("oneTimeDate",e.target.value)}/></label>}
        <label className="field"><span>Start time</span><input className="field__control" type="time" value={form.startTime} onChange={e=>update("startTime",e.target.value)}/></label>
        <label className="field"><span>End time</span><input className="field__control" type="time" value={form.endTime} onChange={e=>update("endTime",e.target.value)}/></label>
        <label className="field field--full"><span>Class delivery method</span><select className="select-control" value={form.deliveryMode} onChange={e=>update("deliveryMode",e.target.value as TimetableDeliveryMode)}><option value="in_person">Physical / on-site</option><option value="online">Online</option><option value="hybrid">Hybrid (physical + online)</option></select></label>
        {form.deliveryMode!=="online"&&<label className="field"><span>Classroom / physical venue</span><input className="field__control" value={form.room} onChange={e=>update("room",e.target.value)} placeholder="e.g. Lab 2" required/></label>}
        {form.deliveryMode!=="in_person"&&<label className="field"><span>Online meeting link</span><input className="field__control" type="url" value={form.meetingUrl} onChange={e=>update("meetingUrl",e.target.value)} placeholder="https://…" required/></label>}
        <label className="field field--full"><span>Automatic closeout (minutes)</span><input className="field__control" type="number" min="0" max="240" value={form.closeoutMinutes} onChange={e=>update("closeoutMinutes",e.target.value)}/></label>
      </div>
      {formError&&<div className="form-message error"><Icon name="alert" size={15}/>{formError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={()=>setModalOpen(false)} disabled={saving}>Cancel</Action><Action onClick={()=>void save()} disabled={saving}>{saving?"Saving…":"Save draft"}</Action></div>
    </div></div>}
  </div>;
}
