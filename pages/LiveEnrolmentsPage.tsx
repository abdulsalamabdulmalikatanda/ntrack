import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { getSupabaseClient } from "../src/lib/supabase";
import { Action, Badge, Icon, Kpi, SectionTitle, SelectControl, StateBlock } from "../components/ui";

type Props = { role: Role; notify: (message: string) => void };
type EnrolmentRow = {
  id: string;
  student_profile_id: string;
  batch_id: string;
  course_id: string;
  status: "active" | "transferred" | "completed" | "withdrawn" | string;
  starts_on: string | null;
  ends_on: string | null;
  created_at: string;
  student_name: string;
  student_email: string;
  student_number: string;
  section_name: string;
  section_code: string;
  section_status: string;
  course_name: string;
  course_code: string;
  period_name: string;
};

const statusTone = (status: string) => status === "active" ? "success" : status === "withdrawn" ? "danger" : "neutral";

export default function LiveEnrolmentsPage({ role, notify }: Props) {
  const [rows, setRows] = useState<EnrolmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All statuses");
  const [courseFilter, setCourseFilter] = useState("All courses");
  const [sectionFilter, setSectionFilter] = useState("All sections");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: enrolments, error: enrolmentError } = await supabase
        .from("batch_enrolments")
        .select("id,student_profile_id,batch_id,course_id,status,starts_on,ends_on,created_at")
        .order("created_at", { ascending: false });
      if (enrolmentError) throw enrolmentError;
      const records = enrolments ?? [];
      const studentIds = [...new Set(records.map(row => row.student_profile_id))];
      const batchIds = [...new Set(records.map(row => row.batch_id))];
      const courseIds = [...new Set(records.map(row => row.course_id))];

      const [studentProfiles, studentNumbers, batches, courses] = await Promise.all([
        studentIds.length ? supabase.from("profiles").select("id,full_name,email").in("id", studentIds) : Promise.resolve({ data: [], error: null }),
        studentIds.length ? supabase.from("student_profiles").select("profile_id,student_number").in("profile_id", studentIds) : Promise.resolve({ data: [], error: null }),
        batchIds.length ? supabase.from("training_batches").select("id,display_name,batch_code,status,academic_period_id").in("id", batchIds) : Promise.resolve({ data: [], error: null }),
        courseIds.length ? supabase.from("courses").select("id,code,title").in("id", courseIds) : Promise.resolve({ data: [], error: null }),
      ]);
      if (studentProfiles.error) throw studentProfiles.error;
      if (studentNumbers.error) throw studentNumbers.error;
      if (batches.error) throw batches.error;
      if (courses.error) throw courses.error;

      const periodIds = [...new Set((batches.data ?? []).map(row => row.academic_period_id).filter(Boolean))];
      const periods = periodIds.length
        ? await supabase.from("academic_periods").select("id,name,code").in("id", periodIds)
        : { data: [], error: null };
      if (periods.error) throw periods.error;

      const profileById = new Map((studentProfiles.data ?? []).map(row => [row.id, row]));
      const numberById = new Map((studentNumbers.data ?? []).map(row => [row.profile_id, row.student_number]));
      const batchById = new Map((batches.data ?? []).map(row => [row.id, row]));
      const courseById = new Map((courses.data ?? []).map(row => [row.id, row]));
      const periodById = new Map((periods.data ?? []).map(row => [row.id, row]));

      setRows(records.map(row => {
        const profile = profileById.get(row.student_profile_id);
        const batch = batchById.get(row.batch_id);
        const course = courseById.get(row.course_id);
        const period = batch?.academic_period_id ? periodById.get(batch.academic_period_id) : null;
        return {
          ...row,
          student_name: profile?.full_name ?? "Student profile unavailable",
          student_email: profile?.email ?? "",
          student_number: numberById.get(row.student_profile_id) ?? "Not assigned",
          section_name: batch?.display_name ?? "Section unavailable",
          section_code: batch?.batch_code ?? "",
          section_status: batch?.status ?? "unknown",
          course_name: course?.title ?? "Course unavailable",
          course_code: course?.code ?? "",
          period_name: period ? period.name + (period.code ? " · " + period.code : "") : "—",
        };
      }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load enrolment records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const courses = useMemo(() => [...new Set(rows.map(row => row.course_code ? row.course_code + " · " + row.course_name : row.course_name))].sort(), [rows]);
  const sections = useMemo(() => [...new Set(rows.map(row => row.section_code ? row.section_code + " · " + row.section_name : row.section_name))].sort(), [rows]);
  const visible = useMemo(() => rows.filter(row => {
    const course = row.course_code ? row.course_code + " · " + row.course_name : row.course_name;
    const section = row.section_code ? row.section_code + " · " + row.section_name : row.section_name;
    const haystack = [row.student_name,row.student_email,row.student_number,row.course_code,row.course_name,row.section_code,row.section_name,row.period_name,row.status].join(" ").toLowerCase();
    return haystack.includes(search.trim().toLowerCase())
      && (statusFilter === "All statuses" || row.status === statusFilter.toLowerCase())
      && (courseFilter === "All courses" || course === courseFilter)
      && (sectionFilter === "All sections" || section === sectionFilter);
  }), [rows,search,statusFilter,courseFilter,sectionFilter]);

  if (role !== "Admin" && role !== "Super Admin") {
    return <div className="card"><StateBlock icon="shield" title="Access restricted" detail="Only institutional administrators can view the institution-wide enrolment register."/></div>;
  }

  const activeCount = rows.filter(row => row.status === "active").length;
  const historyCount = rows.length - activeCount;

  return <div className="training-batches-page">
    <div className="hero-row">
      <div><span className="page-title">Enrolments</span><span className="page-subtitle">Live student enrolment records across courses and Sections. Transfers remain in the history.</span></div>
      <Action compact variant="secondary" icon="refresh-cw" onClick={() => void load()} disabled={loading}>Refresh</Action>
    </div>
    <div className="kpi-grid">
      <Kpi label="Total records" value={String(rows.length)} change="Current and historical enrolments" icon="users" tone="blue"/>
      <Kpi label="Active enrolments" value={String(activeCount)} change="Students currently enrolled" icon="check" tone="green"/>
      <Kpi label="Historical records" value={String(historyCount)} change="Transfers and completed/withdrawn records" icon="clock" tone="amber"/>
    </div>
    {error && <div className="form-message error"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}
    <div className="card directory-card">
      <SectionTitle title="Institution enrolment register" subtitle="Search by student name, student ID, course or Section. Records are read from the secured enrolment table."/>
      <div className="toolbar" style={{marginTop:14,flexWrap:"wrap"}}>
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search enrolments" placeholder="Search student, ID, course or Section…" value={search} onChange={event => setSearch(event.target.value)}/></div>
        <SelectControl options={["All statuses","Active","Transferred","Completed","Withdrawn"]} value={statusFilter} onChange={setStatusFilter}/>
        <SelectControl options={["All courses",...courses]} value={courseFilter} onChange={setCourseFilter}/>
        <SelectControl options={["All sections",...sections]} value={sectionFilter} onChange={setSectionFilter}/>
      </div>
      {loading ? <StateBlock icon="clock" title="Loading enrolments" detail="Retrieving secured enrolment and student records."/> :
        visible.length === 0 ? <StateBlock icon="users" title={rows.length ? "No matching enrolments" : "No enrolment records yet"} detail={rows.length ? "Try changing your search or filters." : "When approved students are enrolled into active Sections, their records will appear here. No sample records are displayed."}/> :
        <div className="training-batches-table-wrap"><div className="training-batches-table">
          <div className="training-batches-row training-batches-row--head" style={{gridTemplateColumns:"1.5fr 1.25fr 1.35fr 1fr .8fr 1fr"}}><span>Student</span><span>Course</span><span>Section</span><span>Academic period</span><span>Status</span><span>Dates</span></div>
          {visible.map(row => <div className="training-batches-row" key={row.id} style={{gridTemplateColumns:"1.5fr 1.25fr 1.35fr 1fr .8fr 1fr"}}>
            <span><strong>{row.student_name}</strong><small>{row.student_number}{row.student_email ? " · " + row.student_email : ""}</small></span>
            <span><strong>{row.course_code || "—"}</strong><small>{row.course_name}</small></span>
            <span><strong>{row.section_name}</strong><small>{row.section_code}{row.section_status !== "active" ? " · " + row.section_status : ""}</small></span>
            <span>{row.period_name}</span>
            <span><Badge tone={statusTone(row.status)}>{row.status}</Badge></span>
            <span>{row.starts_on || "—"}{row.ends_on ? " – " + row.ends_on : ""}</span>
          </div>)}
        </div></div>
      }
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>Enrolment history is preserved</strong><span>Student enrolments are created and transferred through the secure database workflow. This register is read-only; it does not bypass approval checks or write directly to enrolment records.</span></div></div>
  </div>;
}
