import { useState } from "react";
import type { Role, IconName } from "../types";
import { Action, Badge, DataTable, Icon, Kpi, Quick, SectionTitle } from "../components/ui";
import { users } from "../data/demoData";
import type { InstitutionOverview } from "../src/services/institutionWorkspaceService";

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


export default function Dashboard({ role, navigate, openModal, liveOverview, displayName }: { role: Role; navigate: (page: string) => void; openModal: (type: string) => void; liveOverview?: InstitutionOverview | null; displayName?: string }) {
  const firstName = (displayName || users[role].name).split(" ")[0].replace("Dr.", "").trim();
  if (liveOverview && role === "Super Admin") return <>
    <div className="hero-row"><div><span className="page-title">Institutional oversight</span><span className="page-subtitle">Live executive overview for {liveOverview.organisation.name}.</span></div><div className="hero-actions"><Action variant="secondary" icon="download" onClick={() => downloadFile("ontells-institution-summary.csv", "Metric,Value\\nActive students," + liveOverview.active_students + "\\nActive instructors," + liveOverview.active_instructors + "\\nActive classes," + liveOverview.active_classes + "\\nSessions today," + liveOverview.sessions_today)}>Export overview</Action><Action icon="shield" onClick={() => navigate("Admin Management")}>Manage admins</Action></div></div>
    <div className="kpi-grid">
      <Kpi label="Active students" value={String(liveOverview.active_students)} change="Current institutional records" icon="users" tone="coral"/>
      <Kpi label="Administrators" value="—" change="Open administrator management for live records" icon="shield" tone="blue"/>
      <Kpi label="Active instructors" value={String(liveOverview.active_instructors)} change="Current staff records" icon="person" tone="amber"/>
      <Kpi label="Sessions today" value={String(liveOverview.sessions_today)} change="Scheduled in institution time" icon="calendar" tone="green"/>
    </div>
    <div className="analytics-grid">
      <div className="card quick-card"><SectionTitle title="Governance priorities" subtitle="Executive oversight and institutional control"/>
        <Quick icon="shield" title="Administrator accounts" detail="Create, invite and review administrator access" action="Manage" onClick={() => navigate("Admin Management")}/>
        <Quick icon="users" title="Student approvals" detail="Review student registration and approval activity" action="Review" onClick={() => navigate("Student Approvals")}/>
        <Quick icon="users" title="Instructor records" detail={liveOverview.active_instructors + " active instructor records"} action="Open" onClick={() => navigate("Instructors")}/>
        <Quick icon="file" title="Audit logs" detail="Review sensitive changes and administrator actions" action="Open" onClick={() => navigate("Audit Logs")}/>
      </div>
      <div className="card quick-card"><SectionTitle title="Institution records" subtitle="Live information retrieved from OnTells Academy"/>
        <Quick icon="users" title="Student directory" detail={liveOverview.active_students + " active student records"} action="Open" onClick={() => navigate("Students")}/>
        <Quick icon="person" title="Instructor directory" detail={liveOverview.active_instructors + " active instructor records"} action="Open" onClick={() => navigate("Instructors")}/>
        <Quick icon="book" title="Academic structure" detail="Academic periods, programmes, courses and sections" action="Review" onClick={() => navigate("Academic Periods")}/>
        <Quick icon="calendar" title="Training batches" detail="Manage training groups and delivery schedules" action="Open" onClick={() => navigate("Training Batches")}/>
      </div>
    </div>
    <div className="card activity-card"><SectionTitle title="Executive operations" subtitle="Shortcuts to the wider institutional management areas"/>
      <div className="quick-grid">
        <Quick icon="calendar" title="Timetable and sessions" detail="Review schedules and class sessions" action="Open" onClick={() => navigate("Timetable")}/>
        <Quick icon="scan" title="Attendance management" detail="Institution-wide attendance oversight" action="Open" onClick={() => navigate("Attendance Management")}/>
        <Quick icon="chart" title="Reports & analytics" detail="Institution-wide reporting and performance" action="View" onClick={() => navigate("Reports & Analytics")}/>
        <Quick icon="award" title="Awards & certificates" detail="Review certificate and award administration" action="Manage" onClick={() => navigate("Awards & Certificates")}/>
        <Quick icon="scan" title="Institution QR poster" detail="Open the institution attendance QR poster" action="Open" onClick={() => navigate("Institution QR Poster")}/>
        <Quick icon="settings" title="Institution settings" detail="Configure high-level institutional settings" action="Configure" onClick={() => navigate("Institution Settings")}/>
      </div>
    </div>
    <div className="data-note">Live counts are retrieved through the authenticated OnTells workspace service. Detailed management actions remain subject to their own implementation and permissions.</div>
  </>;
  if (liveOverview && role === "Admin") return <>
    <div className="hero-row"><div><span className="page-title">Good day, {firstName}</span><span className="page-subtitle">Live operational overview for {liveOverview.organisation.name}.</span></div><div className="hero-actions"><Action variant="secondary" icon="users" onClick={() => navigate("Students")}>View students</Action><Action icon="scan" onClick={() => navigate("Attendance Management")}>Attendance</Action></div></div>
    <div className="kpi-grid">
      <Kpi label="Active students" value={String(liveOverview.active_students)} change="Current institutional records" icon="users" tone="coral"/>
      <Kpi label="Pending approvals" value="—" change="Open Student Approvals to review" icon="person" tone="blue"/>
      <Kpi label="Active instructors" value={String(liveOverview.active_instructors)} change="Current staff records" icon="users" tone="amber"/>
      <Kpi label="Sessions today" value={String(liveOverview.sessions_today)} change="Scheduled in institution time" icon="calendar" tone="green"/>
    </div>
    <div className="analytics-grid">
      <div className="card quick-card"><SectionTitle title="Daily administration" subtitle="Tasks within your assigned institutional responsibilities"/>
        <Quick icon="users" title="Student approvals" detail="Review applications for your assigned students" action="Review" onClick={() => navigate("Student Approvals")}/>
        <Quick icon="users" title="Student directory" detail={liveOverview.active_students + " active student records"} action="Open" onClick={() => navigate("Students")}/>
        <Quick icon="person" title="Instructor directory" detail={liveOverview.active_instructors + " active instructor records"} action="Open" onClick={() => navigate("Instructors")}/>
      </div>
      <div className="card quick-card"><SectionTitle title="Academic operations" subtitle="Manage daily teaching and attendance activity"/>
        <Quick icon="calendar" title="Timetable" detail="Review class schedules and sessions" action="Open" onClick={() => navigate("Timetable")}/>
        <Quick icon="scan" title="Attendance management" detail="Monitor and finalise attendance records" action="Open" onClick={() => navigate("Attendance Management")}/>
        <Quick icon="chart" title="Reports" detail="Review institutional operational reports" action="View" onClick={() => navigate("Reports")}/>
      </div>
    </div>
    <div className="data-note">Live counts are retrieved through the authenticated OnTells workspace service. Super Admin-only governance controls are not shown in the Admin workspace.</div>
  </>;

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
