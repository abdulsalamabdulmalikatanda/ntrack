import { useEffect, useState } from "react";
import type { Role, IconName } from "../types";
import { Action, Badge, DataTable, Icon, Kpi, Quick, SectionTitle } from "../components/ui";
import { users } from "../data/demoData";
import { listInstitutionActivity, type InstitutionActivity, type InstitutionOverview } from "../src/services/institutionWorkspaceService";
import { listMyCertificates } from "../src/services/awardService";
import { getSupabaseClient } from "../src/lib/supabase";
import { listMyAttendanceHistory, type MyAttendanceHistoryRow } from "../src/services/myAttendanceHistoryService";
import { listMyTimetable, type MyTimetableEntry } from "../src/services/myTimetableService";
import { getInstructorWorkspace, type InstructorWorkspaceData } from "../src/services/instructorWorkspaceService";
import AnnouncementDashboardPreview from "../components/AnnouncementDashboardPreview";

const sessionRows = [
  ["CSC-201", "Computer Studies", "Today · 09:00", "34 / 42", "In progress"],
  ["BUS-105", "Business Fundamentals", "Today · 11:00", "0 / 38", "Scheduled"],
  ["DES-110", "Design Principles", "Today · 13:30", "0 / 31", "Scheduled"],
  ["MAT-203", "Applied Mathematics", "Tomorrow · 10:00", "0 / 36", "Scheduled"],
];

function downloadFile(filename: string, content: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

const roleMetrics: Record<Role, [string, string, string, IconName, string][]> = {
  "Super Admin": [["Total students","1,248","8.2% this term","users","coral"],["Administrators","6","All active","shield","blue"],["Total instructors","48","3 added this month","person","amber"],["Today's attendance","92.4%","Across 18 sessions","chart","green"]],
  Admin: [["Total students","1,248","1,173 active","users","coral"],["Pending approvals","12","4 verified today","person","blue"],["Active courses","32","4 start this week","book","amber"],["Today's attendance","92.4%","2.8% vs last week","chart","green"]],
  Instructor: [["Assigned courses","4","126 students","book","coral"],["Today's sessions","3","1 in progress","calendar","blue"],["Checked in","34","8 outstanding","check","green"],["Course attendance","91.8%","2.1% improvement","chart","amber"]],
  Student: [["Student ID","ONT-26-001","Active account","id","coral"],["Attendance","94.8%","Above 90% target","chart","green"],["Enrolled courses","4","2026/2027","book","blue"],["Awards earned","2","1 new certificate","award","amber"]],
};


type StudentDashboardCertificate = { id: string; certificate_number: string; status: string; issued_at: string; certificate_title: string; criteria_snapshot: Record<string, unknown> };

export default function Dashboard({ role, navigate, openModal, liveOverview, displayName, isLiveAccount = false }: { role: Role; navigate: (page: string) => void; openModal: (type: string) => void; liveOverview?: InstitutionOverview | null; displayName?: string; isLiveAccount?: boolean }) {
  const [studentCertificates, setStudentCertificates] = useState<StudentDashboardCertificate[]>([]);
  const [studentCertificatesLoading, setStudentCertificatesLoading] = useState(false);
  const [studentCertificatesError, setStudentCertificatesError] = useState("");
  const [studentAttendance, setStudentAttendance] = useState<MyAttendanceHistoryRow[]>([]);
  const [studentTimetable, setStudentTimetable] = useState<MyTimetableEntry[]>([]);
  const [studentShifts, setStudentShifts] = useState<string[]>([]);
  const [studentWorkspaceLoading, setStudentWorkspaceLoading] = useState(false);
  const [studentWorkspaceError, setStudentWorkspaceError] = useState("");
  const [instructorWorkspace, setInstructorWorkspace] = useState<InstructorWorkspaceData | null>(null);
  const [instructorWorkspaceLoading, setInstructorWorkspaceLoading] = useState(false);
  const [instructorWorkspaceError, setInstructorWorkspaceError] = useState("");
  const [institutionActivity, setInstitutionActivity] = useState<InstitutionActivity[]>([]);
  const [institutionActivityLoading, setInstitutionActivityLoading] = useState(false);
  const [institutionActivityError, setInstitutionActivityError] = useState("");
  const [activityRefresh, setActivityRefresh] = useState(0);
  useEffect(() => {
    if (!isLiveAccount || role !== "Student") return;
    let active = true;
    setStudentCertificatesLoading(true);
    setStudentCertificatesError("");
    void listMyCertificates().then(records => {
      if (active) setStudentCertificates(records as StudentDashboardCertificate[]);
    }).catch(error => {
      if (active) setStudentCertificatesError(error instanceof Error ? error.message : "Unable to load your awards.");
    }).finally(() => {
      if (active) setStudentCertificatesLoading(false);
    });
    return () => { active = false; };
  }, [isLiveAccount, role]);
  useEffect(() => {
    if (!isLiveAccount || role !== "Student") return;
    let active = true;
    setStudentWorkspaceLoading(true);
    setStudentWorkspaceError("");
    const today = new Date();
    const fromDate = [today.getFullYear(), String(today.getMonth()+1).padStart(2,"0"), String(today.getDate()).padStart(2,"0")].join("-");
    const start = new Date(today.getTime() - 29 * 86400000);
    const since = [start.getFullYear(), String(start.getMonth()+1).padStart(2,"0"), String(start.getDate()).padStart(2,"0")].join("-");
    void Promise.all([
      listMyAttendanceHistory({ fromDate: since, throughDate: fromDate }),
      getSupabaseClient().auth.getUser(),
    ]).then(async ([attendance, authResult]) => {
      if (authResult.error) throw authResult.error;
      if (!authResult.data.user) throw new Error("Sign in again to view your assigned shifts.");
      const { data: assignments, error: shiftError } = await getSupabaseClient()
        .from("student_shift_assignments")
        .select("training_shifts!inner(name,sort_order)")
        .eq("student_profile_id", authResult.data.user.id)
        .is("ended_at", null);
      if (shiftError) throw shiftError;
      const shiftNames = (assignments ?? [])
        .map((row: any) => row.training_shifts?.name as string | undefined)
        .filter((name): name is string => Boolean(name));
      if (active) {
        setStudentAttendance(attendance);
        setStudentTimetable([]);
        setStudentShifts([...new Set(shiftNames)]);
      }
    }).catch(error => {
      if (active) setStudentWorkspaceError(error instanceof Error ? error.message : "Unable to load your learning summary.");
    }).finally(() => { if (active) setStudentWorkspaceLoading(false); });
    return () => { active = false; };
  }, [isLiveAccount, role]);

  useEffect(() => {
    if (!isLiveAccount || role !== "Instructor") return;
    let active = true;
    setInstructorWorkspaceLoading(true);
    setInstructorWorkspaceError("");
    void getSupabaseClient().auth.getSession().then(({ data }) => {
      if (!data.session?.access_token) throw new Error("Your session has expired. Sign in again.");
      return getInstructorWorkspace(data.session.access_token);
    }).then(data => { if (active) setInstructorWorkspace(data); })
      .catch(error => { if (active) setInstructorWorkspaceError(error instanceof Error ? error.message : "Unable to load your teaching summary."); })
      .finally(() => { if (active) setInstructorWorkspaceLoading(false); });
    return () => { active = false; };
  }, [isLiveAccount, role]);


  useEffect(() => {
    if (!isLiveAccount || role !== "Super Admin") return;
    let active = true;
    const loadActivity = () => {
      setInstitutionActivityLoading(true);
      setInstitutionActivityError("");
      void getSupabaseClient().auth.getSession().then(({ data }) => {
        if (!data.session?.access_token) throw new Error("Your session has expired. Sign in again.");
        return listInstitutionActivity(data.session.access_token);
      }).then(records => { if (active) setInstitutionActivity(records); })
        .catch(error => { if (active) setInstitutionActivityError(error instanceof Error ? error.message : "Unable to load institutional updates."); })
        .finally(() => { if (active) setInstitutionActivityLoading(false); });
    };
    loadActivity();
    const interval = window.setInterval(loadActivity, 60000);
    return () => { active = false; window.clearInterval(interval); };
  }, [isLiveAccount, role, activityRefresh]);

  const firstName = (displayName || users[role].name).split(" ")[0].replace("Dr.", "").trim();
  if (liveOverview && role === "Super Admin") return <>
    <div className="hero-row"><div><span className="page-title">Institutional oversight</span><span className="page-subtitle">Live institutional overview for {liveOverview.organisation.name}.</span></div></div>
    <div className="kpi-grid">
      <Kpi label="Active students" value={String(liveOverview.active_students)} change="Live student records" icon="users" tone="coral"/>
      <Kpi label="Active instructors" value={String(liveOverview.active_instructors)} change="Live staff records" icon="person" tone="amber"/>
      <Kpi label="Active Sections" value={String(liveOverview.active_classes)} change="Planned and active Sections" icon="book" tone="blue"/>
      <Kpi label="Sessions today" value={String(liveOverview.sessions_today)} change="Scheduled for today" icon="calendar" tone="green"/>
    </div>
    <div className="kpi-grid">
      <Kpi label="Pending applications" value={String(liveOverview.pending_approvals)} change="Awaiting student review" icon="alert" tone="amber"/>
      <Kpi label="Upcoming sessions" value={String(liveOverview.upcoming_sessions)} change="Next seven days" icon="clock" tone="blue"/>
      <Kpi label="Present today" value={String(liveOverview.attendance_today.present)} change="Recorded present entries" icon="check" tone="green"/>
      <Kpi label="Late today" value={String(liveOverview.attendance_today.late)} change="Recorded late entries" icon="clock" tone="coral"/>
    </div>
    <div className="kpi-grid">
      <Kpi label="Active administrators" value={String(liveOverview.active_admins ?? 0)} change="Active admin accounts" icon="shield" tone="blue"/>
      <Kpi label="Programmes" value={String(liveOverview.total_programmes)} change="Institutional catalogue" icon="book" tone="coral"/>
      <Kpi label="Courses" value={String(liveOverview.total_courses)} change="Institutional catalogue" icon="book" tone="amber"/>
      <Kpi label="Active enrolments" value={String(liveOverview.active_enrolments)} change="Students in active Sections" icon="users" tone="green"/>
    </div>

    <div className="card super-admin-activity-card">
      <SectionTitle title="What's happening" subtitle="Recent institutional activity from the audit trail." action={<div className="dashboard-activity-actions"><Action variant="ghost" compact onClick={() => setActivityRefresh(value => value + 1)}>Refresh</Action><Action variant="ghost" compact onClick={() => navigate("Audit Logs")}>View audit log <Icon name="arrow" size={15}/></Action></div>}/>
      {institutionActivityLoading ? <div className="data-note">Loading recent institutional updates…</div> :
       institutionActivityError ? <div className="data-note">{institutionActivityError}</div> :
       institutionActivity.length === 0 ? <div className="data-note">No recent institutional activity has been recorded yet.</div> :
       <div className="super-admin-activity-list">{institutionActivity.map(item => <div className="super-admin-activity-item" key={item.id}>
         <span className={item.action === "student.registration_submitted" || item.action === "device.reactivation_requested" || item.outcome !== "success" ? "super-admin-activity-icon is-alert" : "super-admin-activity-icon is-success"}><Icon name={item.action === "student.registration_submitted" || item.action === "device.reactivation_requested" || item.outcome !== "success" ? "alert" : "check"} size={15}/></span>
         <div className="super-admin-activity-copy"><strong>{item.summary}</strong><span>{item.actor_name} · {item.action === "student.registration_submitted" || item.action === "device.reactivation_requested" || item.outcome !== "success" ? "Needs review" : "Completed"}</span></div>
         <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("en-NG",{dateStyle:"medium",timeStyle:"short"})}</time>
       </div>)}</div>}
    </div>
    <div className="analytics-grid">
      <div className="card quick-card"><SectionTitle title="Today's recorded attendance" subtitle="Counts reflect saved records only; unrecorded students are not assumed absent."/>
        <div className="dashboard-stat-row"><span>Present</span><strong>{liveOverview.attendance_today.present}</strong></div>
        <div className="dashboard-stat-row"><span>Late</span><strong>{liveOverview.attendance_today.late}</strong></div>
        <div className="dashboard-stat-row"><span>Absent</span><strong>{liveOverview.attendance_today.absent}</strong></div>
        <div className="dashboard-stat-row"><span>Excused</span><strong>{liveOverview.attendance_today.excused}</strong></div>
        <div className="dashboard-stat-row"><span>Total recorded</span><strong>{liveOverview.attendance_today.recorded}</strong></div>
      </div>
      <div className="card quick-card"><SectionTitle title="Institutional priorities" subtitle="Live operational shortcuts"/>
        <Quick icon="users" title="Student applications" detail={liveOverview.pending_approvals + " pending applications"} action="Review" onClick={() => navigate("Student Approvals")}/>
        <Quick icon="calendar" title="Class sessions" detail={liveOverview.sessions_today + " sessions scheduled today"} action="Open" onClick={() => navigate("Class Sessions")}/>
        <Quick icon="chart" title="Attendance reports" detail="Review recorded attendance and trends" action="View" onClick={() => navigate("Reports & Analytics")}/>
        <Quick icon="file" title="Audit trail" detail="Review institutional changes" action="Open" onClick={() => navigate("Audit Logs")}/>
      </div>
    </div>
  </>;
  if (liveOverview && role === "Admin") return <>
    <div className="hero-row"><div><span className="page-title">Good day, {firstName}</span><span className="page-subtitle">Live operational overview for {liveOverview.organisation.name}.</span></div></div>
    <div className="kpi-grid">
      <Kpi label="Active students" value={String(liveOverview.active_students)} change="Live student records" icon="users" tone="coral"/>
      <Kpi label="Active instructors" value={String(liveOverview.active_instructors)} change="Live staff records" icon="person" tone="amber"/>
      <Kpi label="Active Sections" value={String(liveOverview.active_classes)} change="Planned and active Sections" icon="book" tone="blue"/>
      <Kpi label="Sessions today" value={String(liveOverview.sessions_today)} change="Scheduled for today" icon="calendar" tone="green"/>
    </div>
    <div className="kpi-grid">
      <Kpi label="Pending applications" value={String(liveOverview.pending_approvals)} change="Awaiting student review" icon="alert" tone="amber"/>
      <Kpi label="Upcoming sessions" value={String(liveOverview.upcoming_sessions)} change="Next seven days" icon="clock" tone="blue"/>
      <Kpi label="Present today" value={String(liveOverview.attendance_today.present)} change="Recorded present entries" icon="check" tone="green"/>
      <Kpi label="Late today" value={String(liveOverview.attendance_today.late)} change="Recorded late entries" icon="clock" tone="coral"/>
    </div>
    <div className="kpi-grid">
      <Kpi label="Programmes" value={String(liveOverview.total_programmes)} change="Institutional catalogue" icon="book" tone="blue"/>
      <Kpi label="Courses" value={String(liveOverview.total_courses)} change="Institutional catalogue" icon="book" tone="coral"/>
      <Kpi label="Active enrolments" value={String(liveOverview.active_enrolments)} change="Students in active Sections" icon="users" tone="green"/>
      <Kpi label="Active Sections" value={String(liveOverview.active_classes)} change="Planned and active Sections" icon="calendar" tone="amber"/>
    </div>
    <div className="analytics-grid">
      <div className="card quick-card"><SectionTitle title="Today's recorded attendance" subtitle="Counts reflect saved records only; unrecorded students are not assumed absent."/>
        <div className="dashboard-stat-row"><span>Present</span><strong>{liveOverview.attendance_today.present}</strong></div>
        <div className="dashboard-stat-row"><span>Late</span><strong>{liveOverview.attendance_today.late}</strong></div>
        <div className="dashboard-stat-row"><span>Absent</span><strong>{liveOverview.attendance_today.absent}</strong></div>
        <div className="dashboard-stat-row"><span>Excused</span><strong>{liveOverview.attendance_today.excused}</strong></div>
        <div className="dashboard-stat-row"><span>Total recorded</span><strong>{liveOverview.attendance_today.recorded}</strong></div>
      </div>
      <div className="card quick-card"><SectionTitle title="Institutional priorities" subtitle="Live operational shortcuts"/>
        <Quick icon="users" title="Student applications" detail={liveOverview.pending_approvals + " pending applications"} action="Review" onClick={() => navigate("Student Approvals")}/>
        <Quick icon="calendar" title="Class sessions" detail={liveOverview.sessions_today + " sessions scheduled today"} action="Open" onClick={() => navigate("Class Sessions")}/>
        <Quick icon="chart" title="Attendance reports" detail="Review recorded attendance and trends" action="View" onClick={() => navigate("Reports & Analytics")}/>
        <Quick icon="file" title="Institution audit trail" detail="Review institutional changes" action="Open" onClick={() => navigate("Audit Logs")}/>
      </div>
    </div>
  </>;
  if (isLiveAccount && role === "Student") {
    const issued = studentCertificates.filter(certificate => certificate.status === "issued");
    return <>
      <div className="hero-row"><div><span className="page-title">Welcome, {firstName}</span><span className="page-subtitle">Your OnTells Academy learning and achievement overview.</span></div><Action variant="secondary" icon="award" onClick={() => navigate("Awards & Certificates")}>My awards</Action></div>
      <div className="kpi-grid">
        <Kpi label="Attendance rate" value={studentAttendance.length ? (Math.round((studentAttendance.filter(row => row.attendance_status === "present" || row.attendance_status === "late").length / studentAttendance.length) * 1000) / 10).toFixed(1) + "%" : "—"} change="Present + late ÷ recorded entries · last 30 days" icon="chart" tone="blue"/>
        <Kpi label="Recorded sessions" value={String(studentAttendance.length)} change="Last 30 days" icon="calendar" tone="green"/>
        <Kpi label="Assigned shifts" value={String(studentShifts.length)} change="Active institution shift assignments" icon="clock" tone="coral"/>
        <Kpi label="Awards earned" value={String(issued.length)} change="Approved certificates" icon="award" tone="amber"/>
      </div>
      {studentWorkspaceError && <div className="data-note">{studentWorkspaceError}</div>}
      {studentWorkspaceLoading && <div className="data-note">Loading your attendance and timetable summary…</div>}
      <AnnouncementDashboardPreview navigate={navigate}/>
      <div className="analytics-grid">
        <div className="card quick-card"><SectionTitle title="My assigned shifts" subtitle="Your active attendance shifts assigned by the institution." action={<Action variant="ghost" compact onClick={() => navigate("Profile")}>View profile <Icon name="arrow" size={15}/></Action>}/>
          {studentWorkspaceLoading ? <div className="data-note">Loading your shift assignments…</div> :
            studentShifts.length ? studentShifts.map(name => <div className="dashboard-stat-row" key={name}><span>{name}</span><Badge tone="success">Assigned</Badge></div>) :
            <div className="data-note">No active shifts are assigned yet. Contact your institution administrator for assistance.</div>}
        </div>
        <div className="card quick-card"><SectionTitle title="Attendance snapshot" subtitle="Your recorded attendance in the last 30 days"/>
          {(["present","late","absent","excused"] as const).map(status => <div className="dashboard-stat-row" key={status}><span>{status.charAt(0).toUpperCase()+status.slice(1)}</span><strong>{studentAttendance.filter(row=>row.attendance_status===status).length}</strong></div>)}
          <Quick icon="clock" title="Full attendance history" detail="Review your saved attendance records" action="Open" onClick={() => navigate("Session History")}/>
        </div>
      </div>
      <div className="card quick-card">
        <SectionTitle title="My awards & certificates" subtitle="Awards approved by your administrator appear here." action={<Action variant="ghost" compact onClick={() => navigate("Awards & Certificates")}>View all <Icon name="arrow" size={15}/></Action>}/>
        {studentCertificatesLoading ? <div className="data-note">Loading your approved awards…</div> :
          studentCertificatesError ? <div className="data-note">{studentCertificatesError}</div> :
          issued.length === 0 ? <div className="data-note">You do not have an issued attendance award yet. When your Section results are approved, your certificate will appear here.</div> :
          <div className="award-issued-register">{issued.slice(0,3).map(certificate => <div className="award-issued-row" key={certificate.id}>
            <div><strong>{certificate.certificate_title || String(certificate.criteria_snapshot?.award_name ?? "Attendance Award")}</strong><span>{certificate.certificate_number} · Issued {new Date(certificate.issued_at).toLocaleDateString("en-NG")}</span></div>
            <Badge tone="success">Issued</Badge>
            <Action compact variant="secondary" onClick={() => navigate("Awards & Certificates")}>View certificate</Action>
          </div>)}</div>}
      </div>
    </>;
  }
  if (isLiveAccount && role === "Instructor") {
    const batches = instructorWorkspace?.batches ?? [];
    const students = new Set(batches.flatMap(batch => batch.students.map(item => item.student_profile_id))).size;
    const sessions = batches.flatMap(batch => batch.sessions);
    const records = instructorWorkspace?.attendance ?? [];
    const upcomingAll = sessions.filter(session => session.status !== "cancelled" && session.status !== "finalized" && new Date(session.ends_at).getTime() >= Date.now()).sort((a,b)=>a.starts_at.localeCompare(b.starts_at));
    const upcoming = upcomingAll.slice(0,4);
    const present = records.filter(row => row.attendance_status === "present").length;
    const late = records.filter(row => row.attendance_status === "late").length;
    const recorded = records.length;
    const rate = recorded ? ((present + late) / recorded * 100).toFixed(1) + "%" : "—";
    return <>
      <div className="hero-row"><div><span className="page-title">Welcome, {firstName}</span><span className="page-subtitle">Your assigned teaching activity and student attendance.</span></div><Action variant="secondary" icon="arrow" onClick={() => navigate("My Timetable")}>My timetable</Action></div>
      {instructorWorkspaceError && <div className="data-note">{instructorWorkspaceError}</div>}
      {instructorWorkspaceLoading && <div className="data-note">Loading your assigned teaching records…</div>}
      <div className="kpi-grid">
        <Kpi label="Assigned Sections" value={String(batches.length)} change="Active teaching assignments" icon="book" tone="blue"/>
        <Kpi label="Assigned students" value={String(students)} change="Unique active enrolments" icon="users" tone="coral"/>
        <Kpi label="Upcoming sessions" value={String(upcomingAll.length)} change="Upcoming generated sessions" icon="calendar" tone="amber"/>
        <Kpi label="Recorded attendance rate" value={rate} change="Present + late ÷ recorded entries" icon="chart" tone="green"/>
      </div>
      <AnnouncementDashboardPreview navigate={navigate}/>
      <div className="analytics-grid">
        <div className="card instructor-upcoming-card"><SectionTitle title="Upcoming teaching sessions" subtitle="Your next classes from active assigned Sections" action={<Action compact variant="ghost" onClick={()=>navigate("Class Sessions")}>View all <Icon name="arrow" size={15}/></Action>}/>
          <div className="instructor-upcoming-list">
            {upcoming.map(session => { const batch=batches.find(item=>item.sessions.some(candidate=>candidate.id===session.id)); const start=new Date(session.starts_at); return <button type="button" className="instructor-session-card" key={session.id} onClick={()=>navigate("Class Sessions")}>
              <div className="instructor-session-date"><strong>{start.toLocaleDateString("en-NG",{day:"2-digit"})}</strong><span>{start.toLocaleDateString("en-NG",{month:"short"})}</span></div>
              <div className="instructor-session-main"><strong>{batch?.course?.title ?? "Class session"}</strong><span className="instructor-session-code">{batch?.course?.code ?? "Course"} · {batch?.display_name ?? "Assigned Section"}</span><span className="instructor-session-time"><Icon name="clock" size={13}/>{start.toLocaleString("en-NG",{weekday:"short",hour:"2-digit",minute:"2-digit"})}</span></div>
              <span className="instructor-session-open">Open <Icon name="arrow" size={13}/></span>
            </button>; })}
            {!instructorWorkspaceLoading && upcoming.length===0 && <div className="data-note">No upcoming generated sessions are available for your active assignments.</div>}
          </div>
        </div>
        <div className="card instructor-overview-card">
          <SectionTitle title="Teaching overview" subtitle="Your recorded attendance at a glance"/>
          <div className="instructor-overview-rate">
            <div><span>Attendance rate</span><strong>{rate}</strong></div>
            <span className="instructor-overview-rate-note">{recorded ? "Based on saved attendance records" : "No attendance records yet"}</span>
            <div className="instructor-overview-progress" role="presentation"><span style={{width: recorded ? rate : "0%"}}/></div>
          </div>
          <div className="instructor-overview-stats">
            <div><span>Present</span><strong>{present}</strong></div>
            <div><span>Late</span><strong>{late}</strong></div>
            <div><span>Total records</span><strong>{recorded}</strong></div>
          </div>
          <div className="instructor-overview-links">
            <Quick icon="users" title="My students" detail={students+" students across your Sections"} action="View" onClick={()=>navigate("My Students")}/>
            <Quick icon="chart" title="Attendance reports" detail="Review your assigned Section records" action="Open" onClick={()=>navigate("Reports")}/>
          </div>
        </div>
      </div>
    </>;
  }
  if (isLiveAccount) return <div className="card directory-card"><SectionTitle title="Live workspace setup" subtitle="This role's live dashboard is not yet connected."/><div className="data-note">Your live workspace data is not available for this role yet.</div></div>;

  const action = role === "Student" ? ["Check in now","Check In","scan"] : role === "Instructor" ? ["Open scanner","QR Attendance Scanner","scan"] : ["Open attendance", role === "Admin" ? "Attendance Management" : "Attendance","plus"];
  if (role === "Super Admin") return <>
    <div className="hero-row"><div><span className="page-title">Institutional oversight</span><span className="page-subtitle">A high-level view of institutional performance, governance and matters requiring executive attention.</span></div><div className="hero-actions"><Action variant="secondary" icon="download" onClick={() => downloadFile("ntrack-institution-summary.csv","Metric,Value\\nStudents,1248\\nAdministrators,6\\nInstructors,48\\nAttendance,92.4%")}>Export overview</Action><Action icon="shield" onClick={() => navigate("Admin Management")}>Manage admins</Action></div></div>
    <div className="kpi-grid">{roleMetrics[role].map((item) => <Kpi key={item[0]} label={item[0]} value={item[1]} change={item[2]} icon={item[3]} tone={item[4]}/>)}</div>
    <div className="analytics-grid">
      <div className="card chart-card"><SectionTitle title="Institution-wide attendance" subtitle="Confirmed attendance trend · last 8 weeks" action={<Badge tone="success">+3.6%</Badge>}/><div className="bar-chart">{[72,78,74,86,81,89,87,94].map((v,i) => <div key={i}><i className={`bar-height-${Math.round(v/5)*5}`}/><span>W{i+1}</span></div>)}</div></div>
      <div className="card quick-card"><SectionTitle title="Governance priorities" subtitle="Institutional matters requiring oversight"/>
        <Quick icon="shield" title="Administrator accounts" detail="Review access, invitations and account status" action="Manage" onClick={() => navigate("Admin Management")}/>
        <Quick icon="users" title="Student and instructor records" detail="Review identity, approvals and institutional records" action="Review" onClick={() => navigate("Students")}/>
        <Quick icon="alert" title="Attendance exceptions" detail="Inspect sessions and exceptional corrections" action="Inspect" onClick={() => navigate("Attendance Management")}/>
        <Quick icon="file" title="Institution audit trail" detail="Review sensitive changes and administrator actions" action="Open" onClick={() => navigate("Audit Logs")}/>
      </div>
    </div>
    <div className="card activity-card"><SectionTitle title="Institutional operations" subtitle="Shortcuts to executive oversight areas"/>
      <div className="quick-grid">
        <Quick icon="calendar" title="Academic structure" detail="Periods, programmes, courses and sections" action="Review" onClick={() => navigate("Academic Periods")}/>
        <Quick icon="calendar" title="Timetable oversight" detail="Review institutional schedules and sessions" action="Open" onClick={() => navigate("Timetable")}/>
        <Quick icon="chart" title="Reports & analytics" detail="Institution-wide attendance and performance" action="View" onClick={() => navigate("Reports & Analytics")}/>
        <Quick icon="settings" title="Institution settings" detail="High-level institutional configuration" action="Configure" onClick={() => navigate("Institution Settings")}/>
      </div>
    </div>
  </>;
  return <>
    <div className="hero-row"><div><span className="page-title">Good morning, {firstName}</span><span className="page-subtitle">{role === "Student" ? "Your courses, attendance and achievements at a glance." : `Here’s what’s happening across ${role === "Instructor" ? "your assigned courses" : "Northbridge Academy"} today.`}</span></div><div className="hero-actions"><Action variant="secondary" icon="download" onClick={() => downloadFile(role==="Student"?"my-ntrack-summary.csv":"ntrack-summary.csv",role==="Student"?"Metric,Value\nStudent ID,ONT-26-001\nAttendance,94.8%\nEnrolled courses,4\nAwards earned,2":"Metric,Value\nAttendance,92.4%\nStudents,1248")}>{role==="Student"?"Download my summary":"Export summary"}</Action><Action icon={action[2] as IconName} onClick={() => navigate(action[1])}>{action[0]}</Action></div></div>
    <div className="kpi-grid">{roleMetrics[role].map((item) => <Kpi key={item[0]} label={item[0]} value={item[1]} change={item[2]} icon={item[3]} tone={item[4]}/>)}</div>
    <div className="analytics-grid">
      <div className="card chart-card"><SectionTitle title={role === "Student" ? "My attendance trend" : role === "Instructor" ? "Assigned course attendance" : "Institution attendance overview"} subtitle="Session attendance · last 8 weeks" action={<Badge tone="success">+3.6%</Badge>}/><div className="bar-chart">{[72,78,74,86,81,89,87,94].map((v,i) => <div key={i}><i className={`bar-height-${Math.round(v/5)*5}`}/><span>W{i+1}</span></div>)}</div></div>
      <div className="card quick-card"><SectionTitle title="Priority actions" subtitle="Items that need attention"/>{role === "Student" ? <><Quick icon="calendar" title="Computer Studies" detail="Today at 09:00 · Lab 04" action="View" onClick={() => navigate("My Courses")}/><Quick icon="bell" title="Attendance confirmed" detail="CSC-201 · Present at 09:04" action="Open" onClick={() => navigate("Notifications")}/><Quick icon="award" title="Certificate ready" detail="Outstanding Attendance" action="View" onClick={() => navigate("Awards & Certificates")}/></> : <><Quick icon="alert" title="3 sessions need review" detail="Finalise records to confirm absences" action="Review" onClick={() => navigate(role === "Admin" ? "Attendance Management" : "Class Sessions")}/><Quick icon="person" title="12 pending approvals" detail="4 applicants are email verified" action="Review" onClick={() => navigate(role === "Admin" ? "Student Approvals" : "My Students")}/><Quick icon="wifi" title="14 offline records" detail="Ready for server validation" action="Inspect" onClick={() => openModal("sync")}/></>}</div>
    </div>
    <div className="card activity-card"><SectionTitle title={role === "Student" ? "Recent attendance" : "Today's sessions"} subtitle="Monday, 30 September" action={<Action variant="ghost" compact onClick={() => navigate(role === "Student" ? "Session History" : "Class Sessions")}>View all <Icon name="arrow" size={15}/></Action>}/><DataTable headers={["Course","Session","Attendance","Status"]} rows={sessionRows.slice(0,3).map((r,i) => [r[0],r[1],r[2],i === 0 ? (role === "Student" ? "Present · 09:04" : r[3]) : r[4]])} onRow={() => navigate(role === "Student" ? "Session History" : "Class Sessions")}/></div>
    {role === "Instructor" && <div className="card activity-card"><SectionTitle title="Recent updates" subtitle="Important notices related to your teaching activities." action={<Action variant="ghost" compact onClick={() => navigate("Notifications")}>View all <Icon name="arrow" size={15}/></Action>}/>
      <Quick icon="calendar" title="Upcoming class session" detail="Your next assigned session is approaching. Review your timetable for its scheduled time." action="Timetable" onClick={() => navigate("My Timetable")}/>
      <Quick icon="check" title="Attendance session finalised" detail="A recent class attendance record has been finalised. Review the session history." action="History" onClick={() => navigate("Attendance History")}/>
      <Quick icon="alert" title="Student attendance correction" detail="A student attendance record requires review." action="Review" onClick={() => navigate("Class Sessions")}/>
    </div>}
  </>;
}
