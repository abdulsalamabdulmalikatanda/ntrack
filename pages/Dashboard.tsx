import { useEffect, useRef, useState } from "react";
import type { Role, IconName } from "../types";
import { Action, Badge, DataTable, Icon, Kpi, Quick, SectionTitle } from "../components/ui";
import { users } from "../data/demoData";
import { listInstitutionActivity, type InstitutionActivity, type InstitutionOverview } from "../src/services/institutionWorkspaceService";
import { getSupabaseClient } from "../src/lib/supabase";
import { getInstructorWorkspace, type InstructorWorkspaceData } from "../src/services/instructorWorkspaceService";
import AnnouncementDashboardPreview from "../components/AnnouncementDashboardPreview";
import { listMyAnnouncementInbox, markAnnouncementRead, type AnnouncementInboxItem } from "../src/services/announcementService";
import { listMyInstitutionNotifications, dismissInstitutionNotificationPopup, type InstitutionNotification } from "../src/services/notificationService";

function getInstitutionDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function getInstitutionDayNumber(date: Date) {
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Lagos", weekday: "short" }).format(date);
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(weekday) + 1;
}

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


type StudentDashboardProfile = {
  full_name: string; email: string; phone: string | null; is_active: boolean;
  approval_status: string; organisation_id: string | null;
};
type StudentDashboardIdentity = { student_number: string; admission_date: string | null; status: string };
type StudentShift = { id: string; name: string; sort_order: number; suggested_start_time: string | null; suggested_end_time: string | null; operating_days: number[] | null };
type StudentShiftAttendance = {
  id: string; attendance_date: string; attendance_status: "present" | "late" | "absent" | "excused";
  check_in_at: string | null; check_in_method: string | null; training_shifts: { name: string } | null;
};

export default function Dashboard({ role, navigate, openModal, liveOverview, displayName, isLiveAccount = false, isSignedIn = false }: { role: Role; navigate: (page: string) => void; openModal: (type: string) => void; liveOverview?: InstitutionOverview | null; displayName?: string; isLiveAccount?: boolean; isSignedIn?: boolean }) {
  const [studentProfile, setStudentProfile] = useState<StudentDashboardProfile | null>(null);
  const [studentIdentity, setStudentIdentity] = useState<StudentDashboardIdentity | null>(null);
  const [studentAttendance, setStudentAttendance] = useState<StudentShiftAttendance[]>([]);
  const [studentShifts, setStudentShifts] = useState<StudentShift[]>([]);
  const [studentWorkspaceLoading, setStudentWorkspaceLoading] = useState(false);
  const [studentWorkspaceError, setStudentWorkspaceError] = useState("");
  const [instructorWorkspace, setInstructorWorkspace] = useState<InstructorWorkspaceData | null>(null);
  const [instructorWorkspaceLoading, setInstructorWorkspaceLoading] = useState(false);
  const [instructorWorkspaceError, setInstructorWorkspaceError] = useState("");
  const [institutionActivity, setInstitutionActivity] = useState<InstitutionActivity[]>([]);
  const [institutionActivityLoading, setInstitutionActivityLoading] = useState(false);
  const [institutionActivityError, setInstitutionActivityError] = useState("");
  const [activityRefresh, setActivityRefresh] = useState(0);
  const [studentPopup, setStudentPopup] = useState<{ kind: "announcement"; item: AnnouncementInboxItem } | { kind: "institution"; item: InstitutionNotification } | null>(null);
  const studentPopupOpenRef = useRef(false);
  const [studentPopupRefresh, setStudentPopupRefresh] = useState(0);
  const [dashboardNow, setDashboardNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setDashboardNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isLiveAccount || !isSignedIn || role !== "Student") return;
    let active = true;
    const loadPopup = async () => {
      try {
        const [announcements, notifications] = await Promise.all([listMyAnnouncementInbox(), listMyInstitutionNotifications()]);
        if (!active || studentPopupOpenRef.current) return;
        const nextAnnouncement = announcements.find(item => !item.read_at);
        const nextNotification = notifications.find(item => !item.read_at && !item.popup_dismissed_at);
        if (nextAnnouncement) { studentPopupOpenRef.current = true; setStudentPopup({ kind: "announcement", item: nextAnnouncement }); }
        else if (nextNotification) { studentPopupOpenRef.current = true; setStudentPopup({ kind: "institution", item: nextNotification }); }
        else setStudentPopup(null);
      } catch { /* Keep the dashboard usable if the inbox is temporarily unavailable. */ }
    };
    void loadPopup();
    const interval = window.setInterval(() => { if (!studentPopupOpenRef.current) void loadPopup(); }, 60000);
    return () => { active = false; window.clearInterval(interval); };
  }, [isLiveAccount, isSignedIn, role, studentPopupRefresh]);

  useEffect(() => {
    if (!isLiveAccount || !isSignedIn || role !== "Student") return;
    let active = true;
    setStudentWorkspaceLoading(true);
    setStudentWorkspaceError("");
    void (async () => {
      const supabase = getSupabaseClient();
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) throw new Error("Your session has expired. Sign in again.");

      const [{ data: profile, error: profileError }, { data: identity, error: identityError }, { data: assignments, error: assignmentError }] = await Promise.all([
        supabase.from("profiles")
          .select("full_name,email,phone,is_active,approval_status,organisation_id")
          .eq("id", auth.user.id).single(),
        supabase.from("student_profiles")
          .select("student_number,admission_date,status")
          .eq("profile_id", auth.user.id).maybeSingle(),
        supabase.from("student_shift_assignments")
          .select("shift_id,training_shifts!inner(id,name,sort_order,suggested_start_time,suggested_end_time,operating_days)")
          .eq("student_profile_id", auth.user.id)
          .is("ended_at", null),
      ]);
      if (profileError) throw profileError;
      if (identityError) throw identityError;
      if (assignmentError) throw assignmentError;

      const shiftRows = (assignments ?? [])
        .map((row: any) => row.training_shifts)
        .filter((shift: any) => shift && shift.id && shift.name) as StudentShift[];
      const uniqueShifts = [...new Map(shiftRows.map(shift => [shift.id, shift])).values()]
        .sort((a, b) => a.sort_order - b.sort_order);

      // Attendance dates are stored in the institution's Africa/Lagos timezone.
      const todayDate = getInstitutionDate(new Date());
      const since = new Date(`${todayDate}T00:00:00.000Z`);
      since.setUTCDate(since.getUTCDate() - 29);
      const sinceDate = since.toISOString().slice(0, 10);
      const { data: attendance, error: attendanceError } = await supabase
        .from("shift_attendance_records")
        .select("id,attendance_date,attendance_status,check_in_at,check_in_method,training_shifts!inner(name)")
        .eq("student_profile_id", auth.user.id)
        .gte("attendance_date", sinceDate)
        .lte("attendance_date", todayDate)
        .order("attendance_date", { ascending: false })
        .order("check_in_at", { ascending: false });
      if (attendanceError) throw attendanceError;

      if (active) {
        setStudentProfile(profile as StudentDashboardProfile);
        setStudentIdentity(identity as StudentDashboardIdentity | null);
        setStudentShifts(uniqueShifts);
        setStudentAttendance((attendance ?? []) as unknown as StudentShiftAttendance[]);
      }
    })().catch(error => {
      if (active) setStudentWorkspaceError(error instanceof Error ? error.message : "Unable to load your student dashboard.");
    }).finally(() => {
      if (active) setStudentWorkspaceLoading(false);
    });
    return () => { active = false; };
  }, [isLiveAccount, isSignedIn, role, displayName]);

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
    const eligibleAttendance = studentAttendance.filter(row => row.attendance_status !== "excused");
    const presentCount = eligibleAttendance.filter(row => row.attendance_status === "present" || row.attendance_status === "late").length;
    const attendanceRate = eligibleAttendance.length
      ? (presentCount / eligibleAttendance.length * 100).toFixed(1) + "%"
      : "—";
    const accountStatus = !studentProfile ? (studentWorkspaceLoading ? "Checking…" : "Unavailable")
      : !studentProfile.is_active ? "Inactive"
      : studentProfile.approval_status === "approved" ? "Active"
      : studentProfile.approval_status.replaceAll("_", " ");
    const today = getInstitutionDayNumber(dashboardNow);
    const todayShifts = studentShifts.filter(shift => shift.operating_days?.includes(today));
    const dayLabels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const formatShiftTime = (value: string | null) => {
      if (!value) return "Time not set";
      const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
      const date = new Date(Date.UTC(2000, 0, 1, hours, minutes));
      return new Intl.DateTimeFormat("en-NG", { timeZone: "UTC", hour: "numeric", minute: "2-digit" }).format(date);
    };
    const formatOperatingDays = (days: number[] | null) => days?.length
      ? dayLabels.filter((_, index) => days.includes(index + 1)).join(" · ")
      : "Operating days not set";
    return <>
      <div className="hero-row student-dashboard-hero">
        <div>
          <span className="page-title">{Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(dashboardNow)) < 12 ? "Good morning" : Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(dashboardNow)) < 17 ? "Good afternoon" : "Good evening"}, {firstName}</span>
          <span className="page-subtitle">Here’s your training overview for {dashboardNow.toLocaleDateString("en-NG", { timeZone: "Africa/Lagos", weekday: "long", day: "numeric", month: "long" })}.</span>
        </div>
        <div className="hero-actions">
          <Badge tone={studentProfile?.is_active && studentProfile.approval_status === "approved" ? "success" : studentProfile ? "warning" : "neutral"}>{accountStatus}</Badge>
          {studentIdentity?.student_number && <span className="student-dashboard-id">{studentIdentity.student_number}</span>}
        </div>
      </div>
      {studentWorkspaceError && <div className="data-note" role="alert">{studentWorkspaceError}</div>}

      <section id="student-my-shifts" className="student-training-overview card">
        <div className="student-training-heading">
          <div><span className="student-section-eyebrow">YOUR TRAINING</span><h2>Training overview</h2><p>Your active shift assignments and schedule.</p></div>
          <span className="student-training-mark"><Icon name="calendar" size={21}/></span>
        </div>
        {studentWorkspaceLoading ? <div className="data-note">Loading your assigned shifts…</div> :
          studentShifts.length ? <div className="student-shift-grid">{studentShifts.map(shift => <article className="student-shift-card" key={shift.id}>
            <div className="student-shift-card-top"><strong>{shift.name}</strong><Badge tone="success">Assigned</Badge></div>
            <div className="student-shift-time"><Icon name="clock" size={16}/><strong>{formatShiftTime(shift.suggested_start_time)} – {formatShiftTime(shift.suggested_end_time)}</strong></div>
            <div className="student-shift-days"><Icon name="calendar" size={15}/><span>{formatOperatingDays(shift.operating_days)}</span></div>
            {shift.operating_days?.includes(today) && <div className="student-shift-today"><span className="live-dot"/> Scheduled for today</div>}
          </article>)}</div> :
          <div className="student-empty-shifts"><Icon name="calendar" size={22}/><div><strong>No active shifts assigned</strong><span>Your institution administrator will assign your training shift.</span></div></div>}
        {todayShifts.length > 0 && <div className="student-today-note">{todayShifts.length} assigned shift{todayShifts.length === 1 ? "" : "s"} scheduled for today.</div>}
      </section>

      <section className="student-actions-section">
        <div className="student-section-heading"><div><h2>Quick actions</h2><p>Go straight to what you need.</p></div></div>
        <div className="student-quick-actions">
          <button type="button" className="student-action-tile student-action-primary" onClick={() => navigate("Check In")}><span className="student-action-icon"><Icon name="scan" size={20}/></span><span><strong>Check In</strong><small>Record attendance</small></span><Icon name="arrow" size={16}/></button>
          <button type="button" className="student-action-tile" onClick={() => navigate("Session History")}><span className="student-action-icon"><Icon name="clock" size={20}/></span><span><strong>Session History</strong><small>Review past records</small></span><Icon name="arrow" size={16}/></button>
          <button type="button" className="student-action-tile" onClick={() => navigate("Notifications")}><span className="student-action-icon"><Icon name="bell" size={20}/></span><span><strong>Notifications</strong><small>Messages and updates</small></span><Icon name="arrow" size={16}/></button>
          <button type="button" className="student-action-tile" onClick={() => document.getElementById("student-my-shifts")?.scrollIntoView({ behavior: "smooth", block: "start" })}><span className="student-action-icon"><Icon name="calendar" size={20}/></span><span><strong>My Shifts</strong><small>View your schedule</small></span><Icon name="arrow" size={16}/></button>
        </div>
      </section>

      <section className="student-metrics-section">
        <div className="student-section-heading"><div><h2>Attendance at a glance</h2><p>Your recorded attendance over the last 30 days.</p></div><Action variant="ghost" compact onClick={() => navigate("Session History")}>Full history <Icon name="arrow" size={14}/></Action></div>
        <div className="student-metric-grid">
          <div className="student-metric-card"><span className="student-metric-icon metric-blue"><Icon name="chart" size={18}/></span><div><small>Attendance rate</small><strong>{attendanceRate}</strong><span>Present and late records</span></div></div>
          <div className="student-metric-card"><span className="student-metric-icon metric-green"><Icon name="calendar" size={18}/></span><div><small>Attendance records</small><strong>{studentAttendance.length}</strong><span>Saved in the last 30 days</span></div></div>
          <div className="student-metric-card"><span className="student-metric-icon metric-coral"><Icon name="clock" size={18}/></span><div><small>Assigned shifts</small><strong>{studentShifts.length}</strong><span>Currently active assignments</span></div></div>
        </div>
      </section>

      <div className="student-dashboard-columns">
        <section className="card quick-card">
          <SectionTitle title="Attendance breakdown" subtitle="Your records by attendance status."/>
          {(["present", "late", "absent", "excused"] as const).map(status =>
            <div className="student-attendance-row" key={status}><span><i className={"attendance-dot attendance-dot-" + status}/>{status.charAt(0).toUpperCase() + status.slice(1)}</span><strong>{studentAttendance.filter(row => row.attendance_status === status).length}</strong></div>)}
        </section>
        <section className="card quick-card">
          <SectionTitle title="Need assistance?" subtitle="Get help with your account or training."/>
          <Quick icon="mail" title="Help & Support" detail="Send a message to your institution's support team." action="Get help" onClick={() => navigate("My Support Requests")}/>
        </section>
      </div>

      <section className="card quick-card student-activity-card">
        <SectionTitle title="Recent attendance activity" subtitle="Your latest saved attendance records." action={<Action variant="ghost" compact onClick={() => navigate("Session History")}>View history <Icon name="arrow" size={14}/></Action>}/>
        {studentWorkspaceLoading ? <div className="data-note">Loading recent attendance…</div> :
          studentAttendance.length === 0 ? <div className="data-note">No attendance records have been saved yet. Your check-ins will appear here.</div> :
          <div className="super-admin-activity-list">{studentAttendance.slice(0, 5).map(record => <div className="super-admin-activity-item" key={record.id}>
            <span className={record.attendance_status === "present" || record.attendance_status === "late" ? "super-admin-activity-icon is-success" : "super-admin-activity-icon is-alert"}><Icon name={record.attendance_status === "present" || record.attendance_status === "late" ? "check" : "clock"} size={15}/></span>
            <div className="super-admin-activity-copy"><strong>{record.training_shifts?.name || "Assigned shift"} · {record.attendance_status.charAt(0).toUpperCase() + record.attendance_status.slice(1)}</strong><span>{new Date(record.attendance_date + "T00:00:00.000Z").toLocaleDateString("en-NG", { timeZone: "UTC", dateStyle: "medium" })}{record.check_in_at ? " · " + new Date(record.check_in_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" }) : ""}</span></div>
            <Badge tone={record.attendance_status === "present" ? "success" : record.attendance_status === "late" ? "warning" : "neutral"}>{record.check_in_method?.replaceAll("_", " ") || "Recorded"}</Badge>
          </div>)}</div>}
      </section>

      <AnnouncementDashboardPreview navigate={navigate}/>
      {studentPopup && <div className="modal-backdrop" role="presentation"><div className="modal compact-modal announcement-detail-modal" role="dialog" aria-modal="true" aria-labelledby="student-dashboard-popup-title">
        <div className="modal__head"><div><span className="section-title__main" id="student-dashboard-popup-title">{studentPopup.kind === "announcement" ? studentPopup.item.subject : studentPopup.item.title}</span><span>{studentPopup.kind === "announcement" ? "From " + studentPopup.item.sender_name : studentPopup.item.category} · {new Date(studentPopup.item.created_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}</span></div><span className="announcement-preview-icon"><Icon name="bell" size={17}/></span></div>
        <div className="announcement-detail-body">{studentPopup.kind === "announcement" ? studentPopup.item.body : studentPopup.item.message}</div>
        <div className="modal__actions">
          <Action variant="secondary" onClick={async () => { const popup = studentPopup; studentPopupOpenRef.current = false; setStudentPopup(null); try { if (popup.kind === "announcement") await markAnnouncementRead(popup.item.recipient_id); else await dismissInstitutionNotificationPopup(popup.item.id); } finally { setStudentPopupRefresh(value => value + 1); } }}>Dismiss</Action>
          <Action onClick={async () => { const popup = studentPopup; setStudentPopup(null); try { if (popup.kind === "announcement") await markAnnouncementRead(popup.item.recipient_id); else await dismissInstitutionNotificationPopup(popup.item.id); } finally { setStudentPopupRefresh(value => value + 1); navigate("Notifications"); } }}>View notifications</Action>
        </div>
      </div></div>}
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
