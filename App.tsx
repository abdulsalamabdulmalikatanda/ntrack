import { useEffect, useMemo, useState, useRef, type ChangeEvent, type KeyboardEvent, type Dispatch, type SetStateAction } from "react";
import type { Role, IconName } from "./types";
import type { Session } from "@supabase/supabase-js";
import { Action, Badge, DataTable, Icon, Kpi, Quick, SectionTitle, SelectControl, StateBlock, Field, toneFor } from "./components/ui";
import AuthScreen from "./pages/AuthScreen";
import Dashboard from "./pages/Dashboard";
import { users } from "./data/demoData";
import { getSupabaseClient } from "./src/lib/supabase";
import { registerCurrentDevice } from "./src/services/deviceManagementService";
import { initialTrainingShifts, initialTrainingBatches, initialBatchInstructorAssignments, type TrainingShift, type TrainingBatch, type TrainingBatchInstructorAssignment } from "./data/trainingBatches";
import TrainingBatchesPage from "./pages/TrainingBatchesPage";
import LiveTrainingBatchesPage from "./pages/LiveTrainingBatchesPage";
import LiveEnrolmentsPage from "./pages/LiveEnrolmentsPage";
import InstructorAssignmentsPage from "./pages/InstructorAssignmentsPage";
import LiveInstructorAssignmentsPage from "./pages/LiveInstructorAssignmentsPage";
import { initialAcademicCourses, initialAcademicStudents, initialAcademicInstructors, type AcademicInstructor } from "./data/academicData";
import { getInstitutionOverview, listInstitutionStudents, listInstitutionInstructors, type InstitutionOverview, type InstitutionStudent, type InstitutionInstructor } from "./src/services/institutionWorkspaceService";
import { updateStudentDetails, setStudentAccountStatus, deleteStudentAccount } from "./src/services/studentManagementService";
import { listStudentRegistrations, reviewStudentRegistration, type StudentRegistration } from "./src/services/studentRegistrationService";
import { listStaffAccounts, createStaffInvitation, updateAdminAccount, setAdminAccountStatus, updateInstructorAccount, setInstructorAccountStatus, resendStaffInvitation, cancelStaffInvitation, type StaffAccount } from "./src/services/staffManagementService";
import { getInstructorWorkspace, type InstructorWorkspaceData, type InstructorBatch } from "./src/services/instructorWorkspaceService";
import ProfilePage from "./pages/ProfilePage";
import SupportTicketsPage from "./pages/SupportTicketsPage";
import AcademicPeriodsPage from "./pages/AcademicPeriodsPage"; // Live Super Admin academic-period workspace
import AcademicCataloguePage from "./pages/AcademicCataloguePage";
import DigitalIdManagementPage from "./pages/DigitalIdManagementPage";
import LiveTimetablePage from "./pages/LiveTimetablePage";
import LiveClassSessionsPage from "./pages/LiveClassSessionsPage";
import LiveAttendancePage from "./pages/LiveAttendancePage";
import LiveAttendanceAuditPage from "./pages/LiveAttendanceAuditPage";
import LiveAuditLogsPage from "./pages/LiveAuditLogsPage";
import LiveInstitutionSettingsPage from "./pages/LiveInstitutionSettingsPage";
import LiveTrainingShiftsPage from "./pages/LiveTrainingShiftsPage";
import LiveStudentShiftAssignmentsPage from "./pages/LiveStudentShiftAssignmentsPage";
import LiveAdminNotificationsPage from "./pages/LiveAdminNotificationsPage";
import LiveNotificationsPage from "./pages/LiveNotificationsPage";
import LiveDeviceManagementPage from "./pages/LiveDeviceManagementPage";
import LiveMyDevicesPage from "./pages/LiveMyDevicesPage";
import LiveAttendanceReportsPage from "./pages/LiveAttendanceReportsPage";
import LiveAwardsCertificatesPage from "./pages/LiveAwardsCertificatesPage";
import CertificateVerificationPage from "./pages/CertificateVerificationPage";
import LiveMyTimetablePage from "./pages/LiveMyTimetablePage";
import LiveMyAttendanceHistoryPage from "./pages/LiveMyAttendanceHistoryPage";
import StudentShiftAttendanceHistoryPage from "./pages/StudentShiftAttendanceHistoryPage";
import StudentDailyAttendancePage from "./pages/StudentDailyAttendancePage";
import StaffAttendancePage from "./pages/StaffAttendancePage";
import StudentSessionCheckInPage from "./pages/StudentSessionCheckInPage";
import StudentInstitutionCheckInPage from "./pages/StudentInstitutionCheckInPage";
import LiveStudentCoursesPage from "./pages/LiveStudentCoursesPage";
import InstitutionQrPosterLivePage from "./pages/InstitutionQrPosterPage";
import InstitutionNotificationCenter from "./components/InstitutionNotificationCenter";
import AnnouncementNotificationBell from "./components/AnnouncementNotificationBell";

const navByRole: Record<Role, { label: string; icon: IconName }[]> = {
  "Super Admin": [
    { label: "Dashboard", icon: "grid" },

    { label: "Admin Management", icon: "shield" },
    { label: "Students", icon: "person" }, { label: "Shift Assignments", icon: "clock" }, { label: "Student Approvals", icon: "users" },
    { label: "Instructors", icon: "users" },
    { label: "Academic Periods", icon: "calendar" }, { label: "Programmes", icon: "book" }, { label: "Courses", icon: "book" }, { label: "Sections", icon: "book" },
    { label: "Instructor Assignments", icon: "users" }, { label: "Timetable", icon: "calendar" }, { label: "Enrolments", icon: "book" }, { label: "Training Shifts", icon: "clock" },
    { label: "Class Sessions", icon: "calendar" }, { label: "Attendance Management", icon: "scan" }, { label: "Attendance Audit History", icon: "file" }, { label: "Device Management", icon: "id" },
    { label: "Reports & Analytics", icon: "chart" }, { label: "Awards & Certificates", icon: "award" }, { label: "Audit Logs", icon: "file" },
    { label: "Institution QR Poster", icon: "scan" }, { label: "Notifications", icon: "bell" }, { label: "Support Inbox", icon: "mail" }, { label: "Institution Settings", icon: "settings" },
  ],
  Admin: [
    { label: "Dashboard", icon: "grid" }, { label: "Students", icon: "users" }, { label: "Shift Assignments", icon: "clock" }, { label: "Student Approvals", icon: "person" },
    { label: "Instructors", icon: "users" }, { label: "Academic Periods", icon: "calendar" }, { label: "Programmes", icon: "book" }, { label: "Courses", icon: "book" }, { label: "Sections", icon: "book" }, { label: "Instructor Assignments", icon: "users" }, { label: "Timetable", icon: "calendar" }, { label: "Enrolments", icon: "book" }, { label: "Training Shifts", icon: "clock" },
    { label: "Class Sessions", icon: "calendar" }, { label: "Attendance Management", icon: "scan" }, { label: "My Devices", icon: "id" }, { label: "Reports", icon: "chart" },
    { label: "Awards & Certificates", icon: "award" }, { label: "Notifications", icon: "bell" }, { label: "Support Inbox", icon: "mail" }, { label: "Institution QR Poster", icon: "scan" },
  ],
  Instructor: [
    { label: "Dashboard", icon: "grid" }, { label: "My Courses", icon: "book" }, { label: "My Class Sections", icon: "book" }, { label: "My Students", icon: "users" }, { label: "My Timetable", icon: "calendar" },
    { label: "Class Sessions", icon: "calendar" }, { label: "Student Attendance", icon: "scan" },
    { label: "My Attendance", icon: "scan" }, { label: "Attendance History", icon: "clock" }, { label: "Reports", icon: "chart" }, { label: "Notifications", icon: "bell" },
  ],
  Student: [
    { label: "Dashboard", icon: "grid" }, { label: "Check In", icon: "scan" },
    { label: "Session History", icon: "clock" },
    { label: "Notifications", icon: "bell" }, { label: "My Support Requests", icon: "mail" }, { label: "Awards & Certificates", icon: "award" }, { label: "My Devices", icon: "id" }, { label: "My Profile", icon: "person" },
  ],
};

// Legacy table projections preserve existing screen contracts while sharing the underlying records.
const studentRows = initialAcademicStudents.map(s=>[s.studentNumber,s.name,s.programmeCode==="PRG-001"?"Computer Studies":s.programmeCode==="PRG-002"?"Business Studies":"Design Studies",s.status,s.attendanceLabel]);
const courseRows = initialAcademicCourses.map(c=>[c.code,c.name,c.instructorName,c.enrolmentLabel,c.status]);
const instructorRows = initialAcademicInstructors.map(i=>[i.staffId,i.name,i.department,i.staffId==="INS-048"||i.staffId==="INS-061"?"2 courses":i.staffId==="INS-052"?"3 courses":"1 course",i.status]);
const sessionRows = [
  ["CSC-201", "Computer Studies", "Today · 09:00", "34 / 42", "In progress"],
  ["BUS-105", "Business Fundamentals", "Today · 11:00", "0 / 38", "Scheduled"],
  ["DES-110", "Design Principles", "Today · 13:30", "0 / 31", "Scheduled"],
  ["MAT-203", "Applied Mathematics", "Tomorrow · 10:00", "0 / 36", "Scheduled"],
];
type AttendanceRecord = { id:string; name:string; status:string; time:string; method:string; sessionId?:string };
const attendanceStudents:AttendanceRecord[] = [
  { id: "ONT-26-001", name: "Amelia Kim", status: "Present", time: "09:04", method: "Student check-in" },
  { id: "ONT-26-002", name: "Jordan Davis", status: "Late", time: "09:17", method: "Staff scan" },
  { id: "ONT-26-004", name: "Noah Williams", status: "Present", time: "09:02", method: "Staff scan" },
  { id: "ONT-26-006", name: "Ava Thompson", status: "Pending", time: "—", method: "Manual" },
];

type DeviceRecord = { id:string; owner:string; ownerId:string; role:"Student"|"Instructor"|"Admin"|"Super Admin"; device:string; platform:string; lastSeen:string; status:"Active"|"Replacement requested"|"Awaiting registration"|"Revoked"|"Request declined" };
const initialDeviceRecords:DeviceRecord[] = [
  {id:"DEV-001",owner:"Amelia Kim",ownerId:"ONT-26-001",role:"Student",device:"Android phone · Chrome",platform:"Android",lastSeen:"Today · 08:42",status:"Active"},
  {id:"DEV-002",owner:"Jordan Davis",ownerId:"ONT-26-002",role:"Student",device:"Android phone · Chrome",platform:"Android",lastSeen:"Yesterday · 16:18",status:"Replacement requested"},
  {id:"DEV-003",owner:"Dr. Maya Chen",ownerId:"STF-26-001",role:"Instructor",device:"Android phone · Chrome",platform:"Android",lastSeen:"Today · 07:55",status:"Active"},
  {id:"DEV-004",owner:"Olivia West",ownerId:"STF-26-002",role:"Admin",device:"Windows laptop · Chrome",platform:"Windows",lastSeen:"Today · 09:10",status:"Active"},
  {id:"DEV-005",owner:"Executive Office",ownerId:"STF-26-003",role:"Super Admin",device:"iPhone · Safari",platform:"iOS",lastSeen:"Today · 08:05",status:"Active"}
];

function mapSupabaseRole(value: string): Role | null {
  const roles: Record<string, Role> = { super_admin: "Super Admin", admin: "Admin", teacher: "Instructor", instructor: "Instructor", student: "Student" };
  return roles[value] ?? null;
}
async function loadSupabaseAccount(userId: string): Promise<{ role: Role; status: "approved" | "pending"; full_name: string | null; email: string | null; avatar_url: string | null }> {
  const supabase = getSupabaseClient();

  // The clean-project foundation stores approval state directly on the
  // trusted profile row. Do not query the legacy students table here.
  const { data, error } = await supabase
    .from("profiles")
    .select("role,is_active,full_name,email,avatar_url,organisation_id,approval_status")
    .eq("id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Your sign-in succeeded, but your OnTells profile was not found. Please contact the administrator.");
  if (data.is_active === false) throw new Error("This account is inactive. Please contact OnTells Academy.");

  // The database role is the sole source of workspace access.
  const role = mapSupabaseRole(data.role ?? "");
  if (!role) throw new Error("Your account role is not recognised. Please contact the administrator.");
  if (role !== "Student" && !data.organisation_id) {
    throw new Error("Your staff account is not yet linked to the OnTells organisation. Please contact the Super Admin.");
  }

  // Student approval is controlled by the server-maintained profile field.
  // Any non-approved student state stays outside protected workspaces.
  const status: "approved" | "pending" =
    role === "Student" && data.approval_status !== "approved" ? "pending" : "approved";

  return { role, status, full_name: data.full_name, email: data.email, avatar_url: data.avatar_url };
}
function activate(event: KeyboardEvent<HTMLElement>, action?: () => void) {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); action?.(); }
}

function downloadFile(filename: string, content: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

type DirectoryConfig = { title: string; subtitle: string; headers: string[]; rows: string[][]; action: string; filters: string[] };
function configFor(page: string): DirectoryConfig {
  if (page.includes("Admin Management")) return { title: page, subtitle: "Create, invite, suspend and audit institutional administrators.", headers:["ID","Administrator","Email","Activity","Status"], rows:[["ADM-001","Olivia West","olivia@northbridge.edu","Today · 08:42","Active"],["ADM-002","Daniel Price","daniel@northbridge.edu","Yesterday","Active"],["ADM-003","Ruth Mensah","ruth@northbridge.edu","Invitation sent","Invited"]], action:"Invite Admin", filters:["All accounts","Active","Invited","Suspended"] };
  if (page.includes("Instructor")) return { title: page, subtitle:"Staff records, course responsibilities and account status.", headers:["ID","Instructor","Department","Assignment","Status"], rows:instructorRows, action:"Create Instructor", filters:["All instructors","Active","Invited","Suspended"] };
  if (page.includes("Course")) return { title: page, subtitle:"Courses, academic periods, instructors and active enrolments.", headers:["Code","Course","Instructor","Enrolment","Status"], rows:courseRows, action:"Create Course", filters:["All courses","Active","Draft","Completed"] };
  if (page.includes("Enrolment")) return { title:page, subtitle:"Manage course eligibility and preserve enrolment history.", headers:["Student ID","Student","Course","Period","Status"], rows:studentRows.map((r,i)=>[r[0],r[1],courseRows[i%4][0],"2026/2027",i===4?"Removed":"Active"]), action:"Add Enrolment", filters:["All enrolments","Active","Completed","Removed"] };
  if (page.includes("Session")) return { title:page, subtitle:"Schedule, open, close and finalise class attendance sessions.", headers:["Code","Course","Schedule","Check-in","Status"], rows:sessionRows, action:"Schedule Session", filters:["All sessions","Scheduled","In progress","Finalised"] };
  return { title:page, subtitle:"Institutional student identities, approval states and academic records.", headers:["Student ID","Student","Programme","Status","Attendance"], rows:studentRows, action:page.includes("Approval")?"Review Next":"Add Student", filters:["All students","Active","Pending","Suspended"] };
}
function DirectoryPage({ page, notify, role, idApprovals, setIdApprovals, profilePhotos }: { page: string; notify: (text: string) => void; role:Role; idApprovals:IdApprovalRecord[]; setIdApprovals:Dispatch<SetStateAction<IdApprovalRecord[]>>; profilePhotos:Partial<Record<Role,string>> }) {
  const config = configFor(page);
  const [filter, setFilter] = useState(config.filters[0]);
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const visible = config.rows.filter((row) => row.join(" ").toLowerCase().includes(query.toLowerCase()) && (filter.startsWith("All") || row.includes(filter)));
  return <><div className="hero-row"><div><span className="page-title">{config.title}</span><span className="page-subtitle">{config.subtitle}</span></div><Action icon="plus" onClick={() => setFormOpen(true)}>{config.action}</Action></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><div role="searchbox" contentEditable suppressContentEditableWarning data-placeholder={`Search ${page.toLowerCase()}…`} onInput={(e)=>setQuery(e.currentTarget.textContent || "")}/></div><SelectControl options={config.filters} value={filter} onChange={setFilter}/><Action variant="secondary" icon="download" onClick={()=>downloadFile(`${page.toLowerCase().replaceAll(" ","-")}.csv`,[config.headers,...visible].map(r=>r.join(",")).join("\n"))}>Export CSV</Action></div>
    <div className="card directory-card"><DataTable headers={config.headers} rows={visible} onRow={(row)=>notify(`${row[1] || row[0]} opened in read-only demo mode.`)}/>{visible.length===0 && <StateBlock icon="search" title="No matching records" detail="Try another search term or filter."/ >}</div>
    {page==="Students"&&<IdApprovalsPage records={idApprovals} setRecords={setIdApprovals} notify={notify} profilePhotos={profilePhotos} recordRole="Student"/>}\n    {formOpen && <RecordModal title={config.action} page={page} onClose={()=>setFormOpen(false)} onSave={()=>{setFormOpen(false);notify(`${config.action} saved locally. Backend persistence is not connected.`);}}/>}
  </>;
}

function LiveDirectoryPage({ title, students, notify, role }: { title: string; students: InstitutionStudent[]; notify: (message: string) => void; role: Role }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All students");
  const [selected, setSelected] = useState<InstitutionStudent | null>(null);
  const [editing, setEditing] = useState<InstitutionStudent | null>(null);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [statusTarget, setStatusTarget] = useState<InstitutionStudent | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusBusy, setStatusBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<InstitutionStudent | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const getStatus = (student: InstitutionStudent) => student.status === "suspended" ? "Suspended" : student.is_active ? "Active" : student.approval_status !== "approved" ? "Pending approval" : "Inactive";
  const refreshStudents = async () => {
    const { data: { session } } = await getSupabaseClient().auth.getSession();
    if (!session?.access_token) throw new Error("Your sign-in session has expired. Please sign in again.");
    return listInstitutionStudents(session.access_token);
  };
  const startEdit = (student: InstitutionStudent) => {
    setEditing(student); setEditName(student.full_name); setEditPhone(student.phone ?? ""); setEditError(""); setSelected(null);
  };
  const saveStudent = async () => {
    if (!editing) return;
    if (editName.trim().length < 2 || editName.trim().length > 160) { setEditError("Enter a full name between 2 and 160 characters."); return; }
    if (editPhone.trim().length > 30) { setEditError("Phone number must be 30 characters or fewer."); return; }
    setSaving(true); setEditError("");
    try {
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      if (!session?.access_token) throw new Error("Your sign-in session has expired. Please sign in again.");
      await updateStudentDetails({ accessToken: session.access_token, studentId: editing.id, fullName: editName.trim(), phone: editPhone.trim() });
      const updated = await refreshStudents();
      const fresh = updated.find(item => item.id === editing.id) ?? null;
      setEditing(null);
      if (fresh) setSelected(fresh);
      notify("Student details saved to OnTels Academy and recorded in Audit Logs.");
      // The parent reloads the live directory when this component is remounted.
      window.dispatchEvent(new CustomEvent("ontells:student-directory-refresh"));
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "Unable to save student details.");
    } finally { setSaving(false); }
  };
  const confirmStatusChange = async () => {
    if (!statusTarget) return;
    setStatusBusy(true); setActionError("");
    try {
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      if (!session?.access_token) throw new Error("Your sign-in session has expired. Please sign in again.");
      const nextStatus = getStatus(statusTarget) === "Suspended" ? "active" : "suspended";
      await setStudentAccountStatus({ accessToken: session.access_token, studentId: statusTarget.id, status: nextStatus, reason: statusReason.trim() });
      setStatusTarget(null); setSelected(null); setStatusReason("");
      notify(statusTarget.full_name + (nextStatus === "suspended" ? " has been suspended. Sign-in access is blocked." : " has been reactivated."));
      window.dispatchEvent(new CustomEvent("ontells:student-directory-refresh"));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to change student account status.");
    } finally { setStatusBusy(false); }
  };
  const confirmDeleteStudent = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true); setActionError("");
    try {
      const { data: { session } } = await getSupabaseClient().auth.getSession();
      if (!session?.access_token) throw new Error("Your sign-in session has expired. Please sign in again.");
      await deleteStudentAccount({ accessToken: session.access_token, studentId: deleteTarget.id, reason: "Permanently removed by Super Admin." });
      const deletedName = deleteTarget.full_name;
      setDeleteTarget(null); setSelected(null);
      notify(deletedName + " login was deleted. Academic history has been retained.");
      window.dispatchEvent(new CustomEvent("ontells:student-directory-refresh"));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Unable to delete the student account.");
    } finally { setDeleteBusy(false); }
  };
  const filtered = students.filter((student) => {
    const haystack = [student.student_number, student.full_name, student.email, student.phone ?? "", student.programme, ...student.courses, ...student.batches].join(" ").toLowerCase();
    const status = getStatus(student);
    return haystack.includes(query.trim().toLowerCase()) && (filter === "All students" || status === filter);
  });
  const headers = ["Student ID", "Student", "Email", "Programme", "Courses", "Status"];
  const exportRows = filtered.map((student) => [student.student_number, student.full_name, student.email, student.programme || "Not recorded", student.courses.join("; "), getStatus(student)]);
  const csv = [headers, ...exportRows].map((row) => row.map((value) => '"' + String(value).replaceAll('"', '""') + '"').join(",")).join("\n");
  const activeCount = students.filter((student) => getStatus(student) === "Active").length;
  const inactiveCount = students.filter((student) => getStatus(student) === "Inactive").length;
  const suspendedCount = students.filter((student) => getStatus(student) === "Suspended").length;
  const statusTone = (student: InstitutionStudent) => getStatus(student) === "Active" ? "success" : getStatus(student) === "Suspended" ? "danger" : "warning";
  return <>
    <div className="hero-row"><div><span className="page-title">{title}</span><span className="page-subtitle">Find and manage approved student records. Open a profile to see the full academic and contact details.</span></div><Action variant="secondary" icon="download" onClick={() => downloadFile("students.csv", csv)}>Export CSV</Action></div>
    <div className="kpi-grid">
      <Kpi label="Total students" value={students.length.toString()} change="Registered records" icon="users" tone="blue"/>
      <Kpi label="Active students" value={activeCount.toString()} change="Currently active" icon="check" tone="green"/>
      <Kpi label="Inactive students" value={(inactiveCount + suspendedCount).toString()} change="Inactive or suspended" icon="clock" tone="amber"/>
    </div>
    <div className="toolbar card student-directory-toolbar">
      <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search students" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by name, ID, email, programme or course…"/></div>
      <SelectControl options={["All students", "Active", "Inactive", "Suspended"]} value={filter} onChange={setFilter}/>
    </div>
    <div className="student-directory-list" aria-label="Student directory">
      {filtered.map((student) => <article className="card student-directory-item" key={student.student_number}>
        <div className="student-directory-identity">
          {student.avatar_url ? <img className="avatar" src={student.avatar_url} alt=""/> : <span className="avatar">{student.full_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}
          <div><strong>{student.full_name}</strong><span>{student.student_number}</span></div>
        </div>
        <div className="student-directory-programme"><span>Programme</span><strong>{student.programme || "Not recorded"}</strong></div>
        <div className="student-directory-status"><Badge tone={statusTone(student)}>{getStatus(student)}</Badge></div>
        <div className="student-directory-actions">
          <Action compact variant="secondary" icon="person" onClick={() => setSelected(student)}>View</Action>
          <Action compact variant="secondary" icon="file" onClick={() => startEdit(student)}>Edit</Action>
          {student.status !== "graduated" && student.status !== "withdrawn" && student.approval_status === "approved" && <Action compact variant={getStatus(student) === "Suspended" ? "primary" : "secondary"} icon={getStatus(student) === "Suspended" ? "check" : "shield"} onClick={() => { setStatusTarget(student); setStatusReason(""); setActionError(""); }}>{getStatus(student) === "Suspended" ? "Reactivate" : "Suspend"}</Action>}{role === "Super Admin" && <Action compact variant="danger" onClick={() => { setDeleteTarget(student); setActionError(""); }}>Delete Account</Action>}
        </div>
      </article>)}
      {filtered.length === 0 && <div className="card student-directory-empty"><StateBlock icon="search" title="No matching students" detail="Try another search term or status filter."/></div>}
    </div>
    {selected && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
      <div className="modal compact-modal student-profile-modal" role="dialog" aria-modal="true" aria-labelledby="student-profile-title">
        <div className="modal__head"><div><span className="section-title__main" id="student-profile-title">Student profile</span><span>Full student and academic information</span></div><button className="icon-action" type="button" onClick={() => setSelected(null)} aria-label="Close student profile"><Icon name="close"/></button></div>
        <div className="profile-summary">{selected.avatar_url ? <img className="avatar" src={selected.avatar_url} alt=""/> : <span className="avatar">{selected.full_name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>}<div><strong>{selected.full_name}</strong><span>{selected.student_number}</span></div><Badge tone={statusTone(selected)}>{getStatus(selected)}</Badge></div>
        <div className="audit-detail-grid">
          <div><span>Full name</span><strong>{selected.full_name}</strong></div><div><span>Student ID</span><strong>{selected.student_number}</strong></div>
          <div><span>Email</span><strong>{selected.email}</strong></div><div><span>Phone</span><strong>{selected.phone || "Not provided"}</strong></div>
          <div><span>Programme</span><strong>{selected.programme || "Not recorded"}</strong></div><div><span>Admission date</span><strong>{selected.admission_date || "Not recorded"}</strong></div>
          <div><span>Approval</span><strong>{selected.approval_status || "Not recorded"}</strong></div><div><span>Account status</span><strong>{getStatus(selected)}</strong></div>
          <div className="audit-detail-reason"><span>Courses</span><strong>{selected.courses.length ? selected.courses.join(", ") : "No course records yet"}</strong></div>
          <div className="audit-detail-reason"><span>Training batches</span><strong>{selected.batches.length ? selected.batches.join(", ") : "No batch enrolments yet"}</strong></div>
        </div>
        <div className="modal__actions"><Action variant="secondary" onClick={() => setSelected(null)}>Close</Action><Action onClick={() => startEdit(selected)}>Edit student</Action>{selected.approval_status === "approved" && selected.status !== "graduated" && selected.status !== "withdrawn" && <Action variant={getStatus(selected) === "Suspended" ? "primary" : "secondary"} onClick={() => { setStatusTarget(selected); setStatusReason(""); setActionError(""); }}> {getStatus(selected) === "Suspended" ? "Reactivate" : "Suspend"} </Action>}{role === "Super Admin" && <Action variant="danger" onClick={() => { setDeleteTarget(selected); setSelected(null); setActionError(""); }}>Delete Account</Action>}</div>
      </div>
    </div>}
    {editing && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setEditing(null); }}><div className="modal compact-modal staff-edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-student-title">
      <div className="modal__head"><div><span className="section-title__main" id="edit-student-title">Edit student information</span><span>{editing.student_number} · Email changes require a separate verification process.</span></div><button className="icon-action" type="button" onClick={() => setEditing(null)} disabled={saving} aria-label="Close edit form"><Icon name="close"/></button></div>
      <Field label="Full name" value={editName} onChange={setEditName}/><Field label="Phone number" value={editPhone} inputType="tel" onChange={setEditPhone}/>
      <div className="security-note"><Icon name="shield"/><div><strong>Protected account information</strong><span>Student ID, email, programme, courses and admission date are not editable in this form.</span></div></div>
      {editError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{editError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setEditing(null)} disabled={saving}>Cancel</Action><Action onClick={() => void saveStudent()} disabled={saving}>{saving ? "Saving…" : "Save changes"}</Action></div>
    </div></div>}
    {statusTarget && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !statusBusy) setStatusTarget(null); }}><div className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="student-status-title">
      <div className="modal__head"><div><span className="section-title__main" id="student-status-title">{getStatus(statusTarget) === "Suspended" ? "Reactivate student account?" : "Suspend student account?"}</span><span>{statusTarget.full_name} · {statusTarget.student_number}</span></div><button className="icon-action" type="button" onClick={() => setStatusTarget(null)} disabled={statusBusy} aria-label="Close confirmation"><Icon name="close"/></button></div>
      <div className="security-note"><Icon name="shield"/><div><strong>{getStatus(statusTarget) === "Suspended" ? "Restore student access" : "Student sign-in will be blocked"}</strong><span>{getStatus(statusTarget) === "Suspended" ? "The student will be able to sign in again and access their approved workspace." : "The account will be suspended in the database and Supabase sign-in access will be blocked. Existing academic records are retained."}</span></div></div>
      <Field label="Reason (optional)" value={statusReason} onChange={setStatusReason} placeholder="Add a short administrative reason"/>
      {actionError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{actionError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setStatusTarget(null)} disabled={statusBusy}>Cancel</Action><Action variant={getStatus(statusTarget) === "Suspended" ? "primary" : "danger"} onClick={() => void confirmStatusChange()} disabled={statusBusy}>{statusBusy ? "Updating…" : getStatus(statusTarget) === "Suspended" ? "Confirm reactivation" : "Confirm suspension"}</Action></div>
    </div></div>}
    {deleteTarget && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleteBusy) setDeleteTarget(null); }}><div className="modal compact-modal" role="dialog" aria-modal="true" aria-labelledby="student-delete-title">
      <div className="modal__head"><div><span className="section-title__main" id="student-delete-title">Delete student account permanently?</span><span>{deleteTarget.full_name} · {deleteTarget.email}</span></div><button className="icon-action" type="button" onClick={() => setDeleteTarget(null)} disabled={deleteBusy} aria-label="Close deletion confirmation"><Icon name="close"/></button></div>
      <div className="security-note"><Icon name="alert"/><div><strong>This action removes the student sign-in account</strong><span>The student will no longer be able to sign in. Their personal contact details will be anonymised, the email address will be released for a new invitation, and attendance, enrolment, certificate and audit history will be retained.</span></div></div>
      {actionError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{actionError}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={() => setDeleteTarget(null)} disabled={deleteBusy}>Cancel</Action><Action variant="danger" onClick={() => void confirmDeleteStudent()} disabled={deleteBusy}>{deleteBusy ? "Deleting…" : "Confirm Delete Account"}</Action></div>
    </div></div>}
  </>;
}
function RecordModal({ title, page, onClose, onSave }: { title: string; page: string; onClose:()=>void; onSave:()=>void }) {
  const [name,setName]=useState(""); const [code,setCode]=useState(""); const [error,setError]=useState("");
  const save=()=>{if(!name.trim()||!code.trim()) setError("Complete both required fields."); else onSave();};
  return <div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{title}</span><span>Changes are stored only for this demonstration session.</span></div><div className="icon-action" role="button" tabIndex={0} onClick={onClose}><Icon name="close"/></div></div><Field label={page.includes("Course")?"Course name":"Full name"} value={name} placeholder={page.includes("Course")?"Information Systems":"Enter full name"} onChange={setName}/><Field label={page.includes("Course")?"Unique code":"Email or identifier"} value={code} placeholder={page.includes("Course")?"INF-205":"name@northbridge.edu"} onChange={setCode}/>{error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}<div className="modal__actions"><Action variant="secondary" onClick={onClose}>Cancel</Action><Action onClick={save}>Save record</Action></div></div></div>;
}



type StaffRecord = { id:string; profileId?:string; name:string; email:string; phone?:string; department:string; assignments:string; invitationId?:string|null; createdAt?:string; status:"Invited"|"Active"|"Suspended"|"Cancelled"|"Invitation expired" };
const demoStaff:Record<"Admin"|"Instructor",StaffRecord[]> = {
 Admin:[
  {id:"ADM-001",name:"Olivia West",email:"olivia@northbridge.edu",department:"Administration",assignments:"Institution-wide",status:"Active"},
  {id:"ADM-002",name:"Daniel Price",email:"daniel@northbridge.edu",department:"Administration",assignments:"Institution-wide",status:"Active"},
  {id:"ADM-003",name:"Ruth Mensah",email:"ruth@northbridge.edu",department:"Administration",assignments:"Invitation sent",status:"Invited"}
 ],
 Instructor: initialAcademicInstructors.map(i=>({id:i.staffId,name:i.name,email:i.email,department:i.department,assignments:i.staffId==="INS-048"?"CSC-201 · Section A; MAT-203 · Section A":i.staffId==="INS-052"?"BUS-105 · Section A":i.staffId==="INS-061"?"DES-110 · Section A":"MAT-203 · Section B",status:i.status}))
};
const staffCourseOptions=[
 {course:"CSC-201 · Computer Studies",sections:["Section A","Section B"]},
 {course:"BUS-105 · Business Fundamentals",sections:["Section A"]},
 {course:"DES-110 · Design Principles",sections:["Section A"]},
 {course:"MAT-203 · Applied Mathematics",sections:["Section A","Section B"]}
];
function StaffManagementPage({page,role,notify,idApprovals,setIdApprovals,profilePhotos,setAuditEntries,batches,batchAssignments,setBatchAssignments,instructors,setInstructors,liveMode=false}:{page:string;role:Role;notify:(message:string)=>void;idApprovals:IdApprovalRecord[];setIdApprovals:Dispatch<SetStateAction<IdApprovalRecord[]>>;profilePhotos:Partial<Record<Role,string>>;setAuditEntries:Dispatch<SetStateAction<AttendanceAuditEntry[]>>;batches:TrainingBatch[];batchAssignments:TrainingBatchInstructorAssignment[];setBatchAssignments:Dispatch<SetStateAction<TrainingBatchInstructorAssignment[]>>;instructors:AcademicInstructor[];setInstructors:Dispatch<SetStateAction<AcademicInstructor[]>>;liveMode?:boolean}) {
 const kind=page==="Admin Management"?"Admin":"Instructor";
 const [records,setRecords]=useState<StaffRecord[]>(()=>liveMode?[]:kind==="Instructor"?instructors.map(item=>({id:item.staffId,name:item.name,email:item.email,department:item.department,assignments:batchAssignments.filter(link=>link.instructorId===item.id&&link.status==="Active").map(link=>batches.find(batch=>batch.id===link.batchId)?.name).filter(Boolean).join(", ")||"Not assigned yet",status:item.status})):[]);
 const [loadingLive,setLoadingLive]=useState(liveMode);
 const [liveError,setLiveError]=useState("");
 const [filter,setFilter]=useState("All accounts");
 const [query,setQuery]=useState("");
 const [open,setOpen]=useState(false);
 const [name,setName]=useState("");
 const [email,setEmail]=useState("");
 const [phone,setPhone]=useState("");
 const [department,setDepartment]=useState("");
 const [viewing,setViewing]=useState<StaffRecord|null>(null);
 const [assignments,setAssignments]=useState<string[]>([]);
 const [error,setError]=useState("");
 const [editing,setEditing]=useState<StaffRecord|null>(null);
 const [editName,setEditName]=useState("");
 const [editEmail,setEditEmail]=useState("");
 const [editDepartment,setEditDepartment]=useState("");
 const [editPhone,setEditPhone]=useState("");
 const [editAssignments,setEditAssignments]=useState<string[]>([]);
 const [editError,setEditError]=useState("");
 const [activationRecord,setActivationRecord]=useState<StaffRecord|null>(null);
 const [activationPassword,setActivationPassword]=useState("");
 const [activationConfirm,setActivationConfirm]=useState("");
 const [activationError,setActivationError]=useState("");
 const [batchAssignmentRecord,setBatchAssignmentRecord]=useState<StaffRecord|null>(null);
 const [selectedBatchIds,setSelectedBatchIds]=useState<string[]>([]);
 const activeBatches=batches.filter(batch=>batch.status==="Active");
 const openBatchManager=(record:StaffRecord)=>{setBatchAssignmentRecord(record);setSelectedBatchIds(batchAssignments.filter(item=>item.instructorId==="INSTRUCTOR-"+record.id&&item.status==="Active").map(item=>item.batchId));};
 const saveBatchManager=()=>{if(!batchAssignmentRecord)return;const instructorId="INSTRUCTOR-"+batchAssignmentRecord.id;const desired=new Set(selectedBatchIds);setBatchAssignments(previous=>{let next=previous.map(item=>item.instructorId===instructorId&&item.status==="Active"&&!desired.has(item.batchId)?{...item,status:"Inactive" as const}:item);for(const batchId of desired){if(next.some(item=>item.instructorId===instructorId&&item.batchId===batchId&&item.status==="Active"))continue;const batch=activeBatches.find(item=>item.id===batchId);if(!batch)continue;const prior=next.find(item=>item.instructorId===instructorId&&item.batchId===batchId);if(prior){const anotherLead=prior.role==="Lead instructor"&&next.some(item=>item.id!==prior.id&&item.batchId===batchId&&item.role==="Lead instructor"&&item.status==="Active");next=next.map(item=>item.id===prior.id?{...item,status:"Active" as const,role:anotherLead?"Instructor":item.role}:item);}else{const hasLead=next.some(item=>item.batchId===batchId&&item.role==="Lead instructor"&&item.status==="Active");next=[...next,{id:"BIA-"+Date.now().toString(36).toUpperCase()+"-"+batchId.slice(-4),batchId,instructorId,role:hasLead?"Instructor":"Lead instructor",status:"Active" as const}];}}return next;});const summary=selectedBatchIds.map(id=>activeBatches.find(batch=>batch.id===id)?.name).filter(Boolean).join(", ")||"Not assigned yet";setRecords(previous=>previous.map(item=>item.id===batchAssignmentRecord.id?{...item,assignments:summary}:item));recordAudit("Updated instructor batch assignments",batchAssignmentRecord,batchAssignmentRecord.assignments,summary,"Teaching batch assignments updated from Instructor Management.");setBatchAssignmentRecord(null);notify("Batch assignments updated in this preview. Assignment history is retained.");};
 const isAdmin=kind==="Admin";
 const canCreate=isAdmin?role==="Super Admin":role==="Admin"||role==="Super Admin";
 const refreshLiveDirectory=async()=>{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token)throw new Error("Your signed-in session has expired. Sign in again.");const rows=await listStaffAccounts(session.access_token,isAdmin?"admin":"instructor");setRecords(rows.map((item:StaffAccount)=>({id:isAdmin?item.id:item.staff_id||"Awaiting ID",profileId:item.id,name:item.full_name,email:item.email,phone:item.phone??"",department:item.department,assignments:isAdmin?"Institution-wide":(item.assigned_batches?.join("; ")||"Not assigned yet"),invitationId:item.invitation_id,createdAt:item.created_at,status:item.status})));};
 useEffect(()=>{if(!liveMode)return;let active=true;(async()=>{try{setLoadingLive(true);setLiveError("");const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token)throw new Error("Your signed-in session has expired. Sign in again.");const rows=await listStaffAccounts(session.access_token,isAdmin?"admin":"instructor");if(active)setRecords(rows.map((item:StaffAccount)=>({id:isAdmin?item.id:(item.staff_id||"Awaiting ID"),profileId:item.id,name:item.full_name,email:item.email,phone:item.phone??"",department:item.department,assignments:isAdmin?"Institution-wide":(item.assigned_batches?.join("; ")||"Not assigned yet"),invitationId:item.invitation_id,createdAt:item.created_at,status:item.status})));}catch(error){if(active)setLiveError(error instanceof Error?error.message:"Unable to load staff accounts.");}finally{if(active)setLoadingLive(false);}})();return()=>{active=false;};},[isAdmin,liveMode]);
 const recordAudit=(action:string,record:StaffRecord,before:string,after:string,reason:string)=>setAuditEntries(current=>[{timestamp:new Date().toLocaleString(),actor:users[role].name,action,student:record.name+" · "+record.id,before,after,reason,category:"Staff accounts"},...current]);
 const visible=records.filter(r=>(filter==="All accounts"||r.status===filter)&&[r.id,r.name,r.email,r.department,r.assignments].join(" ").toLowerCase().includes(query.toLowerCase()));
 const toggleAssignment=(value:string)=>setAssignments(current=>current.includes(value)?current.filter(v=>v!==value):[...current,value]);
 const startEdit=(record:StaffRecord)=>{setEditing(record);setEditName(record.name);setEditEmail(record.email);setEditPhone(record.phone||"");setEditDepartment(record.department);setEditAssignments(isAdmin?[]:record.assignments.split("; ").filter(Boolean));setEditError("");};
 const saveEdit=async()=>{if(!editing)return;if(!editName.trim()||!editEmail.trim()||(isAdmin?!editPhone.trim():!editDepartment.trim())){setEditError("Complete all required fields.");return;}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editEmail.trim())){setEditError("Enter a valid email address.");return;}if(records.some(r=>r.id!==editing.id&&r.email.toLowerCase()===editEmail.trim().toLowerCase())){setEditError("Another account already uses this email.");return;}if(liveMode){try{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token||!editing.profileId)throw new Error("Your signed-in session has expired. Sign in again.");const result=isAdmin?await updateAdminAccount({accessToken:session.access_token,profileId:editing.profileId,fullName:editName.trim(),email:editEmail.trim(),phone:editPhone.trim()}):await updateInstructorAccount({accessToken:session.access_token,profileId:editing.profileId,fullName:editName.trim(),email:editEmail.trim(),phone:editPhone.trim(),department:editDepartment.trim()});await refreshLiveDirectory();setEditing(null);notify(result.email_change_pending?"Details saved. A confirmation email was sent to the new address; the account email will update after confirmation.":(isAdmin?"Admin":"Instructor")+" details saved to OnTels Academy.");}catch(error){setEditError(error instanceof Error?error.message:"Unable to save staff details.");}return;}const updated={...editing,name:editName.trim(),email:editEmail.trim(),phone:editPhone.trim(),department:editDepartment.trim(),assignments:isAdmin?editing.assignments:editAssignments.join("; ")};setRecords(current=>current.map(r=>r.id===editing.id?updated:r));if(!isAdmin)setInstructors(current=>current.map(item=>item.staffId===editing.id?{...item,name:updated.name,email:updated.email,department:updated.department}:item));recordAudit("Updated staff account",updated,editing.name+" · "+editing.email+" · "+editing.department+" · "+editing.assignments,updated.name+" · "+updated.email+" · "+updated.department+" · "+updated.assignments,"Staff profile details edited in the local preview.");setEditing(null);notify((isAdmin?"Administrator":"Instructor")+" details updated in this preview and added to Audit Logs.");};
 const toggleStatus=async(record:StaffRecord)=>{const next=record.status==="Suspended"?"Active":"Suspended";if(liveMode){try{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token||!record.profileId)throw new Error("Your signed-in session has expired. Sign in again.");if(isAdmin)await setAdminAccountStatus({accessToken:session.access_token,profileId:record.profileId,status:next==="Active"?"active":"suspended"});else await setInstructorAccountStatus({accessToken:session.access_token,profileId:record.profileId,status:next==="Active"?"active":"suspended"});await refreshLiveDirectory();notify(record.name+" is now "+next.toLowerCase()+".");}catch(error){notify(error instanceof Error?error.message:"Unable to update staff account status.");}return;}setRecords(current=>current.map(r=>r.id===record.id?{...r,status:next}:r));if(!isAdmin)setInstructors(current=>current.map(item=>item.staffId===record.id?{...item,status:next==="Active"?"Active":"Suspended"}:item));recordAudit(next==="Active"?"Reactivated staff account":"Suspended staff account",record,record.status,next,"Account status changed by "+users[role].name+".");notify(record.name+" account marked "+next.toLowerCase()+" in this preview and added to Audit Logs.");};
 const resendInvitation=async(record:StaffRecord)=>{if(liveMode){try{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token||!record.invitationId)throw new Error("A pending invitation could not be found.");await resendStaffInvitation({accessToken:session.access_token,invitationId:record.invitationId,role:isAdmin?"admin":"instructor"});await refreshLiveDirectory();notify("A fresh invitation email was sent to "+record.email+".");}catch(error){notify(error instanceof Error?error.message:"Unable to resend invitation.");}return;}recordAudit("Resent staff invitation",record,"Invited","Invited","Resend requested in preview; no email was sent.");notify("A resend action was recorded for "+record.email+". No email was sent.");};
 const cancelInvitation=async(record:StaffRecord)=>{if(liveMode){try{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token||!record.invitationId)throw new Error("A pending invitation could not be found.");await cancelStaffInvitation({accessToken:session.access_token,invitationId:record.invitationId,role:isAdmin?"admin":"instructor"});await refreshLiveDirectory();notify("Invitation for "+record.email+" cancelled.");}catch(error){notify(error instanceof Error?error.message:"Unable to cancel invitation.");}return;}setRecords(current=>current.map(r=>r.id===record.id?{...r,status:"Cancelled"}:r));if(!isAdmin)setInstructors(current=>current.filter(item=>item.staffId!==record.id));recordAudit("Cancelled staff invitation",record,"Invited","Cancelled","Invitation cancelled in the local preview; no live account was changed.");notify(record.name+"'s invitation was cancelled in this preview. No live account was changed.");};
 const openActivation=(record:StaffRecord)=>{setActivationRecord(record);setActivationPassword("");setActivationConfirm("");setActivationError("");};
 const completeActivation=()=>{if(!activationRecord)return;if(activationPassword.length<8){setActivationError("Use a password with at least 8 characters.");return;}if(activationPassword!==activationConfirm){setActivationError("The passwords do not match.");return;}setRecords(current=>current.map(r=>r.id===activationRecord.id?{...r,status:"Active"}:r));if(!isAdmin)setInstructors(current=>current.map(item=>item.staffId===activationRecord.id?{...item,status:"Active"}:item));recordAudit("Completed staff activation preview",activationRecord,"Invited","Active","Activation preview completed. Password was validated in the form but was not stored.");setActivationRecord(null);setActivationPassword("");setActivationConfirm("");notify(`${activationRecord.name} account marked Active in this preview. The password was not saved.`);};
 const reset=()=>{setName("");setEmail("");setPhone("");setDepartment("");setAssignments([]);setError("");setOpen(false);};
 const create=async()=>{
  if(!name.trim()||!email.trim()||(isAdmin?!phone.trim():!department.trim())){setError(isAdmin?"Enter the full name, work email and phone number.":"Enter the full name, work email and department.");return;}
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())){setError("Enter a valid email address.");return;}
  if(records.some(r=>r.email.toLowerCase()===email.trim().toLowerCase())){setError("An account with this email already exists.");return;}
  if(liveMode){try{const {data:{session}}=await getSupabaseClient().auth.getSession();if(!session?.access_token)throw new Error("Your signed-in session has expired. Sign in again.");const invitation=await createStaffInvitation({accessToken:session.access_token,email:email.trim(),fullName:name.trim(),phone:phone.trim(),department:department.trim(),role:isAdmin?"admin":"instructor"});await refreshLiveDirectory();reset();notify((isAdmin?"Admin":"Instructor")+" invitation email sent successfully."+(!isAdmin&&invitation.staff_id?" Official staff ID: "+invitation.staff_id+".":"")+" The account will be activated after the recipient accepts the invitation.");}catch(error){setError(error instanceof Error?error.message:"Unable to send the invitation.");}return;}
  const prefix=isAdmin?"ADM":"INS";
  const nextNumber=Math.max(0,...records.map(r=>Number(r.id.replace(prefix+"-",""))||0))+1;
  const record:StaffRecord={id:prefix+"-"+String(nextNumber).padStart(3,"0"),name:name.trim(),email:email.trim(),phone:phone.trim(),department:department.trim(),assignments:isAdmin?"Institution-wide":"Not assigned yet",status:"Invited"};
  if(!isAdmin)setInstructors(current=>[...current,{id:"INSTRUCTOR-"+record.id,staffId:record.id,name:record.name,email:record.email,department:record.department,status:"Invited"}]);
  setRecords(current=>[record,...current]);recordAudit(isAdmin?"Created administrator invitation":"Created instructor invitation",record,"No account","Invited","Invitation record created locally; no email was sent and no account was activated.");reset();
  notify("Invitation record added to this screen and Audit Logs. No email was sent and no account was activated.");
 };
 if((isAdmin&&role!=="Super Admin")||(!isAdmin&&role==="Instructor")||role==="Student")return <StateBlock icon="shield" title="Access restricted" detail={isAdmin?"Only a Super Admin can manage administrator accounts.":"Only authorised institutional staff can manage instructor accounts."}/>;
 return <>
  <div className="hero-row"><div><span className="page-title">{isAdmin?"Admin Management":"Instructor Management"}</span><span className="page-subtitle">{isAdmin?"Create and oversee institutional administrator accounts.":liveMode?"Manage instructor profiles, invitations and account access. Teaching assignments are managed separately.":"Create instructor accounts, then assign one or more Training Batches when ready."}</span></div>{canCreate&&<Action icon="plus" onClick={()=>setOpen(true)}>{isAdmin?"Invite Admin":"Create Instructor"}</Action>}</div>
  <div className="status-banner"><Icon name="shield"/><div><strong>{isAdmin?"Super Admin authority":"Instructor account governance"}</strong><span>{isAdmin?"Only Super Admins can create or manage Admin accounts. Admins cannot create Super Admin accounts. Invitations are sent through Supabase Auth; recipients must verify their email before signing in.":liveMode?"Invite instructors, maintain their profiles and control account access. Use Instructor Assignments to manage teaching responsibilities.":"Instructor access follows active Training Batch assignments. One instructor account can teach multiple batches."} </span></div><Badge tone={liveMode?"success":"warning"}>{liveMode?"Live directory":"Preview only"}</Badge></div>
  <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search staff" placeholder="Search name, email, ID or assignment…" value={query} onChange={e=>setQuery(e.target.value)}/></div><SelectControl options={isAdmin?["All accounts","Active","Invited","Invitation expired","Suspended","Cancelled"]:["All accounts","Active","Invited","Invitation expired","Suspended","Cancelled"]} value={filter} onChange={setFilter}/><Action variant="secondary" icon="download" onClick={()=>downloadFile((isAdmin?"administrators":"instructors")+".csv",(isAdmin?[["Name","Email","Phone","Status"],...visible.map(r=>[r.name,r.email,r.phone,r.status])]:[["ID","Name","Email","Department","Assignments","Status"],...visible.map(r=>[r.id,r.name,r.email,r.department,r.assignments,r.status])]).map(r=>r.join(",")).join("\n"))}>Export CSV</Action></div>
  {loadingLive&&liveMode&&<StateBlock icon="clock" title={`Loading ${isAdmin?"Admin":"Instructor"} accounts`} detail="Retrieving live staff records from OnTels Academy."/>}{liveError&&liveMode&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{liveError}<Action compact variant="secondary" onClick={()=>void refreshLiveDirectory()}>Retry</Action></div>}<div className="staff-account-summary"><div className="staff-summary-card"><span className="staff-summary-label">{isAdmin?"Total administrators":"Total instructors"}</span><strong>{records.length}</strong><small>Accounts in this directory</small></div><div className="staff-summary-card staff-summary-card--active"><span className="staff-summary-label">Active</span><strong>{records.filter(r=>r.status==="Active").length}</strong><small>Can access their workspace</small></div><div className="staff-summary-card staff-summary-card--pending"><span className="staff-summary-label">Pending invitations</span><strong>{records.filter(r=>r.status==="Invited"||r.status==="Invitation expired").length}</strong><small>Awaiting account activation</small></div><div className="staff-summary-card staff-summary-card--suspended"><span className="staff-summary-label">Suspended</span><strong>{records.filter(r=>r.status==="Suspended").length}</strong><small>Sign-in access disabled</small></div></div>
  <div className="card directory-card"><div className="staff-management-table">{isAdmin?<div className="staff-management-row staff-management-row--head staff-management-row--admin"><span>Name / email</span><span>Phone number</span><span>Status</span><span>Actions</span></div>:<div className="staff-management-row staff-management-row--head"><span>Staff ID</span><span>Name / email</span><span>Department</span><span>Teaching assignments</span><span>Status</span><span>Actions</span></div>}{visible.map(r=><div className={"staff-management-row "+(isAdmin?"staff-management-row--admin":"")} key={r.id}>{isAdmin?<><span><strong role="button" tabIndex={0} onClick={()=>setViewing(r)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setViewing(r);}}} style={{cursor:"pointer"}}>{r.name}</strong><small>{r.email}</small></span><span>{r.phone||"—"}</span><span><Badge tone={r.status==="Active"?"success":r.status==="Suspended"||r.status==="Cancelled"?"danger":"warning"}>{r.status==="Cancelled"?"Invitation cancelled":r.status}</Badge></span><span className="staff-management-actions">{r.status==="Invited"||r.status==="Invitation expired"?<><Action compact variant="secondary" onClick={()=>setViewing(r)}>View</Action><Action compact variant="secondary" onClick={()=>startEdit(r)}>Edit</Action><Action compact variant="secondary" onClick={()=>resendInvitation(r)}>Resend</Action><Action compact variant="secondary" onClick={()=>cancelInvitation(r)}>Cancel</Action></>:<><Action compact variant="secondary" onClick={()=>setViewing(r)}>View</Action><Action compact variant="secondary" onClick={()=>startEdit(r)}>Edit</Action><Action compact variant={r.status==="Suspended"?"primary":"secondary"} onClick={()=>toggleStatus(r)}>{r.status==="Suspended"?"Reactivate":"Suspend"}</Action></>}</span></>:<><span className="staff-management-id">{r.id}</span><span><strong>{r.name}</strong><small>{r.email}</small></span><span>{r.department}</span><span>{liveMode?"Managed in Instructor Assignments":batchAssignments.filter(item=>item.instructorId==="INSTRUCTOR-"+r.id&&item.status==="Active").map(item=>activeBatches.find(batch=>batch.id===item.batchId)?.name).filter(Boolean).join(", ")||"Not assigned yet"}</span><span><Badge tone={r.status==="Active"?"success":r.status==="Suspended"||r.status==="Cancelled"?"danger":"warning"}>{r.status==="Cancelled"?"Invitation cancelled":r.status}</Badge></span><span className="staff-management-actions"><Action compact variant="secondary" onClick={()=>setViewing(r)}>View</Action>{!liveMode&&r.status!=="Cancelled"&&<Action compact variant="secondary" onClick={()=>openBatchManager(r)}>Manage batches</Action>}<Action compact variant="secondary" onClick={()=>startEdit(r)}>Edit</Action>{r.status==="Invited"||r.status==="Invitation expired"?<><Action compact variant="secondary" onClick={()=>resendInvitation(r)}>Resend invite</Action><Action compact variant="secondary" onClick={()=>cancelInvitation(r)}>Cancel invite</Action></>:r.status!=="Cancelled"&&<Action compact variant={r.status==="Suspended"?"primary":"secondary"} onClick={()=>toggleStatus(r)}>{r.status==="Suspended"?"Reactivate":"Suspend"}</Action>}</span></>}</div>)}</div>{visible.length===0&&<StateBlock icon="search" title="No staff accounts found" detail="Try another search or filter."/>}</div>
  {batchAssignmentRecord&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Manage teaching batches</span><span>{batchAssignmentRecord.name} · Select every active batch this instructor should teach.</span></div><button className="icon-action" type="button" onClick={()=>setBatchAssignmentRecord(null)} aria-label="Close batch assignments"><Icon name="close"/></button></div>{activeBatches.length===0?<StateBlock icon="calendar" title="No active batches available" detail="Create an active Training Batch first. The instructor account does not need to be recreated."/>:<div className="course-picker">{activeBatches.map(batch=>{const course=initialAcademicCourses.find(item=>item.code===batch.courseCode);const shift=initialTrainingShifts.find(item=>item.id===batch.shiftId);return <label className="course-option" key={batch.id}><input type="checkbox" checked={selectedBatchIds.includes(batch.id)} onChange={()=>setSelectedBatchIds(current=>current.includes(batch.id)?current.filter(id=>id!==batch.id):[...current,batch.id])}/><span><strong>{batch.name}</strong><small style={{display:"block",opacity:.7}}>{course?.code||batch.courseCode} · {shift?.name||"Shift not found"} · {batch.academicPeriod}</small></span></label>;})}</div>}<div className="staff-selected-count">{selectedBatchIds.length} active batch{selectedBatchIds.length===1?"":"es"} selected</div><div className="security-note"><Icon name="alert"/><div><strong>One account, multiple batches</strong><span>Removing a batch deactivates the assignment but preserves its history.</span></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setBatchAssignmentRecord(null)}>Cancel</Action><Action onClick={saveBatchManager} disabled={activeBatches.length===0}>Save batch assignments</Action></div></div></div>}
  {activationRecord&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setActivationRecord(null);}}><div className="modal compact-modal staff-edit-modal" role="dialog" aria-modal="true" aria-labelledby="staff-activation-title"><div className="modal__head"><div><span className="section-title__main" id="staff-activation-title">Activate {isAdmin?"administrator":"instructor"} account</span><span>Invitation for {activationRecord.name} · {activationRecord.email}</span></div><button className="icon-action" type="button" onClick={()=>setActivationRecord(null)} aria-label="Close activation preview"><Icon name="close"/></button></div><div className="security-note"><Icon name="shield"/><div><strong>Activation workflow preview</strong><span>In production, this page must be opened using a verified, single-use invitation link. This preview does not validate a token, create credentials or save the password.</span></div></div><Field label="Create password" value={activationPassword} onChange={setActivationPassword} secret autoComplete="new-password" placeholder="At least 8 characters"/><Field label="Confirm password" value={activationConfirm} onChange={setActivationConfirm} secret autoComplete="new-password" placeholder="Re-enter the password"/>{activationError&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{activationError}</div>}<div className="modal__actions"><Action variant="secondary" onClick={()=>setActivationRecord(null)}>Cancel</Action><Action onClick={completeActivation}>Complete preview activation</Action></div></div></div>}

  {viewing&&!isAdmin&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setViewing(null);}}><div className="modal compact-modal staff-edit-modal instructor-detail-modal" role="dialog" aria-modal="true" aria-labelledby="instructor-detail-title"><div className="modal__head"><div><span className="section-title__main" id="instructor-detail-title">Instructor profile</span><span>Account information and teaching identity.</span></div><button className="icon-action" type="button" onClick={()=>setViewing(null)} aria-label="Close instructor details"><Icon name="close"/></button></div><div className="instructor-detail-identity"><div className="instructor-detail-avatar"><Icon name="users" size={24}/></div><div><strong>{viewing.name}</strong><span>{viewing.id}</span></div><Badge tone={viewing.status==="Active"?"success":viewing.status==="Suspended"?"danger":"warning"}>{viewing.status}</Badge></div><div className="audit-detail-grid"><div><span>Email address</span><strong>{viewing.email}</strong></div><div><span>Phone number</span><strong>{viewing.phone||"Not provided"}</strong></div><div><span>Department</span><strong>{viewing.department||"Not provided"}</strong></div><div><span>Account status</span><strong>{viewing.status}</strong></div><div><span>Account created</span><strong>{viewing.createdAt?new Date(viewing.createdAt).toLocaleDateString():"—"}</strong></div><div><span>Active teaching assignments ({viewing.assignments==="Not assigned yet"?0:viewing.assignments.split("; ").length})</span><strong>{viewing.assignments}</strong></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setViewing(null)}>Close</Action><Action onClick={()=>{setViewing(null);startEdit(viewing);}}>Edit instructor</Action></div></div></div>}
  {viewing&&isAdmin&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setViewing(null);}}><div className="modal compact-modal staff-edit-modal" role="dialog" aria-modal="true" aria-labelledby="admin-detail-title"><div className="modal__head"><div><span className="section-title__main" id="admin-detail-title">Admin account details</span><span>Account information for {viewing.name}.</span></div><button className="icon-action" type="button" onClick={()=>setViewing(null)} aria-label="Close account details"><Icon name="close"/></button></div><div className="audit-detail-grid"><div><span>Full name</span><strong>{viewing.name}</strong></div><div><span>Email address</span><strong>{viewing.email}</strong></div><div><span>Phone number</span><strong>{viewing.phone||"Not provided"}</strong></div><div><span>Account status</span><strong>{viewing.status}</strong></div><div><span>Created</span><strong>{viewing.createdAt?new Date(viewing.createdAt).toLocaleDateString():"—"}</strong></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setViewing(null)}>Close</Action><Action onClick={()=>{setViewing(null);startEdit(viewing);}}>Edit details</Action></div></div></div>}
  {editing&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setEditing(null);}}><div className="modal compact-modal staff-edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-staff-title"><div className="modal__head"><div><span className="section-title__main" id="edit-staff-title">Edit {isAdmin?"administrator":"instructor"}</span><span>{isAdmin?"Update administrator contact details.":editing.id+" · Update instructor details."}</span></div><button className="icon-action" type="button" onClick={()=>setEditing(null)} aria-label="Close edit form"><Icon name="close"/></button></div><Field label="Full name" value={editName} onChange={setEditName}/><Field label="Work email" value={editEmail} inputType="email" onChange={setEditEmail}/>{isAdmin?<Field label="Phone number" value={editPhone} inputType="tel" onChange={setEditPhone}/>:<><Field label="Phone number (optional)" value={editPhone} inputType="tel" onChange={setEditPhone}/><Field label="Department" value={editDepartment} onChange={setEditDepartment}/></>} {editError&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{editError}</div>}<div className="modal__actions"><Action variant="secondary" onClick={()=>setEditing(null)}>Cancel</Action><Action onClick={saveEdit}>Save changes</Action></div></div></div>}
  {!isAdmin&&<IdApprovalsPage records={idApprovals} setRecords={setIdApprovals} notify={notify} profilePhotos={profilePhotos} recordRole="Instructor"/>}\n  {open&&<div className="modal-backdrop staff-invite-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)reset();}}><div className="modal compact-modal staff-invite-modal" role="dialog" aria-modal="true" aria-labelledby="staff-invite-title"><div className="modal__head staff-invite-head"><div><span className="section-title__main" id="staff-invite-title">{isAdmin?"Invite administrator":"Invite instructor"}</span><span>{isAdmin?"Add the administrator's name, email and phone number. They will set their own password through the invitation email.":"Add the instructor's details. Batch assignments can be added now or later from the instructor list."}</span></div><button className="icon-action" type="button" onClick={reset} aria-label="Close invitation form"><Icon name="close"/></button></div>
   <div className="staff-invite-form">
    <Field label="Full name" value={name} placeholder="Enter staff member's full name" onChange={setName}/>
    <Field label="Work email" value={email} placeholder="name@institution.edu" inputType="email" onChange={setEmail}/>
    {isAdmin?<Field label="Phone number" value={phone} placeholder="Enter phone number" inputType="tel" onChange={setPhone}/>:<><Field label="Phone number (optional)" value={phone} placeholder="Enter phone number" inputType="tel" onChange={setPhone}/><Field label="Department" value={department} placeholder="e.g. Computer Studies" onChange={setDepartment}/></>} 
    
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="security-note"><Icon name="shield"/><div><strong>Secure staff invitation</strong><span>This sends an email invitation and creates the Admin profile with server-assigned permissions. The recipient verifies their email before account access is enabled.</span></div></div>
   </div>
   <div className="modal__actions staff-invite-actions"><Action variant="secondary" onClick={reset}>Cancel</Action><Action onClick={create}>{isAdmin?"Create Admin invitation":"Create Instructor invitation"}</Action></div>
  </div></div>}
 </>;
}

const academicRows: Record<string, string[][]> = {
  "Academic Periods": [["2026/2027","2026-09-01","2027-07-15","Active"],["2025/2026","2025-09-01","2026-07-15","Completed"]],
  "Programmes": [["PRG-001","Computer Science","Technology","Active"],["PRG-002","Business Administration","Business","Active"],["PRG-003","Creative Design","Arts & Design","Active"]],
  "Courses": [["CSC-201","Computer Studies","Computer Science","2026/2027","Active"],["BUS-105","Business Fundamentals","Business Administration","2026/2027","Active"],["DES-110","Design Principles","Creative Design","2026/2027","Active"],["MAT-203","Applied Mathematics","Computer Science","2026/2027","Active"]],
  "Sections": [["SEC-CSC-A","CSC-201 · Section A","Computer Studies","2026/2027","Dr. Maya Chen"],["SEC-CSC-B","CSC-201 · Section B","Computer Studies","2026/2027","Samuel Reed"],["SEC-MAT-A","MAT-203 · Section A","Applied Mathematics","2026/2027","Dr. Maya Chen"],["SEC-BUS-A","BUS-105 · Section A","Business Fundamentals","2026/2027","James Okafor"],["SEC-DES-A","DES-110 · Section A","Design Principles","2026/2027","Amara Bello"]],
  "Instructor Assignments": [["Dr. Maya Chen","CSC-201","Section A","2026/2027","Lead instructor"],["Dr. Maya Chen","MAT-203","Section A","2026/2027","Lead instructor"],["Samuel Reed","CSC-201","Section B","2026/2027","Instructor"],["James Okafor","BUS-105","Section A","2026/2027","Lead instructor"],["Amara Bello","DES-110","Section A","2026/2027","Lead instructor"]],
  "Enrolments": [["ONT-26-001","Amelia Kim","CSC-201","Section A","Active"],["ONT-26-002","Jordan Davis","BUS-105","Section A","Active"],["ONT-26-003","Sofia Nguyen","DES-110","Section A","Pending"],["ONT-26-004","Noah Williams","CSC-201","Section A","Active"]]
};
function AcademicManagementPage({page,role,notify}:{page:string;role:Role;notify:(t:string)=>void}) {
  const [search,setSearch]=useState(""); const [period,setPeriod]=useState("2026/2027"); const [saved,setSaved]=useState<string[][]>([]); const [form,setForm]=useState(false); const [name,setName]=useState(""); const [code,setCode]=useState("");
  const instructor=role==="Instructor"; const student=role==="Student"; const canManage=role==="Admin"||role==="Super Admin";
  const titles:Record<string,string>={"Academic Periods":"Academic periods","Programmes":"Programmes","Courses":"Courses","My Courses":student?"My enrolled courses":"My assigned courses","Sections":"Course sections","Instructor Assignments":"Instructor assignments","Enrolments":"Student enrolments"};
  const headers:Record<string,string[]>={"Academic Periods":["Period","Starts","Ends","Status"],"Programmes":["Code","Programme","Faculty / area","Status"],"Courses":["Course code","Course name","Programme","Academic period","Status"],"My Courses":["Instructor","Course","Section","Academic period","Assignment"],"Sections":["Section ID","Section","Course","Academic period","Instructor"],"Instructor Assignments":["Instructor","Course","Section","Academic period","Role"],"Enrolments":["Student ID","Student","Course","Section","Status"]};
  const studentCourseHeaders=["Course code","Course","Section","Instructor","Academic period","Enrolment"];
  const studentCourses=(demoStudentEnrolments["ONT-26-001"]||[]).map(enrolment=>{
    const course=courseRows.find(row=>row[0]===enrolment.courseCode);
    const section=academicRows.Sections.find(row=>row[1].endsWith(enrolment.section)&&row[2].startsWith(enrolment.courseCode));
    const instructorName=section?.[4]||course?.[2]||"To be assigned";
    return [enrolment.courseCode,course?.[1]||enrolment.courseCode,enrolment.section,instructorName,"2026/2027","Active"];
  });
  let base=page==="My Courses"?(student?studentCourses:academicRows["Instructor Assignments"].filter(r=>r[0]==="Dr. Maya Chen")):(academicRows[page]||academicRows.Courses);
  if(instructor&&page==="Sections") base=base.filter(r=>r[4]==="Dr. Maya Chen");
  if(instructor&&page==="Enrolments") base=base.filter(r=>r[2]==="CSC-201");
  const rows=[...base,...(canManage?saved:[])].filter(r=>r.join(" ").toLowerCase().includes(search.toLowerCase()) && (page==="Programmes"||page==="Academic Periods"||page==="Sections"||page==="Instructor Assignments"||page==="My Courses"||page==="Enrolments"||!r.includes("2025/2026")||period==="2025/2026"));
  const tableHeaders=student&&page==="My Courses"?studentCourseHeaders:headers[page]||headers.Courses;
  const create=()=>{if(!name.trim()||!code.trim()){notify("Enter a name and code first.");return;}setSaved(v=>[...v,[code.trim(),name.trim(),"Not assigned",period,"Draft"]]);setName("");setCode("");setForm(false);notify("Draft added to this local preview. Backend persistence is not connected.");};
  const subtitle=student?"These are the courses and sections linked to your approved student enrolments. This view is read-only.":instructor?"Only the sample instructor's assigned courses and sections are displayed. Production scope must be enforced by the server.":"Institution → academic period → programme → course → section → instructor assignment and student enrolment.";
  return <><div className="hero-row"><div><span className="page-title">{titles[page]||"Academic structure"}</span><span className="page-subtitle">{subtitle}</span></div>{canManage&&<Action icon="plus" onClick={()=>setForm(true)}>Add record</Action>}</div>
    <div className="status-banner"><Icon name="shield"/><div><strong>{student?"Your enrolments":instructor?"Assigned scope only":"Institution academic structure"}</strong><span>{student?"Only your own active course and section enrolments are shown. Changes must be requested through the institution.":instructor?"Only the sample instructor's assigned courses and sections are displayed. Production scope must be enforced by the server.":"Courses describe what is taught; sections identify the groups taking each course."}</span></div><Badge tone={student||instructor?"warning":"success"}>{student?"Read only":instructor?"Restricted demo":"Admin workspace"}</Badge></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search academic records" placeholder="Search records…" value={search} onChange={e=>setSearch(e.target.value)}/></div>{!student&&<SelectControl label="Academic period" options={["2026/2027","2025/2026"]} value={period} onChange={setPeriod}/>}<Action variant="secondary" icon="download" onClick={()=>downloadFile(page.toLowerCase().replaceAll(" ","-")+".csv",[tableHeaders,...rows].map(r=>r.join(",")).join("\n"))}>Export CSV</Action></div>
    <div className="card directory-card"><DataTable headers={tableHeaders} rows={rows}/>{rows.length===0&&<StateBlock icon="search" title="No matching records" detail="Try another search or academic period."/>}</div>
    {!student&&<div className="security-note"><Icon name="alert"/><div><strong>Architecture note</strong><span>Sample data demonstrates multiple sections and instructor assignments. Final cardinality and historical retention choices remain to be confirmed before database design.</span></div></div>}
    {form&&canManage&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Add {page.replace(/s$/,"").toLowerCase()}</span><span>New records are saved as local Drafts.</span></div><div className="icon-action" role="button" tabIndex={0} onClick={()=>setForm(false)}><Icon name="close"/></div></div><Field label="Name" value={name} onChange={setName} placeholder="Enter name"/><Field label="Code / identifier" value={code} onChange={setCode} placeholder="e.g. CSC-301"/><div className="modal__actions"><Action variant="secondary" onClick={()=>setForm(false)}>Cancel</Action><Action onClick={create}>Save draft</Action></div></div></div>}
  </>;
}

function MyStudentsPage({notify}:{notify:(text:string)=>void}) {
 const [query,setQuery]=useState("");
 const [filter,setFilter]=useState("All assigned students");
 const assignedSections=["CSC-201|Section A","MAT-203|Section A"];
 const rows=studentRows.flatMap(student=>{
  const enrolments=demoStudentEnrolments[student[0]]||[];
  return enrolments.filter(enrolment=>assignedSections.includes(enrolment.courseCode+"|"+enrolment.section)&&student[3]==="Active").map(enrolment=>{
   const course=courseRows.find(row=>row[0]===enrolment.courseCode);
   return [student[0],student[1],student[2],course?.[0]||enrolment.courseCode,course?.[1]||"Course",enrolment.section,student[3],student[4]];
  });
 });
 const visible=rows.filter(row=>(filter==="All assigned students"||row[6]===filter)&&row.join(" ").toLowerCase().includes(query.toLowerCase()));
 const headers=["Student ID","Student","Programme","Course code","Course","Section","Enrolment","Attendance"];
 return <>
  <div className="hero-row"><div><span className="page-title">My Students</span><span className="page-subtitle">Students actively enrolled in your assigned courses and sections.</span></div><Badge tone="info">{rows.length} enrolment records</Badge></div>
  <div className="status-banner"><Icon name="shield"/><div><strong>Assigned students only</strong><span>This directory is limited to the instructor’s assigned course and section combinations. Application reviews remain under Student Approvals. These are demonstration records; production access must be enforced by the server.</span></div><Badge tone="warning">Preview data</Badge></div>
  <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search assigned students" placeholder="Search student, ID, course or section…" value={query} onChange={e=>setQuery(e.target.value)}/></div><SelectControl options={["All assigned students","Active"]} value={filter} onChange={setFilter}/><Action variant="secondary" icon="download" onClick={()=>downloadFile("my-assigned-students.csv",[headers,...visible].map(row=>row.join(",")).join("\n"))}>Export CSV</Action></div>
  <div className="card directory-card"><DataTable headers={headers} rows={visible} onRow={row=>notify(row[1]+" · "+row[0]+" opened in read-only preview mode.")}/>{visible.length===0&&<StateBlock icon="users" title="No assigned students found" detail="No active student enrolments match your assigned courses, sections and search."/ >}</div>
  <div className="security-note"><Icon name="alert"/><div><strong>Production access control</strong><span>The course/section restriction here is frontend demo logic. The backend must independently verify the signed-in instructor’s active assignment and each student’s active enrolment before returning student records.</span></div></div>
 </>;
}

function LiveFeaturePlaceholder({ page, role }: { page: string; role: Role }) {
 const descriptions: Record<string, string> = {
  "Academic Periods": "Create and manage the institution's academic periods before attaching courses and batches.",
  Programmes: "Programme configuration will be connected to the existing academic catalogue.",
  Courses: "Create the Academy's real courses here. Course records will drive batches, instructor assignments and student enrolment.",
  Sections: "Section and batch structure will be connected to the existing training-batch model.",
  "Training Batches": "Create course batches and assign their training shifts before enrolling students.",
  "Instructor Assignments": "Assign instructors to the appropriate course batches with the existing lead and supporting roles.",
  Timetable: "Publish batch timetables to generate the class sessions used by attendance.",
  Enrolments: "Enrol approved students into active course batches and preserve their enrolment history.",
  "Class Sessions": "Sessions will be generated from published timetables and managed through the existing session workflow.",
  "Attendance Management": "Attendance records will appear after live class sessions are scheduled and opened.",
  "Device Management": "Device registration and management will be connected to the existing device workflow.",
  "Reports & Analytics": "Reports will use verified attendance, enrolment and academic records.",
  Reports: "Teaching and attendance reports will appear when your assigned sessions contain live records.",
  "Awards & Certificates": "Certificate issuance will use course completion and the Academy's configured award criteria.",
  "Audit Logs": "Institutional actions will appear here from the append-only audit history.",
  "Institution QR Poster": "The official attendance QR will be connected to the institution's live QR-token workflow.",
  Notifications: "Account, academic and attendance notifications will appear here when live events are generated.",
  "Training Shifts": "Configure the Academy's existing Morning, Afternoon and Evening shifts.",
  "Institution Settings": "Institution-wide settings will use the existing organisation and security configuration.",
  Settings: "Personal and account preferences are available from My Profile. Institution settings remain role-restricted.",
 };
 const detail = descriptions[page] || "This section will be connected to the existing OnTells Academy records in the next workflow stage.";
 return <>
  <div className="hero-row"><div><span className="page-title">{page}</span><span className="page-subtitle">{role} workspace · Existing OnTells Academy architecture.</span></div></div>
  <div className="card directory-card"><StateBlock icon="book" title={page+" is ready for live integration"} detail={detail}/></div>
  <div className="security-note"><Icon name="shield"/><div><strong>Existing workflow preserved</strong><span>This page is intentionally not showing demonstration records to a real account. Its existing navigation and data model are retained while the live database connection is completed.</span></div></div>
 </>;
}

function StudentLiveWorkspacePage({ page }: { page: string }) {
 const copy: Record<string, [string, string, string]> = {
  "My Digital ID": ["Digital ID is being connected", "Your student account is approved. Your official student identity card will appear here once the live ID-card record is connected.", "id"],
  "Check In": ["No active attendance session", "Check-in becomes available when an authorised class or institution attendance session is open.", "scan"],
  "My Courses": ["No courses assigned yet", "Your approved course selections will appear here after the Academy creates the relevant course batches and enrolment records.", "book"],
  "My Timetable": ["No timetable published yet", "Your personal timetable will appear here when your course batch has a published schedule.", "calendar"],
  "Daily Attendance": ["No attendance records yet", "Your daily attendance summary will appear here after your first verified attendance session.", "calendar"],
  "Session History": ["No session history yet", "Attendance for your assigned course sessions will appear here after sessions are scheduled and attendance is recorded.", "clock"],
  "Notifications": ["No new notifications", "Important account, course and attendance updates will appear here.", "bell"],
  "Awards & Certificates": ["No certificates available yet", "Certificates will appear here when you complete a course and meet its award criteria.", "award"],
  "My Devices": ["No registered devices", "Your recognised devices will appear here when device registration is connected.", "id"],
  "My Profile": ["Profile details are being connected", "Your verified account details are stored securely. Profile editing will be enabled in a later integration step.", "person"],
 };
 const [title, detail, icon] = copy[page] ?? ["Section not available yet", "This student feature will appear when its live academic records are connected.", "info"];
 return <>
  <div className="hero-row"><div><span className="page-title">{page}</span><span className="page-subtitle">Your personal OnTells Academy workspace.</span></div></div>
  <div className="card directory-card"><StateBlock icon={icon as IconName} title={title} detail={detail}/></div>
  <div className="security-note"><Icon name="shield"/><div><strong>Private student workspace</strong><span>Only records belonging to your signed-in student account will be displayed here. Sample student records are not used.</span></div></div>
 </>;
}

type ApprovalRecord = StudentRegistration;

function StudentApprovalsPage({ role, notify }: { role: Role; notify: (t: string) => void }) {
 const [apps, setApps] = useState<ApprovalRecord[]>([]);
 const [query, setQuery] = useState("");
 const [loading, setLoading] = useState(true);
 const [busyId, setBusyId] = useState<string | null>(null);
 const [loadError, setLoadError] = useState("");

 const refresh = async () => {
  setLoading(true);
  setLoadError("");
  try {
   const { data: { session }, error: sessionError } = await getSupabaseClient().auth.getSession();
   if (sessionError) throw sessionError;
   if (!session?.access_token) throw new Error("Your session has expired. Sign in again.");
   const result = await listStudentRegistrations({ accessToken: session.access_token, page: 1, limit: 50 });
   setApps(result.data);
  } catch (cause) {
   setLoadError(cause instanceof Error ? cause.message : "Unable to load student applications.");
  } finally {
   setLoading(false);
  }
 };

 useEffect(() => { void refresh(); }, []);

 const visible = apps.filter((app) =>
  [app.full_name, app.email, app.programme ?? "", ...(app.courses ?? [])]
   .join(" ").toLowerCase().includes(query.toLowerCase())
 );

 const decide = async (item: ApprovalRecord, decision: "approved" | "rejected") => {
  let rejectionReason: string | undefined;
  if (decision === "rejected") {
   const reason = window.prompt("Enter the reason for rejecting this registration (at least 10 characters):");
   if (!reason?.trim()) { notify("Rejection cancelled. A reason is required."); return; }
   if (reason.trim().length < 10 || reason.trim().length > 500) { notify("The rejection reason must be between 10 and 500 characters."); return; }
   rejectionReason = reason.trim();
  }
  setBusyId(item.profile_id);
  try {
   const { data: { session }, error: sessionError } = await getSupabaseClient().auth.getSession();
   if (sessionError) throw sessionError;
   if (!session?.access_token) throw new Error("Your session has expired. Sign in again.");
   const result = await reviewStudentRegistration({
    accessToken: session.access_token,
    studentProfileId: item.profile_id,
    decision,
    rejectionReason,
   });
   notify(decision === "approved"
    ? `${item.full_name} approved. Student ID: ${result.student_id ?? "generated"}.`
    : `${item.full_name}'s registration was rejected.`);
   await refresh();
  } catch (cause) {
   notify(cause instanceof Error ? cause.message : "Unable to complete the registration review.");
  } finally {
   setBusyId(null);
  }
 };

 if (role !== "Admin" && role !== "Super Admin") return <StateBlock icon="shield" title="Access restricted" detail="Only Admin and Super Admin accounts can review student registrations."/>;
 return <>
  <div className="hero-row">
   <div><span className="page-title">Student approvals</span><span className="page-subtitle">Review submitted student applications from the live nTells Academy database.</span></div>
   <Badge tone="warning">{apps.length} awaiting review</Badge>
  </div>
  <div className="status-banner"><Icon name="shield"/><div><strong>Institutional approval</strong><span>Review permissions and student ID generation are enforced by the Supabase approval function.</span></div><Badge tone="success">{role}</Badge></div>
  <div className="toolbar card">
   <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search applications" placeholder="Search name, email, programme or course…" value={query} onChange={e => setQuery(e.target.value)}/></div>
   <Action variant="secondary" icon="arrow" onClick={() => void refresh()} disabled={loading}>Refresh</Action>
   <Action variant="secondary" icon="download" onClick={() => downloadFile("student-applications.csv",[["Profile ID","Name","Email","Programme","Courses","Status"],...visible.map(a=>[a.profile_id,a.full_name,a.email,a.programme ?? "",(a.courses ?? []).join("; "),a.approval_status])].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(",")).join("\n"))}>Export CSV</Action>
  </div>
  {loadError && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{loadError}<button type="button" onClick={() => void refresh()}>Try again</button></div>}
  {loading ? <div className="card"><StateBlock icon="clock" title="Loading applications" detail="Retrieving the live review queue."/></div> :
   <div className="approval-list">{visible.map(app => <div className="card approval-card" key={app.registration_id ?? app.profile_id}>
    <div className="approval-card__main"><div className="avatar avatar--blue">{app.full_name.split(" ").map(n => n[0]).join("").slice(0,2)}</div><div className="approval-card__identity"><strong>{app.full_name}</strong><span>{app.email}</span><small>Submitted {app.registered_at ? new Date(app.registered_at).toLocaleString() : "date unavailable"}</small></div><Badge tone="warning">{app.approval_status === "review_required" ? "Needs information" : "Pending"}</Badge></div>
    <div className="approval-card__details"><span><small>Programme</small><strong>{app.programme || "Not supplied"}</strong></span><span><small>Selected courses</small><strong>{(app.courses ?? []).join(", ") || "Not supplied"}</strong></span></div>
    {app.approval_status !== "review_required" && <div className="approval-card__actions"><Action variant="secondary" disabled={busyId === app.profile_id} onClick={() => void decide(app,"rejected")}>Reject</Action><Action icon="check" disabled={busyId === app.profile_id} onClick={() => void decide(app,"approved")}>{busyId === app.profile_id ? "Processing…" : "Approve & generate ID"}</Action></div>}
    {app.approval_status === "review_required" && <div className="security-note"><Icon name="alert"/><div><strong>Registration needs more information</strong><span>The student must complete their phone, programme and course details before approval.</span></div></div>}
   </div>)}</div>}
  {!loading && !loadError && visible.length === 0 && <div className="card"><StateBlock icon="search" title="No pending applications" detail="New student registrations will appear here when submitted."/></div>}
 </>;
}

type TimetableEntry={id:string;course:string;section:string;instructor:string;day:string;start:string;end:string;room:string;status:"Published"|"Rejected";scheduleType?:"Weekly"|"One-time";effectiveStartDate?:string;effectiveEndDate?:string;occurrenceDate?:string};
const demoInstructorName="Dr. Maya Chen";
const demoInstructorAssignments=[{course:"CSC-201 · Computer Studies",section:"Section A"},{course:"MAT-203 · Applied Mathematics",section:"Section A"}];
const seedTimetable:TimetableEntry[]=[
 {id:"TT-001",course:"CSC-201 · Computer Studies",section:"Section A",instructor:"Dr. Maya Chen",day:"Monday",start:"09:00",end:"10:30",room:"Lab 2",status:"Published"},
 {id:"TT-002",course:"BUS-105 · Business Fundamentals",section:"Section A",instructor:"James Okafor",day:"Monday",start:"11:00",end:"12:30",room:"Room 04",status:"Published"},
 {id:"TT-003",course:"DES-110 · Design Principles",section:"Section A",instructor:"Amara Bello",day:"Tuesday",start:"10:00",end:"11:30",room:"Studio 1",status:"Published"},
 {id:"TT-004",course:"CSC-201 · Computer Studies",section:"Section B",instructor:"Samuel Reed",day:"Wednesday",start:"13:00",end:"14:30",room:"Lab 2",status:"Published"},
 {id:"TT-005",course:"MAT-203 · Applied Mathematics",section:"Section A",instructor:"Dr. Maya Chen",day:"Thursday",start:"09:00",end:"10:30",room:"Room 06",status:"Published"}
];
const demoStudentEnrolments:Record<string,{courseCode:string;section:string}[]> = {
 "ONT-26-001":[{courseCode:"CSC-201",section:"Section A"},{courseCode:"BUS-105",section:"Section A"},{courseCode:"DES-110",section:"Section A"},{courseCode:"MAT-203",section:"Section A"}],
 "ONT-26-002":[{courseCode:"BUS-105",section:"Section A"}],
 "ONT-26-003":[{courseCode:"DES-110",section:"Section A"}],
 "ONT-26-004":[{courseCode:"CSC-201",section:"Section A"}],
 "ONT-26-005":[{courseCode:"BUS-105",section:"Section A"}]
};
function TimetablePage({role,notify,entries,setEntries}:{role:Role;notify:(t:string)=>void;entries:TimetableEntry[];setEntries:(value:TimetableEntry[]|((prev:TimetableEntry[])=>TimetableEntry[]))=>void}){
 const [showForm,setShowForm]=useState(false);const [day,setDay]=useState("All days");
 const [course,setCourse]=useState("CSC-201 · Computer Studies");const [section,setSection]=useState("Section A");const [date,setDate]=useState("Monday");const [start,setStart]=useState("09:00");const [end,setEnd]=useState("10:30");const [room,setRoom]=useState("Lab 2");const [assignedInstructor,setAssignedInstructor]=useState("Dr. Maya Chen");const [scheduleType,setScheduleType]=useState<"Weekly"|"One-time">("Weekly");const [effectiveStartDate,setEffectiveStartDate]=useState(localDateKey(new Date()));const [effectiveEndDate,setEffectiveEndDate]=useState("");const [occurrenceDate,setOccurrenceDate]=useState(localDateKey(new Date()));
 const instructor=role==="Instructor"; const student=role==="Student";
 const instructorAssignments=demoInstructorAssignments;
 const instructorCourses=[...new Set(instructorAssignments.map(a=>a.course))];
 const availableSections=instructor?instructorAssignments.filter(a=>a.course===course).map(a=>a.section):course.startsWith("CSC-201")||course.startsWith("MAT-203")?["Section A","Section B"]:["Section A"];
 // Amelia Kim is the active sample student. Production enrolments will come from
 // the authenticated student's server-authorised enrolment records.
 const studentId="ONT-26-001";
 const enrolments=student?(demoStudentEnrolments[studentId]||[]):[];
 const visible=entries.filter(e=>{
  if(e.status!=="Published")return false;
  if(instructor&&(e.instructor!=="Dr. Maya Chen"||!instructorAssignments.some(a=>a.course===e.course&&a.section===e.section)))return false;
  if(student){
   const courseCode=e.course.split(" · ")[0].trim();
   if(!enrolments.some(enrolment=>enrolment.courseCode===courseCode&&enrolment.section===e.section))return false;
  }
  return day==="All days"||e.day===day;
 });
 const create=()=>{
  if(instructor&&!instructorAssignments.some(a=>a.course===course&&a.section===section)){notify("Access denied. You can only publish timetable entries for your assigned courses and sections.");return;}
  if(start>=end){notify("End time must be later than start time.");return;}
  const scheduledDay=scheduleType==="One-time"?new Date(occurrenceDate+"T12:00:00").toLocaleDateString("en-US",{weekday:"long"}):date;
  const selectedInstructor=instructor?demoInstructorName:assignedInstructor;
  // Overlapping classes are allowed. An instructor may be assigned to multiple
  // course/section sessions at the same time; each occurrence remains independent.
  if(scheduleType==="Weekly"&&effectiveEndDate&&effectiveEndDate<effectiveStartDate){notify("The timetable end date must be after its start date.");return;}
  const item:TimetableEntry={id:"TT-"+String(entries.length+1).padStart(3,"0"),course,section,instructor:selectedInstructor,day:scheduledDay,start,end,room,status:"Published",scheduleType,effectiveStartDate:scheduleType==="Weekly"?effectiveStartDate:undefined,effectiveEndDate:scheduleType==="Weekly"?(effectiveEndDate||undefined):undefined,occurrenceDate:scheduleType==="One-time"?occurrenceDate:undefined};
  setEntries(v=>[...v,item]);setShowForm(false);
  notify("Timetable published immediately in this local preview. Backend persistence and server-side conflict checks are not connected.");
 };
 return <div className="timetable-page"><div className="print-only timetable-print-heading"><strong>NTrack</strong><span>Personal class timetable · {studentId}</span></div><div className="hero-row"><div><span className="page-title">{student||instructor?"My timetable":"Timetable management"}</span><span className="page-subtitle">{student?"Your published classes for courses and sections you are enrolled in.":"Create and publish timetable entries directly for your assigned courses and sections."}</span></div><div className="hero-actions">{student&&visible.length>0&&<Action variant="secondary" icon="download" onClick={()=>window.print()}>Download PDF</Action>}{!student&&<Action icon="plus" onClick={()=>setShowForm(true)}>Create timetable</Action>}</div></div>
 {!student&&<div className="status-banner"><Icon name="calendar"/><div><strong>{instructor?"Instructor self-service publishing":"Admin timetable management"}</strong><span>{instructor?"Instructors can create and publish their own assigned-course timetables without waiting for Admin approval.":"Admins can create and publish timetables directly. Admin oversight is not a publication gate."} Published entries are shared with enrolled students.</span></div><Badge tone="success">{instructor?"Self-service":"Admin control"}</Badge></div>}{student&&<div className="status-banner"><Icon name="calendar"/><div><strong>Your published timetable</strong><span>Only published entries matching your enrolled courses and sections are shown.</span></div><Badge tone="success">Student view</Badge></div>}
 <div className="toolbar card"><SelectControl label="Day" options={["All days","Monday","Tuesday","Wednesday","Thursday","Friday"]} value={day} onChange={setDay}/><Badge tone="success">{entries.filter(e=>e.status==="Published").length} published</Badge></div>
 <div className="timetable-list">{["Monday","Tuesday","Wednesday","Thursday","Friday"].filter(d=>day==="All days"||day===d).map(d=><section className="card timetable-day" key={d}><div className="timetable-day__head"><strong>{d}</strong><span>{visible.filter(e=>e.day===d).length} classes</span></div>{visible.filter(e=>e.day===d).sort((a,b)=>a.start.localeCompare(b.start)).map(e=><div className="timetable-entry" key={e.id}><div className="timetable-entry__time"><strong>{e.start}</strong><span>{e.end}</span></div><div className="timetable-entry__body"><strong>{e.course}</strong><span>{e.section} · {e.instructor}</span><small>{(e.scheduleType||"Weekly")==="One-time"?"One-time · "+e.occurrenceDate:"Weekly recurring"+(e.effectiveEndDate?" · Until "+e.effectiveEndDate:"")} · {e.room}</small></div><Badge tone={e.status==="Published"?"success":"danger"}>{e.status}</Badge></div>)}{visible.filter(e=>e.day===d).length===0&&<StateBlock icon="calendar" title="No classes scheduled" detail="No timetable entries for this day in the current view."/>}</section>)}</div>
 <div className="security-note"><Icon name="alert"/><div><strong>Publication and independent sessions</strong><span>Overlapping timetable entries are allowed. Each class session is tied to its own course, section, instructor and scheduled occurrence, and instructors choose which active session they are taking attendance for. Production must enforce assignments and session access on the server.</span></div></div>
 {showForm&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Create timetable entry</span><span>{instructor?"Your entry is published immediately for your assigned teaching scope.":"Your entry is published immediately in this local preview."}</span></div><div className="icon-action" role="button" tabIndex={0} onClick={()=>setShowForm(false)}><Icon name="close"/></div></div>
 <label className="field"><span>Course</span><select className="field__control" value={course} onChange={e=>{setCourse(e.target.value);setSection("Section A");}}>{(instructor?instructorCourses:["CSC-201 · Computer Studies","BUS-105 · Business Fundamentals","DES-110 · Design Principles","MAT-203 · Applied Mathematics"]).map(c=><option key={c}>{c}</option>)}</select></label>
 <label className="field"><span>Section</span><select className="field__control" value={section} onChange={e=>setSection(e.target.value)}>{(instructor?availableSections:["Section A","Section B"]).map(v=><option key={v}>{v}</option>)}</select></label>
 {!instructor&&<label className="field"><span>Instructor / timetable owner</span><select className="field__control" value={assignedInstructor} onChange={e=>setAssignedInstructor(e.target.value)}>{["Dr. Maya Chen","James Okafor","Amara Bello","Samuel Reed","Admin (self-managed)"].map(v=><option key={v}>{v}</option>)}</select></label>}
 <label className="field"><span>Schedule type</span><select className="field__control" value={scheduleType} onChange={e=>setScheduleType(e.target.value as "Weekly"|"One-time")}><option value="Weekly">Recurring weekly</option><option value="One-time">One-time class / examination</option></select></label>{scheduleType==="Weekly"?<><label className="field"><span>Day of week</span><select className="field__control" value={date} onChange={e=>setDate(e.target.value)}>{["Monday","Tuesday","Wednesday","Thursday","Friday"].map(d=><option key={d}>{d}</option>)}</select></label><div className="timetable-form-grid"><label className="field"><span>Effective from</span><input className="field__control" type="date" value={effectiveStartDate} onChange={e=>setEffectiveStartDate(e.target.value)}/></label><label className="field"><span>Effective until (optional)</span><input className="field__control" type="date" value={effectiveEndDate} min={effectiveStartDate} onChange={e=>setEffectiveEndDate(e.target.value)}/></label></div></>:<label className="field"><span>Class / examination date</span><input className="field__control" type="date" value={occurrenceDate} onChange={e=>setOccurrenceDate(e.target.value)}/></label>}
 <div className="timetable-form-grid"><label className="field"><span>Start time</span><input className="field__control" type="time" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="field"><span>End time</span><input className="field__control" type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
 <Field label="Room" value={room} onChange={setRoom} placeholder="e.g. Lab 2"/><div className="modal__actions"><Action variant="secondary" onClick={()=>setShowForm(false)}>Cancel</Action><Action onClick={create}>Publish timetable</Action></div></div></div>}
 </div>;
}

type SessionStatus = "Scheduled" | "Open" | "In progress" | "Closing" | "Finalised" | "Cancelled";
type DemoSession = { id:string; course:string; section:string; instructor:string; schedule:string; enrolled:number; checkedIn:number; status:SessionStatus; absent:number; dateKey?:string; timetableEntryId?:string; startTime?:string; endTime?:string; autoManaged?:boolean; manualOverride?:boolean };
function localDateKey(date:Date){return date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0")+"-"+String(date.getDate()).padStart(2,"0");}
function timetableSessionStatus(start:string,end:string,now:Date,checkedIn:number):SessionStatus{
  const [sh,sm]=start.split(":").map(Number),[eh,em]=end.split(":").map(Number);
  const startAt=new Date(now.getFullYear(),now.getMonth(),now.getDate(),sh,sm);
  const endAt=new Date(now.getFullYear(),now.getMonth(),now.getDate(),eh,em);
  if(now<startAt)return "Scheduled";
  if(now<endAt)return checkedIn>0?"In progress":"Open";
  if(now.getTime()<endAt.getTime()+15*60*1000)return "Closing";
  return "Finalised";
}
function enrolledDemoIds(session:DemoSession){const code=session.course.split(" · ")[0].trim();return Object.entries(demoStudentEnrolments).filter(([,items])=>items.some(item=>item.courseCode===code&&item.section===session.section)).map(([id])=>id);}
function buildTodaySessions(entries:TimetableEntry[],previous:DemoSession[],now=new Date()):DemoSession[]{
  const today=localDateKey(now),day=now.toLocaleDateString("en-US",{weekday:"long"});
  const existing=new Map(previous.filter(s=>s.timetableEntryId&&s.dateKey).map(s=>[s.timetableEntryId+"::"+s.dateKey!,s]));
  const todaysEntries=entries.filter(entry=>{
    if(entry.status!=="Published")return false;
    const type=entry.scheduleType||"Weekly";
    if(type==="One-time")return entry.occurrenceDate===today;
    if(entry.day!==day)return false;
    if(entry.effectiveStartDate&&today<entry.effectiveStartDate)return false;
    if(entry.effectiveEndDate&&today>entry.effectiveEndDate)return false;
    return true;
  });
  const generated=todaysEntries.map(entry=>{
    const old=existing.get(entry.id+"::"+today);
    const enrolled=Object.values(demoStudentEnrolments).filter(items=>items.some(item=>item.courseCode===entry.course.split(" · ")[0].trim()&&item.section===entry.section)).length;
    const automaticStatus=timetableSessionStatus(entry.start,entry.end,now,old?.checkedIn||0);
    const status=old?.manualOverride&&automaticStatus!=="Closing"&&automaticStatus!=="Finalised"?old.status:automaticStatus;
    const id="SES-"+today.replaceAll("-","")+"-"+entry.id;
    return {id,course:entry.course,section:entry.section,instructor:entry.instructor,schedule:`${entry.scheduleType==="One-time"?"One-time":"Weekly"} · ${entry.start}–${entry.end} · ${entry.room}`,enrolled,checkedIn:old?.checkedIn||0,status,absent:status==="Finalised"?Math.max(0,enrolled-(old?.checkedIn||0)):0,dateKey:today,timetableEntryId:entry.id,startTime:entry.start,endTime:entry.end,autoManaged:true,manualOverride:old?.manualOverride||false} as DemoSession;
  });
  const nonTimetable=previous.filter(s=>!s.timetableEntryId);
  const historical=previous.filter(s=>s.timetableEntryId&&s.dateKey!==today);
  return [...generated,...nonTimetable,...historical];
}
const initialSessions:DemoSession[]=buildTodaySessions(seedTimetable,[],new Date()).map(session=>({...session,status:"Scheduled" as SessionStatus}));
function ClassSessionsPage({ role, notify, sessions, setSessions, setRecords }: { role:Role; notify:(text:string)=>void; sessions:DemoSession[]; setSessions:(value:DemoSession[]|((prev:DemoSession[])=>DemoSession[]))=>void; setRecords:(value:AttendanceRecord[]|((prev:AttendanceRecord[])=>AttendanceRecord[]))=>void }) {
   const isInstructor=role==="Instructor";
   const visibleSessions=isInstructor?sessions.filter(s=>s.instructor===demoInstructorName&&demoInstructorAssignments.some(a=>a.course===s.course&&a.section===s.section)):sessions;
   const [selected,setSelected]=useState("");
   const current=visibleSessions.find(s=>s.id===selected) ?? visibleSessions[0] ?? {id:"No session",course:"No class session",section:"—",instructor:"—",schedule:"No session is currently available for your assigned courses",enrolled:0,checkedIn:0,status:"Scheduled" as SessionStatus,absent:0};
   const update=(id:string,status:SessionStatus)=>{
     const target=visibleSessions.find(session=>session.id===id);
     if(!target){notify("This session is not available in your assigned course list.");return;}
     if(isInstructor&&target.instructor!==demoInstructorName){notify("Access denied. Instructors can only manage their own assigned sessions.");return;}
     const eligibleIds=enrolledDemoIds(target);
     setSessions(prev=>prev.map(session=>session.id===id?{...session,status,manualOverride:session.autoManaged?true:session.manualOverride,absent:status==="Finalised"?Math.max(0,session.enrolled-session.checkedIn):session.absent}:session));
     if(status==="Finalised")setRecords(prev=>prev.map(record=>eligibleIds.includes(record.id)&&record.status==="Pending"?{...record,status:"Absent"}:record));
     if(status==="Finalised")notify("Session finalised in this demo. Only pending students enrolled in this course and section were marked Absent.");
     else notify(`Session status changed to ${status} in this local preview.`);
   };
   const next:Partial<Record<SessionStatus,SessionStatus>>={Scheduled:"Open",Open:"In progress","In progress":"Closing",Closing:"Finalised"};
   return <><div className="hero-row"><div><span className="page-title">Class sessions</span><span className="page-subtitle">Monitor, close and finalise attendance sessions generated from the published timetable.</span></div></div>
     <div className="status-banner"><Icon name="shield"/><div><strong>Timetable is the source of scheduled sessions</strong><span>Weekly and one-time timetable entries generate separate class sessions automatically. Create or change schedules in Timetable; this page is for monitoring attendance. {isInstructor?"You can only manage sessions for your own assigned courses and sections.":"Admins can manage sessions across the institution."}</span></div><Badge tone="success">{role} access</Badge></div>
     <div className="session-management-grid"><div className="card directory-card"><SectionTitle title="Scheduled sessions" subtitle="Select a session to view attendance and available actions."/>
     {visibleSessions.length?visibleSessions.map(session=><button type="button" className={`session-manage-row ${current.id===session.id?"selected":""}`} key={session.id} onClick={()=>setSelected(session.id)}><span className="session-manage-copy"><strong>{session.course}</strong><span>{session.section} · {session.schedule}</span><small>{session.id} · {session.instructor}</small></span><Badge tone={toneFor(session.status)}>{session.status}</Badge></button>):<div className="empty-state">No sessions are currently listed for your assigned courses. Check your published timetable.</div>}</div>
     <div className="card session-detail-card"><SectionTitle title="Session details" subtitle={current.id}/><div className="session-detail-course"><strong>{current.course}</strong><span>{current.section} · {current.schedule}</span><Badge tone={toneFor(current.status)}>{current.status}</Badge></div>
       <div className="session-detail-stats"><div><strong>{current.enrolled}</strong><span>Enrolled</span></div><div><strong>{current.checkedIn}</strong><span>Checked in</span></div><div><strong>{current.status==="Finalised"?current.absent:"—"}</strong><span>Absent</span></div></div>
       <div className="lifecycle-track">{(["Scheduled","Open","In progress","Closing","Finalised"] as SessionStatus[]).map((step,i)=><div className={`lifecycle-step ${(["Scheduled","Open","In progress","Closing","Finalised"].indexOf(current.status)>=i && current.status!=="Cancelled")?"done":""}`} key={step}><i/><span>{step}</span></div>)}</div>
       {current.status==="Cancelled"?<div className="form-message info">This session is cancelled. It will not generate attendance or absence records.</div>:current.status==="Finalised"?<div className="form-message success">Finalised. Check-in is disabled. {current.absent} absent record(s) calculated in this preview.</div>:current.id==="No session"?<div className="form-message info">There is no session to manage yet.</div>:<div className="session-actions"><Action disabled={!next[current.status]||(isInstructor&&current.status==="Scheduled")} onClick={()=>update(current.id,next[current.status]!)}>{current.status==="Scheduled"?"Opens automatically at start time":current.status==="Open"?"Start class":current.status==="In progress"?"Begin closing":"Finalise session"}</Action>{role==="Super Admin"&&<Action variant="secondary" onClick={()=>update(current.id,"Finalised")}>Override & finalise</Action>}{(role==="Admin"||role==="Super Admin")&&<Action variant="secondary" onClick={()=>update(current.id,"Cancelled")}>Cancel session</Action>}</div>}
       <div className="data-note"><Icon name="alert" size={15}/> Attendance sessions are generated from timetable occurrences. Admins can cancel sessions; instructors cannot open a session before its scheduled time.</div>
     </div></div>
   </>;
 }

function AttendanceHistoryPage({role,sessions,notify}:{role:Role;sessions:DemoSession[];notify:(text:string)=>void}) {
  const assignments=demoInstructorAssignments;
  const [status,setStatus]=useState("All statuses");
  const [query,setQuery]=useState("");
  const visible=sessions.filter(session=>(role!=="Instructor"||(session.instructor===demoInstructorName&&assignments.some(a=>a.course===session.course&&a.section===session.section)))&&(status==="All statuses"||session.status===status)&&[session.id,session.course,session.section,session.instructor,session.schedule].join(" ").toLowerCase().includes(query.toLowerCase()));
  const completed=visible.filter(session=>session.status==="Finalised");
  const exportCsv=()=>{
    const rows=[["Session ID","Course","Section","Instructor","Schedule","Enrolled","Checked in","Absent","Status"],...visible.map(s=>[s.id,s.course,s.section,s.instructor,s.schedule,s.enrolled,s.checkedIn,s.absent,s.status])];
    downloadFile("attendance-session-history.csv",rows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(",")).join("\n"));
  };
  return <div className="attendance-page">
    <div className="hero-row"><div><span className="page-title">Attendance history</span><span className="page-subtitle">{role==="Instructor"?"Review sessions for your assigned courses and sections.":"Review institution class-session attendance history."}</span></div><Action variant="secondary" icon="download" onClick={exportCsv}>Export history</Action></div>
    <div className="data-note">This preview stores attendance status records separately from session history. The table below reports session-level totals; individual student attendance by historical session requires backend session-linked records.</div>
    <div className="kpi-grid"><Kpi label="Sessions shown" value={String(visible.length)} change="Matching filters" icon="calendar" tone="blue"/><Kpi label="Finalised" value={String(completed.length)} change="Completed sessions" icon="check" tone="green"/><Kpi label="Students enrolled" value={String(visible.reduce((sum,s)=>sum+s.enrolled,0))} change="Across listed sessions" icon="users" tone="blue"/><Kpi label="Check-ins" value={String(visible.reduce((sum,s)=>sum+s.checkedIn,0))} change="Recorded session totals" icon="clock" tone="amber"/></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search attendance history" placeholder="Search course, section or session…" value={query} onChange={e=>setQuery(e.target.value)}/></div><SelectControl label="Session status" options={["All statuses","Scheduled","Open","In progress","Closing","Finalised"]} value={status} onChange={setStatus}/></div>
    <div className="card directory-card"><SectionTitle title="Session history" subtitle="Session dates, enrolment totals, check-ins and finalisation status."/><DataTable headers={["Session","Course","Section","Date / time","Enrolled","Checked in","Absent","Status"]} rows={visible.map(s=>[s.id,s.course,s.section,s.schedule,String(s.enrolled),String(s.checkedIn),String(s.absent),s.status])}/>{visible.length===0&&<StateBlock icon="calendar" title="No matching sessions" detail="Try another search or status filter."/>}</div>
  </div>;
}

type AttendanceAuditEntry = { timestamp:string; actor:string; action:string; student:string; before:string; after:string; reason:string; category?:string };
function AttendancePage({ role, page, openScanner, notify, auditEntries, setAuditEntries, records, setRecords, sessions, setSessions }: { role: Role; page: string; openScanner:(sessionId:string)=>void; notify:(text:string)=>void; auditEntries:AttendanceAuditEntry[]; setAuditEntries:(value:AttendanceAuditEntry[] | ((prev:AttendanceAuditEntry[])=>AttendanceAuditEntry[]))=>void; records:AttendanceRecord[]; setRecords:(value:AttendanceRecord[]|((prev:AttendanceRecord[])=>AttendanceRecord[]))=>void; sessions:DemoSession[]; setSessions:(value:DemoSession[]|((prev:DemoSession[])=>DemoSession[]))=>void }) {
  const instructorAssignments=demoInstructorAssignments;
  const isInstructor=role==="Instructor";
  const eligibleSessions=sessions.filter(s=>(s.status==="Open"||s.status==="In progress")&&(!isInstructor||(s.instructor===demoInstructorName&&instructorAssignments.some(a=>a.course===s.course&&a.section===s.section))));
  const [selectedSessionId,setSelectedSessionId]=useState("");
  const activeSession=eligibleSessions.find(s=>s.id===selectedSessionId);
  const sessionState=activeSession?.status ?? "Select a session";
  const eligibleStudentIds=activeSession?enrolledDemoIds(activeSession):[];
  const visibleRecords=activeSession?records.filter(record=>eligibleStudentIds.includes(record.id)&&(record.sessionId===activeSession.id||(!record.sessionId&&activeSession.course.startsWith("CSC-201")))):[];
  const [editing,setEditing]=useState<(typeof attendanceStudents)[number] | null>(null);
  const [nextStatus,setNextStatus]=useState("Present");
  const [reason,setReason]=useState("");
  const [showAudit,setShowAudit]=useState(false);
  const [manualQuery,setManualQuery]=useState("");
  const studentSession=sessions.find(s=>(s.status==="Open"||s.status==="In progress")&&(demoStudentEnrolments["ONT-26-001"]||[]).some(enrolment=>enrolment.courseCode===s.course.split(" · ")[0].trim()&&enrolment.section===s.section));
  const studentRecord=records.find(r=>r.id==="ONT-26-001");
  const studentCheckIn=(sessionId:string)=>{
    const timestamp=new Date();const time=timestamp.toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
    setSessions(prev=>prev.map(session=>session.id===sessionId?{...session,checkedIn:session.checkedIn+1,status:"In progress"}:session));
    setRecords(prev=>prev.some(record=>record.id==="ONT-26-001")?prev.map(record=>record.id==="ONT-26-001"?{...record,status:"Present",time,method:"Student self check-in"}:record):[...prev,{id:"ONT-26-001",name:"Amelia Kim",status:"Present",time,method:"Student self check-in"}]);
    setAuditEntries(prev=>[{timestamp:timestamp.toLocaleString(),actor:"Amelia Kim",action:"Student self check-in",student:"Amelia Kim · ONT-26-001",before:studentRecord?.status||"No record",after:"Present",reason:"Authenticated student checked in to an open timetable session."},...prev]);
    notify("Check-in accepted for Amelia Kim.");
  };
  if(role==="Student" && page==="Check In") return <CheckInPage onCheckIn={studentCheckIn} activeSession={studentSession} existingRecord={studentRecord}/>;
  if(role==="Student") return <StudentHistory page={page}/>;
  if(page==="QR Attendance Scanner") {
    const instructorAssignments=demoInstructorAssignments;
    const scanSessions=eligibleSessions;
    return <div className="attendance-page"><div className="hero-row"><div><span className="page-title">QR attendance scanner</span><span className="page-subtitle">Select the exact open class session before scanning a student ID.</span></div><Badge tone={scanSessions.length?"success":"warning"}>{scanSessions.length?"Session available":"No open session"}</Badge></div><div className="card directory-card"><SectionTitle title="Choose class session" subtitle="The scan will only apply to the selected session."/><label className="field"><span>Open session</span><select className="field__control" value={selectedSessionId} onChange={e=>setSelectedSessionId(e.target.value)}><option value="">Select a session</option>{scanSessions.map(session=><option key={session.id} value={session.id}>{session.course} · {session.section} · {session.instructor} · {session.schedule}</option>)}</select></label></div><div className="card scanner-entry-card"><div className="scanner-entry-icon"><Icon name="scan" size={42}/></div><div><h3>Student ID scanner</h3><p>{scanSessions.find(s=>s.id===selectedSessionId)?scanSessions.find(s=>s.id===selectedSessionId)!.course+" · "+scanSessions.find(s=>s.id===selectedSessionId)!.section:"Choose a session above before starting the scanner."}</p><small>Camera access requires browser permission. If QR detection is unsupported, you can enter the student ID manually for this preview.</small></div><Action icon="scan" onClick={()=>openScanner(selectedSessionId)} disabled={!selectedSessionId||!scanSessions.some(s=>s.id===selectedSessionId)}>Start scanner</Action></div><div className="data-note"><Icon name="shield" size={15}/> Preview limitation: this demo recognises sample student IDs. Production must validate a signed, revocable QR token, student enrolment, device/session eligibility and duplicate attendance on the server.</div></div>;
  }
  const beginEdit=(record:(typeof attendanceStudents)[number])=>{setEditing(record);setNextStatus(record.status==="Pending"?"Present":record.status);setReason("");};
  const saveCorrection=()=>{
    if(!editing)return;
    if(!reason.trim()){notify("A reason is required before an attendance change can be saved.");return;}
    if(nextStatus===editing.status){notify("Choose a different attendance status.");return;}
    const before=editing.status;
    const after=nextStatus;
    const timestamp=new Date().toLocaleString();
    const entry:AttendanceAuditEntry={timestamp,actor:users[role].name,action:sessionState==="Finalised"?"Post-finalisation correction":"Attendance update",student:`${editing.name} · ${editing.id}`,before,after,reason:reason.trim()};
    setRecords(prev=>prev.map(r=>r.id===editing.id&&(r.sessionId===activeSession?.id||(!r.sessionId&&activeSession?.course.startsWith("CSC-201")))?{...r,status:after,time:r.time==="—"?"09:21":r.time}:r));
    setAuditEntries(prev=>[entry,...prev]);
    setEditing(null);setReason("");
    notify(`Attendance updated for ${editing.name}. The change and reason were added to the audit log.`);
  };
  const finalise=()=>{
    if(!activeSession){notify("There is no open session to finalise.");return;}
    const eligibleIds=eligibleStudentIds;
    const pending=visibleRecords.filter(r=>r.status==="Pending"&&eligibleIds.includes(r.id));
    setRecords(prev=>prev.map(r=>eligibleIds.includes(r.id)&&(r.sessionId===activeSession.id||(!r.sessionId&&activeSession.course.startsWith("CSC-201")))&&r.status==="Pending"?{...r,status:"Absent"}:r));
    setSessions(prev=>prev.map(s=>s.id===activeSession?.id?{...s,status:"Finalised",absent:pending.length}:s));
    const timestamp=new Date().toLocaleString();
    setAuditEntries(prev=>[{timestamp,actor:users[role].name,action:"Finalised session",student:activeSession.course+" · "+activeSession.section,before:activeSession.status,after:`Finalised · ${pending.length} absent assigned`,reason:"Session closed by authorised staff."},...prev]);
    notify(`Session finalised locally. ${pending.length} pending record(s) marked Absent. No email was sent.`);
  };
  const exportRows=auditEntries.map(e=>[e.timestamp,e.actor,e.action,e.student,e.before,e.after,e.reason]);
  const manualMatches=activeSession?studentRows.filter(row=>row[3]==="Active"&&eligibleStudentIds.includes(row[0])&&!visibleRecords.some(record=>record.id===row[0]&&record.status!=="Pending")&&row.slice(0,3).join(" ").toLowerCase().includes(manualQuery.toLowerCase())):[];
  const markManual=(row:string[])=>{
    if(!activeSession||!eligibleStudentIds.includes(row[0])){notify("Attendance can only be marked for a student enrolled in the active session.");return;}
    const existing=visibleRecords.find(record=>record.id===row[0]);
    if(existing&&existing.status!=="Pending"){notify(existing.name+" already has an attendance record. No duplicate was created.");return;}
    const time=new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
    setRecords(prev=>existing?prev.map(record=>record.id===row[0]&&(record.sessionId===activeSession.id||(!record.sessionId&&activeSession.course.startsWith("CSC-201")))?{...record,status:"Present",time,method:"Manual staff mark",sessionId:activeSession.id}:record):[...prev,{id:row[0],name:row[1],status:"Present",time,method:"Manual staff mark",sessionId:activeSession.id}]);
    setAuditEntries(prev=>[{timestamp:new Date().toLocaleString(),actor:users[role].name,action:"Manual attendance mark",student:row[1]+" · "+row[0],before:existing?.status||"No record",after:"Present",reason:"Marked by authorised staff using student search."},...prev]);
    setManualQuery("");
    notify("Attendance marked for "+row[1]+". The staff action was added to the local audit trail.");
  };
  return <div className="attendance-page"><div className="hero-row"><div><span className="page-title">{page}</span><span className="page-subtitle">{activeSession?activeSession.course+" · "+activeSession.section+" · "+activeSession.schedule:"Select an open class session"} · {sessionState}</span></div><div className="hero-actions"><Action variant="secondary" icon="scan" onClick={()=>openScanner(selectedSessionId)} disabled={!selectedSessionId}>Open scanner</Action><Action variant="secondary" icon="clock" onClick={()=>setShowAudit(v=>!v)}> {showAudit?"Hide audit":"View audit trail"} </Action><Action icon="check" onClick={finalise} disabled={!activeSession}>Finalise session</Action></div></div>
    <div className="card directory-card"><SectionTitle title="Choose class session" subtitle="Select the exact open class you are taking attendance for."/><label className="field"><span>Open session</span><select className="field__control" value={selectedSessionId} onChange={e=>{setSelectedSessionId(e.target.value);setManualQuery("");setEditing(null);}}><option value="">Select a session</option>{eligibleSessions.map(session=><option key={session.id} value={session.id}>{session.course} · {session.section} · {session.instructor} · {session.schedule}</option>)}</select></label></div><div className="status-banner"><Icon name="shield"/><div><strong>Staff-controlled attendance changes</strong><span>{isInstructor?"You can only manage students enrolled in your assigned course and section for an open session.":"Staff can manage attendance for the active session."} Every staff change requires a reason and is added to the local audit trail. Absence is assigned only at finalisation.</span></div><Badge tone={toneFor(sessionState)}>{sessionState}</Badge></div>
    <div className="kpi-grid"><Kpi label="Enrolled" value={String(activeSession?.enrolled??0)} change="Active session" icon="users" tone="blue"/><Kpi label="Present" value={String(visibleRecords.filter(r=>r.status==="Present").length)} change="Confirmed records" icon="check" tone="green"/><Kpi label="Late" value={String(visibleRecords.filter(r=>r.status==="Late").length)} change="Late arrivals" icon="clock" tone="amber"/><Kpi label="Pending" value={String(visibleRecords.filter(r=>r.status==="Pending").length)} change="Not absent yet" icon="alert" tone="coral"/></div>
    <div className="card manual-attendance-panel"><SectionTitle title="Manual attendance" subtitle={activeSession?"Search students enrolled in "+activeSession.course+" · "+activeSession.section+".":"Open an eligible class session before recording manual attendance."}/>{!activeSession&&<div className="data-note"><Icon name="alert" size={15}/> Manual attendance is locked because there is no open session for this role and course assignment.</div>}<div className="search editable"><Icon name="search" size={17}/><input aria-label="Search student for manual attendance" placeholder="Search student name or ONT ID…" value={manualQuery} onChange={e=>setManualQuery(e.target.value)}/></div>{manualQuery.trim()&&<div className="manual-search-results">{manualMatches.length?manualMatches.map(row=><div className="manual-search-row" key={row[0]}><div><strong>{row[1]}</strong><span>{row[0]} · {row[2]}</span></div><Action compact onClick={()=>markManual(row)}>Mark present</Action></div>):<StateBlock icon="search" title="No active student found" detail="Check the name or student ID and try again."/>}</div>}</div>
    <div className="card directory-card"><SectionTitle title="Attendance register" subtitle="Use Update status for an authorised staff entry or correction. A reason is mandatory." action={<Action variant="secondary" icon="download" onClick={()=>downloadFile("session-attendance.csv","Student ID,Name,Status,Time,Method\n"+visibleRecords.map(r=>Object.values(r).join(",")).join("\n"))}>Export CSV</Action>}/><div className="attendance-register">{visibleRecords.map(r=><div className="register-row" key={r.id}><span className="avatar avatar--blue">{r.name.split(" ").map(n=>n[0]).join("")}</span><div><strong>{r.name}</strong><span>{r.id}</span></div><span>{r.time}</span><span>{r.method}</span><Badge tone={toneFor(r.status)}>{r.status}</Badge><Action variant="secondary" compact onClick={()=>beginEdit(r)}>Update status</Action></div>)}</div></div>
    {showAudit&&<div className="card directory-card audit-inline"><SectionTitle title="Attendance audit trail" subtitle="Local demonstration log. Production audit records must be append-only and server-authenticated." action={<Action variant="secondary" icon="download" onClick={()=>downloadFile("attendance-audit.csv",["Timestamp,Actor,Action,Student / target,Previous status,New status,Reason",...exportRows.map(row=>row.map(v=>`"${String(v).replaceAll('"','""')} "`).join(","))].join("\n"))}>Export audit</Action>}/>{auditEntries.length===0?<StateBlock icon="file" title="No changes recorded yet" detail="Staff updates and session finalisation will appear here."/>:<DataTable headers={["Timestamp","Actor","Action","Student / target","Previous","New status","Reason"]} rows={exportRows}/>}</div>}
    {editing&&<div className="modal-backdrop"><div className="modal correction-modal"><div className="modal__head"><div><span className="section-title__main">Update attendance status</span><span>{editing.name} · {editing.id}</span></div><button className="icon-action" onClick={()=>setEditing(null)} aria-label="Close"><Icon name="close"/></button></div><div className="correction-summary"><div><span>Previous status</span><Badge tone={toneFor(editing.status)}>{editing.status}</Badge></div><Icon name="arrow"/><div><span>New status</span><Badge tone={toneFor(nextStatus)}>{nextStatus}</Badge></div></div><label className="field"><span>New attendance status</span><select className="field__control" value={nextStatus} onChange={e=>setNextStatus(e.target.value)}>{["Present","Late","Absent","Excused","Pending"].map(s=><option key={s}>{s}</option>)}</select></label><label className="field"><span>Reason for change <b className="required-mark">*</b></span><textarea className="field__control correction-reason" value={reason} onChange={e=>setReason(e.target.value)} placeholder="Explain why this attendance status needs to be changed." rows={3}/></label><div className="data-note"><Icon name="shield" size={15}/> Actor: {users[role].name}. Timestamp will be recorded automatically. {sessionState==="Finalised"?"This is a post-finalisation correction.":"This is a staff attendance update before finalisation."}</div><div className="modal__actions"><Action variant="secondary" onClick={()=>setEditing(null)}>Cancel</Action><Action onClick={saveCorrection} disabled={!reason.trim()||nextStatus===editing.status}>Save change</Action></div></div></div>}
  </div>;
}
function ScannerPanel({ onScan }: { onScan:()=>void }) {
  const [state,setState]=useState("Camera permission required");
  return <><div className="hero-row"><div><span className="page-title">QR attendance scanner</span><span className="page-subtitle">Validates secure student ID tokens for CSC-201 only.</span></div><Badge tone={state==="Camera active"?"success":"warning"}>{state}</Badge></div><div className="scanner-page card"><div className="scanner"><div className="scanner__beam"/><span className="corner corner--tl"/><span className="corner corner--tr"/><span className="corner corner--bl"/><span className="corner corner--br"/><div className="scanner__content"><Icon name="scan" size={48}/><strong>{state}</strong><span>No camera stream is accessed in this frontend demonstration.</span></div></div><div className="scanner-controls"><Action variant="secondary" onClick={()=>setState("Camera unavailable")}>Test unavailable state</Action><Action onClick={()=>{setState("Camera active");onScan();}}>Simulate valid scan</Action></div><div className="state-strip">{["Success","Duplicate","Not enrolled","Invalid ID","Network unavailable"].map(s=><Badge key={s} tone={s==="Success"?"success":s==="Duplicate"?"warning":"danger"}>{s}</Badge>)}</div></div></>;
}
function CheckInPage({ onCheckIn, activeSession, existingRecord }: { onCheckIn:(sessionId:string)=>void; activeSession?:DemoSession; existingRecord?:AttendanceRecord }) {
  const [result,setResult]=useState("");
  const [attendanceState,setAttendanceState]=useState<"Not checked in"|"Present"|"Checked out">(existingRecord&&(existingRecord.status==="Present"||existingRecord.status==="Late")?"Present":"Not checked in");
  const sessionAvailable=!!activeSession&&(activeSession.status==="Open"||activeSession.status==="In progress");
  const [deviceMessage,setDeviceMessage]=useState("");
  const confirm=(checkout=false)=>{
    if(checkout){setAttendanceState("Checked out");setResult("Checkout recorded in this demonstration.");return;}
    if(!sessionAvailable){setResult("There is no open attendance session for your timetable right now.");return;}
    if(attendanceState==="Present"){setResult("Your attendance has already been recorded for this session.");return;}
    setAttendanceState("Present");setResult("Attendance confirmed. Your arrival time has been recorded in this demonstration.");onCheckIn(activeSession!.id);
  };
  return <div className="checkin-layout"><div><span className="page-title">Student self-attendance</span><span className="page-subtitle">Signed-in account: Amelia Kim · Your account can submit attendance only for itself.</span></div><div className="checkin-card card"><div className="session-chip"><Badge tone={sessionAvailable?"success":"warning"}>{sessionAvailable?"Session open":"No open session"}</Badge><span>{sessionAvailable?activeSession.course+" · "+activeSession.section+" · "+activeSession.schedule:"No eligible class session is currently open."}</span></div><div className="self-device"><Icon name="id" size={21}/><div><strong>Registered attendance device</strong><span>This phone is recognised in this demonstration.</span></div><Badge tone="success">Recognised</Badge></div><div className="qr-frame"><div className="qr-pattern"/><span>Classroom entry QR</span></div><strong>Classroom QR recognised</strong><span>In a live system, scanning the classroom QR with your phone camera opens this page. Your signed-in account and active session are checked before attendance can be submitted.</span><div className="checkin-actions"><Action icon="check" disabled={!sessionAvailable||attendanceState==="Present"} onClick={()=>confirm()}>Check in</Action><Action variant="secondary" icon="clock" disabled={attendanceState!=="Present"} onClick={()=>confirm(true)}>Check out</Action></div><div className="session-chip"><span>Current attendance status</span><Badge tone={attendanceState==="Present"?"success":attendanceState==="Checked out"?"info":"warning"}>{attendanceState}</Badge></div>{result&&<div className="form-message success"><Icon name="check" size={17}/>{result}</div>}<Action variant="ghost" compact onClick={()=>setDeviceMessage("Device replacement requested. In production, verify account ownership, revoke the old device and register this phone.")}>My phone changed</Action>{deviceMessage&&<div className="form-message info">{deviceMessage}</div>}</div><div className="security-note"><Icon name="shield"/><div><strong>Attendance security</strong><span>The production server must verify the authenticated account, registered device, active enrolment, short-lived session challenge, expiry and duplicate status. Location is supporting evidence only, not the sole proof of presence.</span></div></div><div className="security-note"><Icon name="alert"/><div><strong>Phone sharing limitation</strong><span>A recognised phone cannot prove who is physically holding it. Unusual account/device use should be flagged, and students without phones can use instructor scanning or authorised manual attendance.</span></div></div></div>;
}

function StudentHistory({ page }: { page:string }) {
  const [tab,setTab]=useState(page==="Daily Attendance"?"Daily attendance":"Session attendance");
  const session=[["30 Sep","CSC-201","Computer Studies","09:04","Present"],["27 Sep","BUS-105","Business Fundamentals","11:12","Present"],["26 Sep","DES-110","Design Principles","13:48","Late"],["24 Sep","CSC-201","Computer Studies","—","Excused"]];
  const daily=[["30 Sep","Daily","Institution check-in","08:43","Present"],["27 Sep","Daily","Derived from sessions","09:02","Present"],["26 Sep","Daily","Institution check-in","09:08","Late"],["24 Sep","Daily","Derived from sessions","—","Present"]];
  const course=[["CSC-201","Computer Studies","18 / 19 sessions","94.7%","On track"],["BUS-105","Business Fundamentals","16 / 17 sessions","94.1%","On track"],["DES-110","Design Principles","15 / 17 sessions","88.2%","Review"],["MAT-203","Applied Mathematics","14 / 14 sessions","100%","Excellent"]];
  const rows=tab==="Session attendance"?session:tab==="Daily attendance"?daily:course;
  const headers=tab==="Course summary"?["Code","Course","Attendance","Rate","Standing"]:["Date","Code","Course","Check-in","Status"];
  return <><div className="hero-row"><div><span className="page-title">{page}</span><span className="page-subtitle">Personal records only · Daily and class-session attendance are reported separately.</span></div><Action variant="secondary" icon="download" onClick={()=>downloadFile("my-attendance.csv",headers.join(",")+"\n"+rows.map(r=>r.join(",")).join("\n"))}>Download CSV</Action></div><div className="card directory-card"><div className="tabs">{["Session attendance","Daily attendance","Course summary"].map(item=><span role="button" tabIndex={0} className={tab===item?"active":""} key={item} onClick={()=>setTab(item)} onKeyDown={(e)=>activate(e,()=>setTab(item))}>{item}</span>)}</div><DataTable headers={headers} rows={rows}/></div></>;
}

type IdApprovalStatus="Pending"|"Approved"|"Rejected";
type IdApprovalRecord={id:string;name:string;role:"Student"|"Instructor";department:string;submittedAt:string;status:IdApprovalStatus;reason?:string};
const initialIdApprovals:IdApprovalRecord[]=[
  {id:"ONT-26-001",name:"Amelia Kim",role:"Student",department:"Computer Studies",submittedAt:"Today · 09:10",status:"Pending"},
  {id:"STF-26-001",name:"Dr. Maya Chen",role:"Instructor",department:"Computer Studies",submittedAt:"Today · 09:15",status:"Pending"}
];
function IdApprovalsPage({records,setRecords,notify,profilePhotos,recordRole}:{records:IdApprovalRecord[];setRecords:Dispatch<SetStateAction<IdApprovalRecord[]>>;notify:(message:string)=>void;profilePhotos:Partial<Record<Role,string>>;recordRole?:"Student"|"Instructor"}) {
  const [filter,setFilter]=useState("Pending");
  const [selectedId,setSelectedId]=useState(records.find(record=>record.status==="Pending")?.id||records[0]?.id||"");
  const visible=records.filter(record=>(!recordRole||record.role===recordRole)&&(filter==="All"||record.status===filter));
  const selected=visible.find(record=>record.id===selectedId)||visible[0];
  const decide=(id:string,status:IdApprovalStatus)=>{
    const item=records.find(record=>record.id===id);
    if(!item||item.status!=="Pending")return;
    let reason="";
    if(status==="Rejected"){const entered=window.prompt("Enter a reason for rejecting this ID request:");if(!entered?.trim()){notify("Rejection cancelled. A reason is required.");return;}reason=entered.trim();}
    setRecords(current=>current.map(record=>record.id===id?{...record,status,reason:reason||undefined}:record));
    notify(status==="Approved"?"ID approved. The applicant can now download the official N-Tells ID card.":"ID request rejected. The applicant can review the reason and resubmit.");
  };
  const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join("").toUpperCase();
  return <div className="id-approvals-page">
    <div className="hero-row"><div><span className="page-title">{recordRole==="Student"?"Student ID review":recordRole==="Instructor"?"Instructor ID review":"Digital ID review"}</span><span className="page-subtitle">Review submitted identity cards directly from this directory. Select a record to inspect both sides before approval.</span></div><Badge tone="warning">{records.filter(record=>record.status==="Pending"&&(!recordRole||record.role===recordRole)).length} pending</Badge></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Institutional ID approval</strong><span>Admin and Super Admin can review and approve student and instructor digital IDs from their respective directory lists.</span></div><Badge tone="success">Admin access</Badge></div>
    <div className="toolbar card"><SelectControl label="Request status" options={["Pending","Approved","Rejected","All"]} value={filter} onChange={value=>{setFilter(value);const next=records.find(record=>value==="All"||record.status===value);setSelectedId(next?.id||"");}}/></div>
    <div className="id-review-grid">
      <div className="approval-list">{visible.map(record=><button type="button" className={`card approval-card approval-card--selectable ${selected?.id===record.id?"is-selected":""}`} key={record.id} onClick={()=>setSelectedId(record.id)}>
        <div className="approval-card__main"><div className="avatar avatar--blue">{initials(record.name)}</div><div className="approval-card__identity"><strong>{record.name}</strong><span>{record.role==="Student"?"Student":"Instructor"} · {record.department}</span><small>{record.id} · Submitted {record.submittedAt}</small></div><Badge tone={record.status==="Approved"?"success":record.status==="Rejected"?"danger":"warning"}>{record.status}</Badge></div>
      </button>)}
      {visible.length===0&&<div className="card"><StateBlock icon="search" title="No matching ID requests" detail="Choose another status filter."/></div>}</div>
      {selected&&<section className="card id-review-panel">
        <div className="id-review-panel__heading"><div><span className="page-title">ID card review</span><span className="page-subtitle">Check the details and front/back layout before making a decision.</span></div><Badge tone={selected.status==="Approved"?"success":selected.status==="Rejected"?"danger":"warning"}>{selected.status}</Badge></div>
        <div className="id-review-card id-review-card--front"><div className="id-review-card__brand"><img src="/ntells-logo.svg" alt="N-Tells"/><span>OFFICIAL IDENTITY CARD</span></div><div className="id-review-card__person">{profilePhotos[selected.role]?<img className="id-review-card__photo" src={profilePhotos[selected.role]} alt="Applicant profile"/>:<div className="id-review-card__photo id-review-card__initials">{initials(selected.name)}</div>}<div className="id-review-card__details"><strong>{selected.name}</strong><span>{selected.role}</span><small>{selected.id}</small><small>{selected.department}</small></div></div><div className="id-review-card__footer">ISSUED BY <b>N-Tells</b></div></div>
        <div className="id-review-card id-review-card--back"><div className="id-review-card__brand"><img src="/ntells-logo.svg" alt="N-Tells"/><span>IDENTITY VERIFICATION</span></div><div className="id-review-card__back-content"><div className="id-review-card__qr"><img src={"https://api.qrserver.com/v1/create-qr-code/?size=180x180&margin=8&data="+encodeURIComponent("NTELLS|IDENTITY|"+selected.id)} alt="Applicant ID QR preview"/></div><div><strong>Identity reference</strong><span>{selected.id}</span><small>This preview represents the applicant's ID QR. Production verification will use a secure signed token.</small></div></div><div className="id-review-card__footer">PROPERTY OF <b>N-Tells</b></div></div>
        <div className="id-review-details"><div><span>Full name</span><strong>{selected.name}</strong></div><div><span>Role</span><strong>{selected.role}</strong></div><div><span>Department</span><strong>{selected.department}</strong></div><div><span>Unique ID</span><strong>{selected.id}</strong></div><div><span>Submitted</span><strong>{selected.submittedAt}</strong></div><div><span>Decision</span><strong>{selected.status}</strong></div></div>
        {selected.reason&&<div className="id-approval-reason"><strong>Rejection reason</strong><span>{selected.reason}</span></div>}
        {selected.status==="Pending"&&<div className="approval-card__actions"><Action variant="secondary" onClick={()=>decide(selected.id,"Rejected")}>Reject ID</Action><Action icon="check" onClick={()=>decide(selected.id,"Approved")}>Approve ID</Action></div>}
        <p className="poster-demo-note">Demo preview: confirm the applicant's name, photo, role, department and ID number against the submitted account details. Approval is currently held in frontend memory only.</p>
      </section>}
    </div>
    <div className="security-note"><Icon name="alert"/><div><strong>Production review controls still required</strong><span>Server-side Admin permission checks, durable approval history, applicant notifications and signed QR verification will be added with the backend.</span></div></div>
  </div>;
}

function DigitalId({role,photo,onPhotoChange,notify,approval,onSubmitApproval}:{role:Role;photo:string;onPhotoChange:(value:string)=>void;notify:(t:string)=>void;approval:IdApprovalRecord;onSubmitApproval:()=>void}) {
  const student=role==="Student";
  const name=users[role].name;
  const initials=users[role].initials;
  const id=student?"ONT-26-001":"STF-26-001";
  const department="Computer Studies";
  const [side,setSide]=useState<"front"|"back">("front");
  const qrPayload="NTELLS|IDENTITY|"+id;
  const personalQr="https://api.qrserver.com/v1/create-qr-code/?size=360x360&margin=12&data="+encodeURIComponent(qrPayload);
  const printBothSides=async()=>{
    const cards=document.querySelectorAll<HTMLElement>(".id-faces .id-face");
    if(cards.length!==2){notify("Both sides of the ID card could not be found. Please reload and try again.");return;}
    if(typeof window.print!=="function"){notify("Printing is not supported in this browser. Open this page in Chrome and try again.");return;}

    const cleanup=()=>{
      document.body.classList.remove("id-print-mode");
      window.removeEventListener("afterprint",cleanup);
    };
    window.addEventListener("afterprint",cleanup,{once:true});
    document.body.classList.add("id-print-mode");

    try{
      const images=Array.from(document.querySelectorAll<HTMLImageElement>(".id-faces img"));
      await Promise.all(images.map(img=>{
        if(img.complete)return Promise.resolve();
        return new Promise<void>(resolve=>{
          const finish=()=>resolve();
          img.addEventListener("load",finish,{once:true});
          img.addEventListener("error",finish,{once:true});
          window.setTimeout(finish,6000);
        });
      }));
      await Promise.race([
        document.fonts?.ready ?? Promise.resolve(),
        new Promise(resolve=>window.setTimeout(resolve,2500))
      ]);
      window.setTimeout(()=>window.print(),250);
      window.setTimeout(cleanup,120000);
    }catch{
      cleanup();
      notify("The ID card could not be prepared for printing. Please reload and try again.");
    }
  };
  const handlePhoto=(event:ChangeEvent<HTMLInputElement>)=>{
    const file=event.target.files?.[0];
    if(!file)return;
    if(!file.type.startsWith("image/")){notify("Choose an image file for your profile photo.");event.target.value="";return;}
    if(file.size>3*1024*1024){notify("Choose an image smaller than 3 MB.");event.target.value="";return;}
    const reader=new FileReader();
    reader.onload=()=>{if(typeof reader.result==="string"){onPhotoChange(reader.result);notify("Profile photo updated on this demonstration ID card. It is not uploaded to a server.");}};
    reader.readAsDataURL(file);
  };
  return <><div className="hero-row"><div><span className="page-title">My digital ID</span><span className="page-subtitle">Your two-sided N-Tells identity card. Admin approval is required before it becomes an official downloadable ID.</span></div>{approval.status==="Approved"&&<div className="hero-actions"><Action variant="secondary" icon="download" onClick={()=>void printBothSides()}>Download ID card</Action></div>}</div>
    <div className={`status-banner id-status-banner id-status-banner--${approval.status.toLowerCase()}`}><Icon name={approval.status==="Approved"?"check":approval.status==="Rejected"?"alert":"clock"}/><div><strong>ID request: {approval.status}</strong><span>{approval.status==="Approved"?"Your N-Tells digital ID has been approved by Admin and is ready to download.":approval.status==="Rejected"?"Admin returned this ID request. Review the reason below, update your details, then resubmit.":"Your ID details have been submitted. Admin must approve the request before the official card can be downloaded."}{approval.reason&&approval.status==="Rejected"?" Reason: "+approval.reason:""}</span></div>{approval.status==="Rejected"&&<Action compact onClick={onSubmitApproval}>Resubmit ID</Action>}</div>
    <div className="id-layout id-layout--two-sided"><div className="id-card-preview">
      <div className="id-side-switch" role="tablist" aria-label="ID card side"><button className={side==="front"?"active":""} onClick={()=>setSide("front")} type="button">Front</button><button className={side==="back"?"active":""} onClick={()=>setSide("back")} type="button">Back</button></div>
      <div className="id-faces">
        <div className={"student-id student-id--light id-face "+(side==="front"?"id-face--selected":"")}>
          <div className="student-id__top"><img className="id-brand-logo" src="/ntells-logo-id.svg" alt="N-Tells logo"/><span>OFFICIAL IDENTITY CARD</span></div>
          <div className="id-front-content"><div className="id-photo">{photo?<img src={photo} alt={name+" profile"}/>:initials}</div><div className="id-front-name"><small>{student?"STUDENT IDENTITY":"STAFF IDENTITY"}</small><strong>{name}</strong><span>{student?"Student":"Instructor"}</span></div></div>
          <div className="id-front-details"><div><span>{student?"STUDENT ID":"STAFF ID"}</span><strong>{id}</strong></div><div><span>DEPARTMENT</span><strong>{department}</strong></div></div>
          <div className="student-id__foot"><Icon name="shield" size={16}/><span>Issued by N-Tells</span></div>
        </div>
        <div className={"student-id student-id--light id-face "+(side==="back"?"id-face--selected":"")}>
          <div className="student-id__top"><img className="id-brand-logo" src="/ntells-logo-id.svg" alt="N-Tells logo"/><span>IDENTITY VERIFICATION</span></div>
          <div className="id-back-content"><img src={personalQr} alt={"Personal identity QR code for "+id}/><div><strong>SCAN TO VERIFY IDENTITY</strong><span>Present this card to an authorised N-Tells staff member for identity verification.</span><b>{id}</b></div></div>
          <div className="id-back-footer"><span>Do not share a photograph of this QR code publicly.</span><strong>Powered by N-Tells</strong></div>
        </div>
      </div>
      <div className="id-side-dots"><button aria-label="Show front of ID" className={side==="front"?"active":""} onClick={()=>setSide("front")}/><button aria-label="Show back of ID" className={side==="back"?"active":""} onClick={()=>setSide("back")}/></div>
    </div><div className="card id-help"><SectionTitle title="Profile photo" subtitle="Upload a clear, recent photo for your ID card."/><label className="photo-upload"><span className="photo-upload__preview">{photo?<img src={photo} alt="Profile preview"/>:initials}</span><span><strong>{photo?"Change profile photo":"Upload profile photo"}</strong><small>JPG, PNG or WEBP · Maximum 3 MB</small></span><input type="file" accept="image/*" onChange={handlePhoto}/></label><div className="security-note"><Icon name="shield"/><div><strong>Photo privacy</strong><span>This preview keeps the selected image in temporary app state only. Permanent photo storage and access controls will be connected with the backend later.</span></div></div><SectionTitle title="ID information" subtitle="N-Tells identity record"/><div className="id-detail-list"><div><span>{student?"Student ID":"Staff ID"}</span><strong>{id}</strong></div><div><span>Full name</span><strong>{name}</strong></div><div><span>Role</span><strong>{student?"Student":"Instructor"}</strong></div><div><span>Department</span><strong>{department}</strong></div><div><span>Approval status</span><strong>{approval.status}</strong></div></div>{approval.status==="Pending"&&<div className="security-note"><Icon name="clock"/><div><strong>Awaiting Admin approval</strong><span>Your ID request is already in the Admin approval queue. You can download the official ID after approval.</span></div></div>}{approval.status==="Rejected"&&<Action icon="check" onClick={onSubmitApproval}>Resubmit ID for approval</Action>}<div className="security-note"><Icon name="alert"/><div><strong>QR code preview</strong><span>This demo QR contains the displayed ID reference for scanner testing. Production verification will use a signed, revocable token and server-side checks.</span></div></div><Action variant="secondary" icon="check" onClick={()=>notify("Your ID details are displayed. Changes to official identity records require an authorised update.")}>Review ID details</Action></div></div></>;
}
function ReportsPage({ role, notify, sessions }: { role:Role; notify:(t:string)=>void; sessions:DemoSession[] }) {
  const [type,setType]=useState(role==="Instructor"?"Assigned course attendance":role==="Student"?"Personal attendance":"Institutional daily attendance");
  const [period,setPeriod]=useState("2026/2027");
  const [range,setRange]=useState("Last 30 days");
  const reportTypes=role==="Instructor"?["Assigned course attendance","Session attendance","Late arrivals"]:role==="Student"?["Personal attendance","Course attendance","Daily attendance"]:["Institutional daily attendance","Course attendance","Session attendance","Student attendance","Instructor attendance","Absence trends","Correction history"];
  if(role==="Instructor"){
    const assignments=demoInstructorAssignments;
    const assigned=sessions.filter(s=>s.instructor===demoInstructorName&&assignments.some(a=>a.course===s.course&&a.section===s.section));
    const visible=range==="Last 30 days"?assigned.filter(s=>{if(!s.dateKey)return true;const date=new Date(s.dateKey+"T23:59:59");return !Number.isNaN(date.getTime())&&date.getTime()>=Date.now()-30*86400000;}):assigned;
    const finalised=visible.filter(s=>s.status==="Finalised");
    const checkIns=finalised.reduce((sum,s)=>sum+s.checkedIn,0);
    const absences=finalised.reduce((sum,s)=>sum+s.absent,0);
    const denominator=checkIns+absences;
    const rate=denominator?((checkIns/denominator)*100).toFixed(1)+"%":"—";
    const exportRows=[["Session ID","Course","Section","Schedule","Enrolled","Check-ins","Absences","Status"],...visible.map(s=>[s.id,s.course,s.section,s.schedule,s.enrolled,s.checkedIn,s.absent,s.status])];
    const exportCsv=()=>downloadFile("instructor-attendance-report.csv",exportRows.map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(",")).join("\n"));
    return <><div className="hero-row"><div><span className="page-title">Reports & analytics</span><span className="page-subtitle">Attendance summaries for your assigned courses and sections only.</span></div><div className="hero-actions"><Action variant="secondary" icon="file" onClick={()=>{window.print();notify("Print dialog opened. Choose Save as PDF to create a PDF.");}}>Print / save PDF</Action><Action icon="download" onClick={exportCsv}>Export CSV</Action></div></div>
      <div className="report-filters card"><SelectControl label="Report type" options={reportTypes} value={type} onChange={setType}/><SelectControl label="Academic period" options={["2026/2027","2025/2026"]} value={period} onChange={setPeriod}/><SelectControl label="Date range" options={["Last 30 days","This term","Custom range"]} value={range} onChange={setRange}/><Action onClick={()=>notify("Report refreshed using your assigned course session data in this preview.")}>Refresh report</Action></div>
      <div className="kpi-grid"><Kpi label="Attendance rate" value={rate} change="Check-ins ÷ recorded outcomes" icon="chart" tone="green"/><Kpi label="Confirmed check-ins" value={String(checkIns)} change="Finalised sessions only" icon="check" tone="blue"/><Kpi label="Confirmed absences" value={String(absences)} change="After session finalisation" icon="alert" tone="coral"/><Kpi label="Finalised sessions" value={String(finalised.length)} change={visible.length+" sessions in selected view"} icon="clock" tone="amber"/></div>
      {type==="Late arrivals"&&<div className="data-note">Late-arrival counts are not yet stored separately in the session summary data. They will appear when attendance records are linked to individual sessions.</div>}
      <div className="card directory-card"><SectionTitle title={type} subtitle="Only sessions for CSC-201 Section A and MAT-203 Section A assigned to this instructor are included."/><DataTable headers={["Session","Course","Section","Schedule","Enrolled","Check-ins","Absent","Status"]} rows={visible.map((s)=>[s.id,s.course,s.section,s.schedule,String(s.enrolled),String(s.checkedIn),String(s.absent),s.status])} />{visible.length===0 ? <StateBlock icon="chart" title="No sessions in this report" detail="Try another date range or check your assigned timetable." /> : null}</div>
      <div className="security-note"><Icon name="shield"/><div><strong>Report data limitation</strong><span>These totals come from the current session summary data in this preview. Individual student-level breakdowns and late-arrival analysis require session-linked attendance records in the backend.</span></div></div>
    </>;
  }
  return <><div className="hero-row"><div><span className="page-title">Reports & analytics</span><span className="page-subtitle">Every percentage uses confirmed eligible sessions; cancelled sessions are excluded.</span></div><div className="hero-actions"><Action variant="secondary" icon="file" onClick={()=>{window.print();notify("Print dialog opened. Choose Save as PDF to create a PDF.");}}>Print / save PDF</Action><Action icon="download" onClick={()=>downloadFile("ntrack-report.csv","Date,Course,Present,Late,Absent,Rate\\n30 Sep,CSC-201,34,2,6,85.7%")}>Export CSV</Action></div></div><div className="report-filters card"><SelectControl label="Report type" options={reportTypes} value={type} onChange={setType}/><SelectControl label="Academic period" options={["2026/2027","2025/2026"]} value={period} onChange={setPeriod}/><SelectControl label="Date range" options={["Last 30 days","This term","Custom range"]} value={range} onChange={setRange}/><Action onClick={()=>notify(`${type} for ${period}, ${range.toLowerCase()}, refreshed from local sample data.`)}>Apply filters</Action></div><div className="kpi-grid"><Kpi label="Attendance rate" value="91.2%" change="Present ÷ eligible sessions" icon="chart" tone="green"/><Kpi label="Present records" value="8,426" change="Confirmed only" icon="check" tone="blue"/><Kpi label="Late arrivals" value="286" change="3.1% of records" icon="clock" tone="amber"/><Kpi label="Confirmed absences" value="521" change="After finalisation" icon="alert" tone="coral"/></div><div className="analytics-grid"><div className="card chart-card"><SectionTitle title={type} subtitle="Weekly attendance trend"/><div className="bar-chart tall">{[86,89,87,91,90,93,92,94].map((v,i)=><div key={i}><i className={`bar-height-${Math.round(v/5)*5}`}/><span>W{i+1}</span></div>)}</div></div><div className="card report-definition"><SectionTitle title="Calculation definition"/><div><strong>Numerator</strong><span>Present + configured excused records</span></div><div><strong>Denominator</strong><span>Eligible finalised session opportunities</span></div><div><strong>Excluded</strong><span>Cancelled sessions and pending records</span></div><div className="data-note"><Icon name="shield" size={16}/><span>Drill-down rows use the same sample record set.</span></div></div></div></>;
}
const awards=[["Perfect Attendance","100% attendance","18 students","Reviewed"],["Most Punctual Student","No late arrivals","24 students","Pending"],["Outstanding Attendance","95% or higher","86 students","Approved"],["Consistency Award","90% every month","42 students","Draft"],["Attendance Improvement","10% term improvement","17 students","Approved"]];
function AwardsPage({ role, notify }: { role:Role; notify:(t:string)=>void }) {
  const [preview,setPreview]=useState(false);
  return <><div className="hero-row"><div><span className="page-title">Awards & certificates</span><span className="page-subtitle">{role==="Student"?"Your earned recognition and verifiable certificates.":"Configure criteria, review eligibility and issue verifiable recognition."}</span></div>{role!=="Student"&&<Action icon="plus" onClick={()=>notify("New award criterion created locally in Draft state.")}>Create award criteria</Action>}</div>{role==="Student"?<div className="award-gallery"><CertificateCard title="Outstanding Attendance" date="Issued 18 July 2026" onClick={()=>setPreview(true)}/><CertificateCard title="Consistency Award" date="Issued 20 March 2026" onClick={()=>setPreview(true)}/></div>:<div className="card directory-card"><DataTable headers={["Award","Criteria","Eligible","Status"]} rows={awards} onRow={()=>setPreview(true)}/></div>}{preview&&<CertificateModal onClose={()=>setPreview(false)} notify={notify}/>}</>;
}
function CertificateCard({ title,date,onClick }:{title:string;date:string;onClick:()=>void}) { return <div className="card award-card" onClick={onClick}><div className="award-seal"><Icon name="award" size={30}/></div><strong>{title}</strong><span>{date}</span><Badge tone="success">Verified</Badge><Action variant="secondary" onClick={onClick}>View certificate</Action></div>; }
function CertificateModal({onClose,notify}:{onClose:()=>void;notify:(t:string)=>void}) { return <div className="modal-backdrop"><div className="certificate-modal"><div className="certificate"><span className="cert-kicker">Northbridge Academy</span><span className="cert-title">Certificate of Achievement</span><span className="cert-copy">This certificate is proudly presented to</span><strong>Amelia Kim</strong><span className="cert-award">Outstanding Attendance</span><span className="cert-copy">For achieving 96.8% attendance during the 2025/2026 academic period</span><div className="cert-meta"><span>Dr. Eleanor Brooks<br/>Authorised signatory</span><span>NTR-CERT-2026-00842<br/>Issued 18 July 2026</span></div></div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action variant="secondary" icon="shield" onClick={()=>notify("Verification NTR-CERT-2026-00842: valid, issued, not revoked.")}>Verify</Action><Action icon="download" onClick={()=>window.print()}>Print / save PDF</Action></div></div></div>; }

type NotificationItem = { id:string; title:string; message:string; category:string; status:"In-app"|"Queued"|"Delivered"|"Failed"; time:string; detail:string };
function NotificationsPage({ role }: { role:Role }) {
 const isSuper=role==="Super Admin";
 const [readIds,setReadIds]=useState<string[]>([]);
 const [query,setQuery]=useState("");
 const [category,setCategory]=useState("All categories");
 const [status,setStatus]=useState("All");
 const [selected,setSelected]=useState<NotificationItem|null>(null);
 const [settingsOpen,setSettingsOpen]=useState(false);
 const [preferences,setPreferences]=useState<Record<string,boolean>>({
  "Administrator account changes":true,"Institution settings and security":true,"Critical system alerts":true,"Institution-wide attendance issues":true,"Routine operational activity":false
 });
 const items:NotificationItem[]=role==="Super Admin"?[
  {id:"sa-1",title:"Administrator account updated",message:"An administrator's access details were changed.",category:"Admin management",status:"In-app",time:"Today · 09:15",detail:"An administrator account was updated. Review Admin Management and the audit log if this change was unexpected."},
  {id:"sa-2",title:"Institution attendance review",message:"A session has an unresolved attendance issue.",category:"Attendance oversight",status:"In-app",time:"Today · 08:40",detail:"An attendance issue requires institution-level review. Open Attendance Management to inspect the relevant session and its correction history."},
  {id:"sa-3",title:"Institution settings changed",message:"Attendance policy settings were updated in the preview.",category:"Institution settings",status:"In-app",time:"Yesterday · 16:20",detail:"A change was made to institution settings in this frontend preview. No server-side policy has been changed."},
  {id:"sa-4",title:"Email delivery needs attention",message:"A notification delivery attempt is marked failed in sample data.",category:"Delivery monitoring",status:"Failed",time:"Yesterday · 14:05",detail:"This is illustrative delivery status only. No email was sent by this frontend preview."},
  {id:"sa-5",title:"Critical system alert",message:"Review system configuration before production launch.",category:"System",status:"In-app",time:"Yesterday · 11:30",detail:"Backend authentication, notification delivery, audit persistence and permission enforcement must be connected and tested before production."}
 ]:role==="Admin"?[
  {id:"ad-1",title:"Student applications awaiting review",message:"New student applications require administrative review.",category:"Student accounts",status:"In-app",time:"Today · 09:10",detail:"Open Student Approvals to review submitted student applications and their current approval status."},
  {id:"ad-2",title:"Instructor account review",message:"An instructor account requires attention.",category:"Staff accounts",status:"In-app",time:"Today · 08:25",detail:"Open the Instructors directory to review the account and take an action permitted to your role."},
  {id:"ad-3",title:"Session finalised",message:"CSC-201 attendance session was finalised.",category:"Attendance",status:"In-app",time:"Yesterday · 15:40",detail:"The session has been finalised. Review attendance records and any pending correction requests."},
  {id:"ad-4",title:"Email delivery needs attention",message:"A sample absence notification is marked failed.",category:"Delivery",status:"Failed",time:"Yesterday · 13:05",detail:"This is illustrative delivery status only. No email was sent by this frontend preview."}
 ]:role==="Instructor"?[
  {id:"in-1",title:"Upcoming class session",message:"Your next assigned session is approaching.",category:"Timetable",status:"In-app",time:"Today · 08:00",detail:"Review My Timetable and confirm the session details before class."},
  {id:"in-2",title:"Attendance session finalised",message:"A recent class attendance record is finalised.",category:"Attendance",status:"In-app",time:"Yesterday · 16:10",detail:"Open Attendance History to review the finalised session record."},
  {id:"in-3",title:"Student attendance correction",message:"A student attendance record requires review.",category:"Attendance",status:"In-app",time:"Yesterday · 12:20",detail:"Open the relevant session and follow the permitted attendance correction process."}
 ]:[
  {id:"st-1",title:"Attendance session update",message:"Your attendance record has been updated for a finalised session.",category:"Attendance",status:"In-app",time:"Today · 08:30",detail:"Open Daily Attendance or Session History to review the finalised attendance record."},
  {id:"st-2",title:"Certificate available",message:"Your attendance certificate is ready to view in the portal.",category:"Awards",status:"In-app",time:"Yesterday · 15:00",detail:"Open Awards & Certificates to view available certificates."},
  {id:"st-3",title:"Course enrolment updated",message:"Your course enrolment information has changed.",category:"Courses",status:"In-app",time:"Yesterday · 10:20",detail:"Open My Courses to review your current enrolment."}
 ];
 const categories=["All categories",...Array.from(new Set(items.map(item=>item.category)))];
 const filtered=items.filter(item=>(category==="All categories"||item.category===category)&&(status==="All"||(status==="Unread"?!readIds.includes(item.id):readIds.includes(item.id)))&&[item.title,item.message,item.category].join(" ").toLowerCase().includes(query.toLowerCase()));
 const unread=items.filter(item=>!readIds.includes(item.id)).length;
 const markAll=()=>setReadIds(items.map(item=>item.id));
 return <><div className="hero-row"><div><span className="page-title">Notifications</span><span className="page-subtitle">{isSuper?"Institution-wide oversight and administrator activity.":"Updates and actions relevant to your role."} Read status is local to this preview.</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}>{isSuper&&<Action variant="secondary" icon="settings" onClick={()=>setSettingsOpen(v=>!v)}>Notification settings</Action>}<Action variant="secondary" disabled={unread===0} onClick={markAll}>Mark all as read</Action></div></div>
 <div className="staff-account-summary"><div><strong>{items.length}</strong><span>Total notifications</span></div><div><strong>{unread}</strong><span>Unread</span></div><div><strong>{items.filter(item=>item.status==="Failed").length}</strong><span>Delivery issues</span></div><div><strong>{filtered.length}</strong><span>Showing</span></div></div>
 <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search notifications" placeholder="Search notifications..." value={query} onChange={e=>setQuery(e.target.value)}/></div><SelectControl options={categories} value={category} onChange={setCategory}/><SelectControl options={["All","Unread","Read"]} value={status} onChange={setStatus}/></div>
 <div className="card notification-list">{filtered.length===0?<StateBlock icon="bell" title="No notifications found" detail="Try another search or filter."/>:filtered.map(item=><div className="notification-row" key={item.id} style={{cursor:"pointer",opacity:readIds.includes(item.id) ? .68 : 1}} onClick={()=>{setSelected(item);setReadIds(prev=>prev.includes(item.id)?prev:[...prev,item.id]);}} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelected(item);setReadIds(prev=>prev.includes(item.id)?prev:[...prev,item.id]);}}}><div className="quick-row__icon"><Icon name={item.status==="Failed"?"mail":"bell"}/></div><div style={{flex:1,minWidth:0}}><strong>{item.title}{!readIds.includes(item.id)&&<span style={{marginLeft:8,color:"#2563eb",fontSize:11}}>NEW</span>}</strong><span>{item.message}</span><small>{item.category} · {item.time}</small></div><Badge tone={toneFor(item.status)}>{item.status}</Badge><Icon name="arrow" size={16}/></div>)}</div>
 {isSuper&&settingsOpen&&<div className="card" style={{padding:18,marginTop:16}}><div className="section-title"><div><span className="section-title__main">Institution notification preferences</span><span className="page-subtitle">Choose which event groups should appear in the Super Admin oversight inbox.</span></div></div><div className="status-banner"><Icon name="shield"/><div><strong>Preview-only settings</strong><span>These switches change this screen only. They do not configure server rules, email delivery or other users' inboxes yet.</span></div><Badge tone="warning">Not connected</Badge></div>{Object.entries(preferences).map(([name,enabled])=><label key={name} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 2px",borderBottom:"1px solid var(--border,#e5e7eb)"}}><span>{name}</span><input type="checkbox" checked={enabled} onChange={e=>setPreferences(prev=>({...prev,[name]:e.target.checked}))}/></label>)}</div>}
 <div className="security-note"><Icon name="shield"/><div><strong>Notification delivery policy</strong><span>In-app items shown here are illustrative preview records. Email is not sent by this page; delivery states must come from a connected delivery service before they can be treated as confirmed.</span></div></div>
 {selected&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{selected.title}</span><span>{selected.time}</span></div><button className="icon-action" type="button" onClick={()=>setSelected(null)} aria-label="Close notification details"><Icon name="close"/></button></div><div className="audit-detail-grid"><div><span>Category</span><strong>{selected.category}</strong></div><div><span>Status</span><strong>{selected.status}</strong></div><div className="audit-detail-reason"><span>Details</span><strong>{selected.detail}</strong></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setSelected(null)}>Close</Action></div></div></div>}
 </>;
}
function AuditPage({ attendanceAudit }:{attendanceAudit:AttendanceAuditEntry[]}) {
 const [query,setQuery]=useState(""); const [actionFilter,setActionFilter]=useState("All actions"); const [dateFilter,setDateFilter]=useState("All time"); const [selected,setSelected]=useState<AttendanceAuditEntry|null>(null);
 const filtered=attendanceAudit.filter(entry=>{
  const matchesQuery=[entry.timestamp,entry.actor,entry.action,entry.student,entry.before,entry.after,entry.reason].join(" ").toLowerCase().includes(query.toLowerCase());
  const matchesAction=actionFilter==="All actions"||(actionFilter==="Staff accounts"?(entry.category==="Staff accounts"||/staff|administrator|instructor/i.test(entry.action)):(actionFilter==="Attendance"?(entry.category==="Attendance"||/attendance|session/i.test(entry.action)):entry.category==="System"));
  const parsed=new Date(entry.timestamp); const age=Date.now()-parsed.getTime(); const matchesDate=dateFilter==="All time"||(Number.isFinite(parsed.getTime())&&age>=0&&(dateFilter==="Today"?age<86400000:dateFilter==="Last 7 days"?age<604800000:age<2592000000));
  return matchesQuery&&matchesAction&&matchesDate;
 });
 const rows=filtered.map(e=>[e.timestamp,e.actor,e.action,e.student,e.before,e.after,e.reason]);
 const exportCsv=()=>downloadFile("audit-log.csv",["Timestamp,Actor,Action,Target,Previous,New,Reason",...rows.map(r=>r.map(v=>String.fromCharCode(34)+String(v).replaceAll(String.fromCharCode(34),String.fromCharCode(34)+String.fromCharCode(34))+String.fromCharCode(34)).join(","))].join("\n"));
 return <><div className="hero-row"><div><span className="page-title">Audit logs</span><span className="page-subtitle">A unified local preview trail for staff account lifecycle and attendance actions. Each record includes actor, timestamp, target, previous value, new value and reason.</span></div><Action variant="secondary" icon="download" onClick={exportCsv}>Export log</Action></div>
  <div className="status-banner"><Icon name="shield"/><div><strong>Preview audit history</strong><span>Records are held in temporary frontend state. They are not permanent, tamper-proof or server-authenticated until backend audit storage is connected.</span></div><Badge tone="warning">Local preview</Badge></div>
  <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search audit logs" placeholder="Search actor, action, staff ID or details..." value={query} onChange={e=>setQuery(e.target.value)}/></div><SelectControl options={["All actions","Staff accounts","Attendance","System"]} value={actionFilter} onChange={setActionFilter}/><SelectControl options={["All time","Today","Last 7 days","Last 30 days"]} value={dateFilter} onChange={setDateFilter}/></div>
  <div className="staff-account-summary"><div><strong>{attendanceAudit.length}</strong><span>Total recorded events</span></div><div><strong>{attendanceAudit.filter(e=>e.category==="Staff accounts").length}</strong><span>Staff account events</span></div><div><strong>{attendanceAudit.filter(e=>/attendance|session/i.test(e.action)).length}</strong><span>Attendance events</span></div><div><strong>{filtered.length}</strong><span>Matching results</span></div></div>
  <div className="card directory-card">{filtered.length===0?<StateBlock icon="search" title="No audit records found" detail={attendanceAudit.length===0?"Actions performed during this preview will appear here.":"Try another search term or filter."}/>:<DataTable headers={["Timestamp","Actor","Action","Target","Previous","New","Reason"]} rows={rows} onRow={row=>setSelected(filtered[rows.indexOf(row)]||null)}/>}</div>
  {selected&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setSelected(null);}}><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Audit record details</span><span>{selected.timestamp}</span></div><button className="icon-action" type="button" onClick={()=>setSelected(null)} aria-label="Close audit details"><Icon name="close"/></button></div><div className="audit-detail-grid"><div><span>Actor</span><strong>{selected.actor}</strong></div><div><span>Action</span><strong>{selected.action}</strong></div><div><span>Affected account / target</span><strong>{selected.student}</strong></div><div><span>Previous value</span><strong>{selected.before}</strong></div><div><span>New value</span><strong>{selected.after}</strong></div><div><span>Category</span><strong>{selected.category||"Attendance / system"}</strong></div><div className="audit-detail-reason"><span>Reason / details</span><strong>{selected.reason||"No additional reason supplied."}</strong></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setSelected(null)}>Close</Action></div></div></div>}
 </>;
}
function InstitutionSettingsPage({notify}:{notify:(t:string)=>void}) {
  const [institutionName,setInstitutionName]=useState("N-Tells");
  const [academicYear,setAcademicYear]=useState("2026/2027");
  const [studentPrefix,setStudentPrefix]=useState("ONT");
  const [instructorPrefix,setInstructorPrefix]=useState("STF");
  const [idYear,setIdYear]=useState("26");
  const [late,setLate]=useState("15 minutes");
  const [qrExpiry,setQrExpiry]=useState("45 seconds");
  const [excused,setExcused]=useState("Exclude from denominator");
  const [openBefore,setOpenBefore]=useState("15 minutes");
  const [closeAfter,setCloseAfter]=useState("15 minutes");
  const [absenceNotice,setAbsenceNotice]=useState(true);
  const [staffNotice,setStaffNotice]=useState(true);
  const [auditRetention,setAuditRetention]=useState("365 days");
  const [logoName,setLogoName]=useState("");
  const [error,setError]=useState("");
  const save=()=>{
    if(!institutionName.trim()||!studentPrefix.trim()||!instructorPrefix.trim()||!/^\\d{2}$/.test(idYear)){setError("Enter an institution name, both ID prefixes and a two-digit ID year.");return;}
    setError("");
    notify("Institution settings saved in this preview only. Backend policy enforcement and permanent storage are not connected.");
  };
  return <><div className="hero-row"><div><span className="page-title">Institution Settings</span><span className="page-subtitle">Configure organisation identity, academic defaults, attendance rules, notifications and security policies.</span></div><Action icon="check" onClick={save}>Save settings</Action></div>
    <div className="settings-notice"><Icon name="alert" size={17}/><span>Preview configuration only. These values are not yet stored centrally or enforced by a secure backend.</span></div>
    <div className="settings-grid institution-settings-grid">
      <div className="card settings-card"><SectionTitle title="Institution identity" subtitle="The organisation details used across NTrack."/>
        <Field label="Institution / organisation name" value={institutionName} onChange={setInstitutionName} placeholder="N-Tells"/>
        <div className="institution-logo-setting"><img src="/ntells-logo.svg" alt="Current N-Tells logo"/><div><strong>Current institution logo</strong><span>{logoName?logoName+" · not uploaded": "N-Tells logo asset · replacement upload not connected"}</span><label className="action action--secondary action--compact">Select logo file (preview only)<input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" onChange={e=>setLogoName(e.target.files?.[0]?.name||"")} /></label></div></div>
      </div>
      <div className="card settings-card"><SectionTitle title="Academic defaults" subtitle="Default period for new academic records."/>
        <Field label="Current academic year" value={academicYear} onChange={setAcademicYear} placeholder="2026/2027"/>
        <p className="settings-help">Academic periods, programmes, courses and sections are managed in their dedicated workspace. This value is the institution-wide default label only.</p>
      </div>
      <div className="card settings-card"><SectionTitle title="Digital ID formats" subtitle="Prefixes used when generating institutional IDs."/>
        <Field label="Student ID prefix" value={studentPrefix} onChange={setStudentPrefix}/>
        <Field label="Instructor / staff ID prefix" value={instructorPrefix} onChange={setInstructorPrefix}/>
        <Field label="ID year (two digits)" value={idYear} onChange={setIdYear} placeholder="26"/>
        <div className="id-format-preview"><span>Student example</span><strong>{studentPrefix.trim()||"ONT"}-{idYear||"26"}-001</strong><span>Instructor example</span><strong>{instructorPrefix.trim()||"STF"}-{idYear||"26"}-001</strong></div>
      </div>
      <div className="card settings-card"><SectionTitle title="Attendance policy" subtitle="Institution-wide defaults for attendance classification."/>
        <SelectControl label="Late threshold" options={["5 minutes","10 minutes","15 minutes","20 minutes","30 minutes"]} value={late} onChange={setLate}/>
        <SelectControl label="Excused attendance reporting" options={["Exclude from denominator","Count as present","Count as absent"]} value={excused} onChange={setExcused}/>
        <SelectControl label="Session opens before scheduled start" options={["At scheduled time","5 minutes","10 minutes","15 minutes","30 minutes"]} value={openBefore} onChange={setOpenBefore}/>
        <SelectControl label="Automatic session close-out after scheduled end" options={["At scheduled time","5 minutes","10 minutes","15 minutes","30 minutes"]} value={closeAfter} onChange={setCloseAfter}/>
        <p className="settings-help">Absent status should only be applied after a session is finalised. Manual corrections must remain auditable.</p>
      </div>
      <div className="card settings-card"><SectionTitle title="QR attendance security" subtitle="Controls for institution QR check-in."/>
        <SelectControl label="QR validity / refresh interval" options={["15 seconds","30 seconds","45 seconds","60 seconds","90 seconds"]} value={qrExpiry} onChange={setQrExpiry}/>
        <div className="setting-row"><div><strong>Server-side QR and session validation</strong><span>Validate identity, enrolment, active session, expiry and duplicate check-ins.</span></div><Badge tone="warning">Backend required</Badge></div>
        <p className="settings-help">The printed institution QR remains a permanent entry point; the secure check-in token must be validated by the server.</p>
      </div>
      <div className="card settings-card"><SectionTitle title="Notifications" subtitle="Institution-wide notification preferences."/>
        <label className="setting-toggle"><span><strong>Absence notifications</strong><small>Notify the student after the session is finalised.</small></span><input type="checkbox" checked={absenceNotice} onChange={e=>setAbsenceNotice(e.target.checked)}/></label>
        <label className="setting-toggle"><span><strong>Staff account notifications</strong><small>Notify relevant administrators about staff invitation and account changes.</small></span><input type="checkbox" checked={staffNotice} onChange={e=>setStaffNotice(e.target.checked)}/></label>
      </div>
      <div className="card settings-card"><SectionTitle title="Security and audit" subtitle="Baseline governance settings for the institution."/>
        <div className="setting-row"><div><strong>Deny-by-default access</strong><span>Users receive only permissions explicitly granted to their role.</span></div><Badge tone="success">Required</Badge></div>
        <SelectControl label="Audit record retention target" options={["90 days","180 days","365 days","2 years","Indefinite"]} value={auditRetention} onChange={setAuditRetention}/>
        <div className="setting-row"><div><strong>Audit sensitive administrative actions</strong><span>Account lifecycle, attendance corrections and policy changes.</span></div><Badge tone="success">Required</Badge></div>
        <div className="setting-row"><div><strong>Enforce permissions and policies on server</strong><span>Client-side settings alone cannot provide access control.</span></div><Badge tone="warning">Backend required</Badge></div>
      </div>
    </div>
    {error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}
    <div className="settings-footer"><span>Changes remain local to this preview session.</span><Action icon="check" onClick={save}>Save institution settings</Action></div>
  </>;
}
function SettingsPage({ role, notify }:{role:Role;notify:(t:string)=>void}) {
  const [late,setLate]=useState("15 minutes"); const [expiry,setExpiry]=useState("45 seconds");
  const [name,setName]=useState("Amelia Kim"); const [phone,setPhone]=useState("+1 555 014 8290"); const [excused,setExcused]=useState("Exclude from denominator");
  return <><div className="hero-row"><div><span className="page-title">{role==="Student"?"My profile":"Settings"}</span><span className="page-subtitle">{role==="Student"?"Manage permitted personal information. Student ID and attendance are read-only.":"Personal and workspace settings for this local demonstration."}</span></div><Action onClick={()=>notify("Settings saved locally. Backend policy enforcement is not connected.")}>Save changes</Action></div><div className="settings-grid"><div className="card settings-card"><SectionTitle title={role==="Student"?"Profile information":"Attendance policy"}/>{role==="Student"?<><Field label="Full name" value={name} onChange={setName}/><Field label="Contact number" value={phone} onChange={setPhone}/><div className="field"><span>Student ID (read-only)</span><div className="field__control is-readonly">ONT-26-001</div></div></>:<><SelectControl label="Late threshold" options={["10 minutes","15 minutes","20 minutes"]} value={late} onChange={setLate}/><SelectControl label="Session QR expiry" options={["30 seconds","45 seconds","60 seconds"]} value={expiry} onChange={setExpiry}/><SelectControl label="Excused reporting" options={["Exclude from denominator","Count as present","Count as absent"]} value={excused} onChange={setExcused}/></>}</div><div className="card settings-card"><SectionTitle title="Security and access"/><div className="setting-row"><div><strong>Deny-by-default permissions</strong><span>Required for future backend RLS policies</span></div><Badge tone="success">Required</Badge></div><div className="setting-row"><div><strong>Session validation</strong><span>Server validation required before confirmation</span></div><Badge tone="warning">Backend needed</Badge></div><div className="setting-row"><div><strong>Audit retention</strong><span>Preserve original and corrected values</span></div><Badge tone="success">Configured</Badge></div></div></div></>;
}
function OfflineModal({onClose,notify}:{onClose:()=>void;notify:(t:string)=>void}) {
  const [state,setState]=useState("Waiting to sync");
  return <div className="modal-backdrop"><div className="modal"><div className="modal__head"><div><span className="section-title__main">Offline attendance queue</span><span>Local staff records are not confirmed until server validation.</span></div><div className="icon-action" onClick={onClose}><Icon name="close"/></div></div><div className="sync-list">{[["OFF-1042","ONT-26-008",state],["OFF-1043","ONT-26-009","Conflict"],["OFF-1044","ONT-26-010","Rejected"]].map(r=><div key={r[0]}><div><strong>{r[1]}</strong><span>{r[0]} · CSC-201</span></div><Badge tone={toneFor(r[2])}>{r[2]}</Badge></div>)}</div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action icon="wifi" onClick={()=>{setState("Synced");notify("1 record accepted; conflict and rejected records remain for review.");}}>Simulate sync</Action></div></div></div>;
}


function DeviceManagementPage({role,records,setRecords,notify}:{role:Role;records:DeviceRecord[];setRecords:(value:DeviceRecord[]|((prev:DeviceRecord[])=>DeviceRecord[]))=>void;notify:(message:string)=>void}) {
  const isStaffManager=role==="Admin"||role==="Super Admin";
  const ownId=role==="Student"?"ONT-26-001":role==="Instructor"?"STF-26-001":role==="Admin"?"STF-26-002":"STF-26-003";
  const ownRecords=records.filter(record=>record.ownerId===ownId);
  const visibleRecords=isStaffManager?records:ownRecords;
  const requestReplacement=(ownerId:string)=>{
    const existing=records.find(record=>record.ownerId===ownerId&&record.status==="Active");
    if(!existing){notify("There is no active registered device to replace. Contact an administrator for help.");return;}
    setRecords(prev=>prev.map(record=>record.id===existing.id?{...record,status:"Replacement requested" as const}:record));
    notify("Phone replacement request submitted in this demo. An administrator must verify your account before approval.");
  };
  const approve=(record:DeviceRecord)=>{
    setRecords(prev=>[
      ...prev.map(item=>item.ownerId===record.ownerId&&item.status==="Replacement requested"?{...item,status:"Revoked" as const}:item),
      {id:"DEV-NEW-"+record.ownerId,owner:record.owner,ownerId:record.ownerId,role:record.role,device:"New phone · awaiting secure sign-in",platform:"Pending",lastSeen:"Not registered yet",status:"Awaiting registration" as const}
    ]);
    notify("Old device revoked. The user can register a replacement after secure account verification.");
  };
  const reject=(record:DeviceRecord)=>{
    setRecords(prev=>prev.map(item=>item.id===record.id?{...item,status:"Request declined" as const}:item));
    notify("Replacement request declined in the local demo.");
  };
  const revoke=(record:DeviceRecord)=>{
    setRecords(prev=>prev.map(item=>item.id===record.id?{...item,status:"Revoked"}:item));
    notify("Device access revoked in the local demo. Server-side revocation is not connected.");
  };
  return <div className="device-management-page">
    <div className="hero-row"><div><span className="page-title">{isStaffManager?"Registered device management":"My registered devices"}</span><span className="page-subtitle">{isStaffManager?"Review registered phones, handle replacement requests and revoke lost devices.":"Review the device linked to your NTrack account and request help when your phone changes."}</span></div>{!isStaffManager&&<Action icon="id" onClick={()=>requestReplacement(ownId)}>Request phone replacement</Action>}</div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Account protection and recovery</strong><span>A replacement request does not automatically trust a new phone. The previous device must be revoked, then the account owner must complete secure sign-in and verification before a replacement can be registered.</span></div><Badge tone="info">Device controls</Badge></div>
    {!isStaffManager&&<div className="card device-help"><SectionTitle title="If your phone is lost or replaced" subtitle="Use this recovery process to protect your attendance account."/><ol><li>Submit a phone replacement request from your signed-in account.</li><li>An authorised administrator reviews the request and verifies account ownership.</li><li>The old device is revoked after approval.</li><li>Sign in on the replacement phone and complete the institution's verification process.</li></ol><p>Students who cannot access their account should contact the institution through its normal support process. Staff can still record attendance using the approved ID-scanning or manual process.</p></div>}
    <div className="card device-list-card"><SectionTitle title={isStaffManager?"Institution device register":"Your device register"} subtitle={isStaffManager?"Device status and recovery actions for institution accounts.":"Only devices linked to your account are shown here."}/>
      {visibleRecords.length===0?<StateBlock icon="id" title="No registered devices" detail="A device will appear after secure registration is enabled."/>:
      <div className="device-record-list">{visibleRecords.map(record=><div className="device-record" key={record.id}><div className="device-record__icon"><Icon name={"id"} size={21}/></div><div className="device-record__main"><strong>{record.owner}</strong><span>{record.ownerId} · {record.role}</span><span>{record.device}</span><small>Last seen: {record.lastSeen}</small></div><div className="device-record__status"><Badge tone={record.status==="Active"?"success":record.status==="Replacement requested"?"warning":record.status==="Revoked"?"danger":"info"}>{record.status}</Badge>{isStaffManager&&<div className="device-record__actions">{record.status==="Replacement requested"?<><Action compact onClick={()=>approve(record)}>Approve replacement</Action><Action compact variant="secondary" onClick={()=>reject(record)}>Decline</Action></>:record.status==="Active"?<Action compact variant="secondary" onClick={()=>revoke(record)}>Revoke device</Action>:null}</div>}</div></div>)}</div>}
    </div>
    <div className="security-note"><Icon name="alert"/><div><strong>Preview limitation</strong><span>These device records and actions are temporary frontend demo state. Real device registration, trusted-device tokens, email/identity verification, administrator permissions, audit history and revocation must be enforced by the backend. A browser fingerprint or device name alone is not proof of identity.</span></div></div>
  </div>;
}

function RoleSwitcher({ role, onChange, onClose }:{role:Role;onChange:(r:Role)=>void;onClose:()=>void}) {
  return <div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Switch demonstration role</span><span>Frontend preview only. Production roles require backend authorization.</span></div><div className="icon-action" onClick={onClose}><Icon name="close"/></div></div><div className="role-grid">{(["Super Admin","Admin","Instructor","Student"] as Role[]).map(r=><div className={`role-option ${r===role?"active":""}`} key={r} onClick={()=>onChange(r)}><span className="avatar avatar--blue">{users[r].initials}</span><div><strong>{r}</strong><span>{users[r].name}</span></div>{r===role&&<Icon name="check" size={17}/>}</div>)}</div></div></div>;
}


function ShiftConfigurationPage({ shifts, setShifts, notify }:{shifts:TrainingShift[];setShifts:Dispatch<SetStateAction<TrainingShift[]>>;notify:(message:string)=>void}) {
  const [editing,setEditing]=useState<TrainingShift|null>(null);
  const [creating,setCreating]=useState(false);
  const [name,setName]=useState("");
  const [code,setCode]=useState("");
  const [start,setStart]=useState("09:00");
  const [end,setEnd]=useState("12:00");
  const [error,setError]=useState("");
  const activeCount=shifts.filter(s=>s.status==="Active").length;
  const openCreate=()=>{setEditing(null);setName("");setCode("");setStart("09:00");setEnd("12:00");setError("");setCreating(true);};
  const openEdit=(shift:TrainingShift)=>{setEditing(shift);setName(shift.name);setCode(shift.code);setStart(shift.defaultStartTime);setEnd(shift.defaultEndTime);setError("");setCreating(true);};
  const save=()=>{
    const cleanName=name.trim();const cleanCode=code.trim().toUpperCase();
    if(!cleanName||!cleanCode||!start||!end){setError("Complete all required fields.");return;}
    if(end<=start){setError("The default end time must be later than the start time.");return;}
    if(shifts.some(s=>s.id!==editing?.id&&(s.name.toLowerCase()===cleanName.toLowerCase()||s.code.toLowerCase()===cleanCode.toLowerCase()))){setError("A shift with this name or code already exists.");return;}
    if(editing){setShifts(current=>current.map(s=>s.id===editing.id?{...s,name:cleanName,code:cleanCode,defaultStartTime:start,defaultEndTime:end}:s));notify("Shift updated in this preview.");}
    else {const id="SHIFT-"+cleanCode.replace(/[^A-Z0-9]+/g,"-")+"-"+Date.now().toString(36).toUpperCase();setShifts(current=>[...current,{id,name:cleanName,code:cleanCode,defaultStartTime:start,defaultEndTime:end,status:"Active"}]);notify("Shift created in this preview.");}
    setCreating(false);
  };
  const toggle=(shift:TrainingShift)=>{const next=shift.status==="Active"?"Inactive":"Active";setShifts(current=>current.map(s=>s.id===shift.id?{...s,status:next}:s));notify(next==="Active"?"Shift activated.":"Shift deactivated. Existing batch references must be retained.");};
  return <div>
    <div className="hero-row"><div><span className="page-title">Training Shifts</span><span className="page-subtitle">Define institution-wide Morning, Afternoon and Evening shift groups and their general operating windows. Individual class times always come from the timetable.</span></div><Action icon="plus" onClick={openCreate}>Create Shift</Action></div>
    <div className="kpi-grid">
      <Kpi label="Total shifts" value={String(shifts.length)} change="Configured shift definitions" icon="clock" tone="blue"/>
      <Kpi label="Active shifts" value={String(activeCount)} change="Available for new batches" icon="check" tone="green"/>
      <Kpi label="Inactive shifts" value={String(shifts.length-activeCount)} change="Not available for new batches" icon="alert" tone="amber"/>
      <Kpi label="Time rules" value="Flexible" change="Timetable times can differ" icon="calendar" tone="coral"/>
    </div>
    <div className="card directory-card">
      <SectionTitle title="Institution training shifts" subtitle="Deactivate a shift instead of deleting it so historical batch references can remain valid."/>
      <div className="data-table" style={{marginTop:18}}>
        <div className="data-table__head" style={{gridTemplateColumns:"1.1fr 1fr 1fr .8fr 1fr"}}><span>Shift</span><span>Code</span><span>Default time</span><span>Status</span><span>Actions</span></div>
        {shifts.map(shift=><div className="data-table__row" key={shift.id} style={{gridTemplateColumns:"1.1fr 1fr 1fr .8fr 1fr"}}>
          <span className="strong-cell">{shift.name}</span><span>{shift.code}</span><span>{shift.defaultStartTime} – {shift.defaultEndTime}</span><span><Badge tone={shift.status==="Active"?"success":"neutral"}>{shift.status}</Badge></span>
          <span style={{display:"flex",gap:7,flexWrap:"wrap"}}><Action compact variant="secondary" onClick={()=>openEdit(shift)}>Edit</Action><Action compact variant="secondary" onClick={()=>toggle(shift)}>{shift.status==="Active"?"Deactivate":"Activate"}</Action></span>
        </div>)}
        {shifts.length===0&&<StateBlock icon="clock" title="No shifts configured" detail="Create the first institution shift to make it available for Training Batches."/>}
      </div>
    </div>
    <div className="security-note" style={{marginTop:16}}><Icon name="alert"/><div><strong>Important: shifts are defaults, not timetable restrictions</strong><span>Admins can use these default times when setting up a Training Batch. The actual timetable remains the source of truth, so a class may be scheduled outside its shift's default hours when needed. Shift changes here are temporary preview data until backend persistence is connected.</span></div></div>
    {creating&&<div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{editing?"Edit Shift":"Create Shift"}</span><span>Define a reusable institution-wide shift.</span></div><div className="icon-action" role="button" tabIndex={0} onClick={()=>setCreating(false)}><Icon name="close"/></div></div>
      <Field label="Shift name" value={name} placeholder="e.g. Weekend Session" onChange={setName}/>
      <Field label="Unique code" value={code} placeholder="e.g. WEEKEND" onChange={setCode}/>
      <div className="form-grid"><label className="field"><span>Default start time</span><input className="field__control" type="time" value={start} onChange={e=>setStart(e.target.value)}/></label><label className="field"><span>Default end time</span><input className="field__control" type="time" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
      {error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}
      <div className="modal__actions"><Action variant="secondary" onClick={()=>setCreating(false)}>Cancel</Action><Action onClick={save}>{editing?"Save changes":"Create Shift"}</Action></div>
    </div></div>}
  </div>;
}


function InstructorWorkspacePage({ page, notify }: { page: string; notify: (message: string) => void }) {
  const [workspace, setWorkspace] = useState<InstructorWorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionStatusFilter, setSessionStatusFilter] = useState("All sessions");
  const [studentSearch, setStudentSearch] = useState("");
  const [studentStatusFilter, setStudentStatusFilter] = useState("All statuses");
  const [courseSearch, setCourseSearch] = useState("");
  const [courseStatusFilter, setCourseStatusFilter] = useState("All statuses");
  const [attendanceSearch, setAttendanceSearch] = useState("");
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState("All statuses");
  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const { data, error: sessionError } = await getSupabaseClient().auth.getSession();
      if (sessionError) throw sessionError;
      if (!data.session?.access_token) throw new Error("Your session has expired. Please sign in again.");
      setWorkspace(await getInstructorWorkspace(data.session.access_token));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your instructor workspace.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);
  if (loading) return <div className="card"><StateBlock icon="clock" title="Loading your teaching workspace" detail="Checking your active batch assignments and assigned academic records."/></div>;
  if (error || !workspace) return <div className="card"><StateBlock icon="alert" title="Workspace connection needs attention" detail={error || "Your instructor workspace could not be loaded."}/><Action variant="secondary" icon="arrow" onClick={() => void load()}>Retry connection</Action></div>;

  const batches = workspace.batches;
  const allStudents = batches.flatMap(batch => batch.students.map(item => item.student).filter((student): student is NonNullable<typeof student> => Boolean(student)));
  const uniqueStudents = [...new Map(allStudents.map(student => [student.profile_id, student])).values()];
  const sessions = batches.flatMap(batch => batch.sessions.map(session => ({ ...session, batch })));
  const attendanceBySession = new Map<string, number>();
  workspace.attendance.forEach(record => attendanceBySession.set(record.session_id, (attendanceBySession.get(record.session_id) ?? 0) + 1));
  const noAssignments = batches.length === 0;
  const empty = (title: string, detail: string) => <div className="card"><StateBlock icon="calendar" title={title} detail={detail}/></div>;
  const table = (headers: string[], rows: string[][], title: string, detail: string) => rows.length
    ? <div className="card directory-card"><DataTable headers={headers} rows={rows}/></div>
    : empty(title, detail);

  let content: React.ReactNode;
  if (page === "Dashboard") {
    const now = Date.now();
    const timeZone = workspace.organisation.timezone || "Africa/Lagos";
    const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const nameParts = workspace.instructor.full_name.trim().split(/\s+/).filter(Boolean);
    const firstNamePart = /^(mr\.?|mrs\.?|ms\.?|miss|dr\.?)$/i.test(nameParts[0] || "") ? nameParts[1] : nameParts[0];
    const instructorFirstName = firstNamePart ? firstNamePart.charAt(0).toUpperCase() + firstNamePart.slice(1) : "Instructor";
    const upcomingSessions = sessions
      .filter(item => ["scheduled", "open"].includes(item.status) && new Date(item.ends_at).getTime() >= now)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const attendanceSessionIds = new Set(sessions
      .filter(item => new Date(item.starts_at).getTime() <= now)
      .map(item => item.id));
    const recordedAttendance = workspace.attendance.filter(record => attendanceSessionIds.has(record.session_id));
    const presentCount = recordedAttendance.filter(record => record.attendance_status === "present").length;
    const lateCount = recordedAttendance.filter(record => record.attendance_status === "late").length;
    const absentCount = recordedAttendance.filter(record => record.attendance_status === "absent").length;
    const attendanceRate = recordedAttendance.length
      ? ((presentCount + lateCount) / recordedAttendance.length * 100).toFixed(1) + "%"
      : "—";
    const formatSessionTime = (value: string) => new Date(value).toLocaleString("en-NG", {
      timeZone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    });
    content = <div className="instructor-dashboard-page">
      <div className="instructor-welcome">
        <div><span className="instructor-welcome__eyebrow">Instructor workspace</span><h1>{greeting}, {instructorFirstName}</h1><p>Your assigned teaching activity and student attendance at a glance.</p></div>
        <span className="instructor-welcome__mark">nTells</span>
      </div>
      <div className="card instructor-overview-card">
        <div className="instructor-overview-heading"><div><span className="section-title__main">Teaching overview</span><span className="page-subtitle">{workspace.instructor.department || "Instructor"} · {workspace.organisation.name}</span></div><Badge tone="success">Verified instructor</Badge></div>
        <div className="instructor-summary-grid">
          <div><strong>{batches.length}</strong><span className="page-subtitle">Assigned sections</span></div>
          <div><strong>{uniqueStudents.length}</strong><span className="page-subtitle">Assigned students</span></div>
          <div><strong>{upcomingSessions.length}</strong><span className="page-subtitle">Upcoming sessions</span></div>
          <div><strong>{attendanceRate}</strong><span className="page-subtitle">Student attendance rate</span></div>
        </div>
      </div>
      <div className="analytics-grid">
        <div className="card instructor-upcoming-card">
          <SectionTitle title="Upcoming teaching sessions" subtitle="Your next scheduled classes, based on the institution's time zone."/>
          <div className="instructor-upcoming-list">
            {upcomingSessions.slice(0, 4).map(item => <div className="instructor-session-card" key={item.id}>
              <div className="instructor-session-date"><Icon name="calendar" size={19}/></div>
              <div className="instructor-session-main">
                <strong>{item.batch.course?.title || "Class session"}</strong>
                <span className="instructor-session-code">{item.batch.course?.code || "Course"} · {item.batch.display_name || item.batch.batch_code}</span>
                <span className="instructor-session-time"><Icon name="clock" size={13}/>{formatSessionTime(item.starts_at)}</span>
              </div>
              <Badge tone={item.status === "open" ? "success" : "info"}>{item.status === "open" ? "In progress" : "Scheduled"}</Badge>
            </div>)}
            {!upcomingSessions.length && <StateBlock icon="calendar" title="No upcoming sessions" detail={noAssignments ? "Your upcoming classes will appear here after an Admin assigns you to a section and publishes its timetable." : "There are no scheduled or active sessions in your current teaching assignments."}/>}
          </div>
        </div>
        <div className="card instructor-overview-card">
          <SectionTitle title="Student attendance snapshot" subtitle="Saved student attendance for sessions that have started."/>
          <div className="instructor-overview-rate">
            <div><span>Present + late</span><strong>{attendanceRate}</strong></div>
            <span className="instructor-overview-rate-note">{recordedAttendance.length} recorded student entries</span>
            <div className="instructor-overview-progress" role="presentation"><span style={{width: attendanceRate === "—" ? "0%" : attendanceRate}}/></div>
          </div>
          <div className="instructor-overview-stats">
            <div><span>Present</span><strong>{presentCount}</strong></div>
            <div><span>Late</span><strong>{lateCount}</strong></div>
            <div><span>Absent</span><strong>{absentCount}</strong></div>
          </div>
          {!recordedAttendance.length && <div className="data-note">Attendance figures will appear after records are saved for your classes.</div>}
        </div>
      </div>
      <div className="card directory-card">
        <SectionTitle title="Your assigned sections" subtitle="Only active teaching assignments linked to your instructor account are shown."/>
        {noAssignments
          ? <StateBlock icon="book" title="No teaching assignments yet" detail="Your Admin will assign one or more active sections to your instructor account. Your courses, students and timetable will appear here automatically."/>
          : <DataTable headers={["Course","Section","Shift","Students","Status"]} rows={batches.map(batch => [batch.course?.code ? batch.course.code + " · " + (batch.course.title || "") : "Course details unavailable", batch.display_name || batch.batch_code, batch.shift?.name || "—", String(batch.students.length), batch.status.replaceAll("_", " ")])}/>}
      </div>
    </div>;
  } else if (page === "My Courses") {
    const matchingBatches = batches.filter(batch => {
      const status = batch.status.toLowerCase();
      const statusMatches = courseStatusFilter === "All statuses"
        || (courseStatusFilter === "Active" && status === "active")
        || (courseStatusFilter === "Completed" && status === "completed")
        || (courseStatusFilter === "Other" && status !== "active" && status !== "completed");
      const searchText = [
        batch.course?.code || "",
        batch.course?.title || "",
        batch.display_name || "",
        batch.batch_code,
        batch.shift?.name || "",
        batch.status,
      ].join(" ").toLowerCase();
      return statusMatches && searchText.includes(courseSearch.trim().toLowerCase());
    });
    const courseGroups = matchingBatches.reduce<Array<{ key: string; course: InstructorBatch["course"]; batches: InstructorBatch[] }>>((groups, batch) => {
      const key = batch.course?.id || batch.course?.code || batch.id;
      const existing = groups.find(group => group.key === key);
      if (existing) existing.batches.push(batch);
      else groups.push({ key, course: batch.course, batches: [batch] });
      return groups;
    }, []);
    const assignedCourseCount = new Set(batches.map(batch => batch.course?.id || batch.course?.code || batch.id)).size;
    const activeBatchCount = batches.filter(batch => batch.status === "active").length;
    const courseCard = (group: typeof courseGroups[number]) => (
      <div className="card instructor-course-card" key={group.key}>
        <div className="instructor-course-card__head">
          <div>
            <span className="instructor-course-code">{group.course?.code || "Course code unavailable"}</span>
            <h3>{group.course?.title || "Course details unavailable"}</h3>
          </div>
          <Badge tone="info">{group.batches.length} {group.batches.length === 1 ? "section" : "sections"}</Badge>
        </div>
        <div className="instructor-course-sections">
          {group.batches.map(batch => (
            <div className="instructor-course-section" key={batch.id}>
              <div className="instructor-course-section__top">
                <div><strong>{batch.display_name || batch.batch_code}</strong><span>{batch.batch_code}</span></div>
                <Badge tone={batch.status === "active" ? "success" : batch.status === "completed" ? "neutral" : "warning"}>{batch.status.replaceAll("_", " ")}</Badge>
              </div>
              <div className="instructor-course-meta">
                <div><span>Shift</span><strong>{batch.shift?.name || "Not set"}</strong></div>
                <div><span>Students</span><strong>{batch.students.length}</strong></div>
                <div><span>Timetable</span><strong>{batch.timetable.length} {batch.timetable.length === 1 ? "item" : "items"}</strong></div>
              </div>
              <div className="instructor-course-dates">{batch.starts_on || "Start date not set"} – {batch.ends_on || "End date not set"}</div>
            </div>
          ))}
        </div>
      </div>
    );
    content = <div className="instructor-courses-page">
      <div className="hero-row">
        <div><span className="page-title">My Courses</span><span className="page-subtitle">Courses and sections assigned to your instructor account.</span></div>
        <Badge tone="success">Assigned scope</Badge>
      </div>
      <div className="instructor-summary-grid">
        <div><strong>{assignedCourseCount}</strong><span className="page-subtitle">Assigned courses</span></div>
        <div><strong>{batches.length}</strong><span className="page-subtitle">Assigned sections</span></div>
        <div><strong>{activeBatchCount}</strong><span className="page-subtitle">Active sections</span></div>
        <div><strong>{uniqueStudents.length}</strong><span className="page-subtitle">Assigned students</span></div>
      </div>
      <div className="status-banner"><Icon name="shield"/><div><strong>Your teaching assignments</strong><span>Only courses and sections returned for your authenticated instructor account are displayed. This page is read-only.</span></div><Badge tone="success">Read only</Badge></div>
      <div className="toolbar card">
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search assigned courses" placeholder="Search course, code, section or shift…" value={courseSearch} onChange={event => setCourseSearch(event.target.value)}/></div>
        <SelectControl label="Section status" options={["All statuses","Active","Completed","Other"]} value={courseStatusFilter} onChange={setCourseStatusFilter}/>
      </div>
      {courseGroups.length
        ? <div className="instructor-course-list">{courseGroups.map(courseCard)}</div>
        : <div className="card"><StateBlock icon="book" title={batches.length ? "No matching courses" : "No courses assigned yet"} detail={batches.length ? "Try another search term or section status." : "Your courses will appear here when an Admin assigns you to a training section."}/></div>}
    </div>;
  } else if (page === "My Students") {
    const assignedStudentRows = batches.flatMap(batch => batch.students
      .filter(item => item.student)
      .map(item => {
        const student = item.student!;
        const records = workspace.attendance.filter(record => record.student_profile_id === student.profile_id);
        const present = records.filter(record => record.attendance_status === "present").length;
        const late = records.filter(record => record.attendance_status === "late").length;
        const absent = records.filter(record => record.attendance_status === "absent").length;
        return {
          studentId: student.student_number,
          name: student.full_name || "Name unavailable",
          email: student.email || "—",
          course: batch.course?.code ? batch.course.code + " · " + (batch.course.title || "") : "Course not available",
          section: batch.display_name || batch.batch_code,
          status: student.status || "Unknown",
          attendance: `Present ${present} · Late ${late} · Absent ${absent}`,
          searchText: [student.student_number, student.full_name || "", student.email || "", batch.course?.code || "", batch.course?.title || "", batch.display_name || batch.batch_code, student.status || ""].join(" ").toLowerCase(),
        };
      }));
    const filteredStudentRows = assignedStudentRows.filter(row =>
      (studentStatusFilter === "All statuses" || row.status.toLowerCase() === studentStatusFilter.toLowerCase()) &&
      row.searchText.includes(studentSearch.trim().toLowerCase())
    );
    const uniqueAssignedStudentCount = new Set(assignedStudentRows.map(row => row.studentId)).size;
    const exportStudents = () => {
      const headers = ["Student ID","Student","Email","Course","Section","Enrolment status","Attendance summary"];
      const csvCell = (value: string) => '"' + value.replaceAll('"', '""') + '"';
      const csv = [headers, ...filteredStudentRows.map(row => [row.studentId,row.name,row.email,row.course,row.section,row.status,row.attendance])]
        .map(row => row.map(csvCell).join(",")).join("\n");
      downloadFile("my-assigned-students.csv", csv);
    };
    content = <div className="instructor-students-page">
      <div className="hero-row">
        <div><span className="page-title">My Students</span><span className="page-subtitle">Students enrolled in your assigned teaching sections. This directory is read-only.</span></div>
        <Action variant="secondary" icon="download" onClick={exportStudents} disabled={filteredStudentRows.length === 0}>Export CSV</Action>
      </div>
      <div className="instructor-summary-grid">
        <div><strong>{uniqueAssignedStudentCount}</strong><span className="page-subtitle">Assigned students</span></div>
        <div><strong>{assignedStudentRows.length}</strong><span className="page-subtitle">Section enrolments</span></div>
        <div><strong>{filteredStudentRows.length}</strong><span className="page-subtitle">Matching records</span></div>
      </div>
      <div className="status-banner"><Icon name="shield"/><div><strong>Assigned students only</strong><span>Records are returned by the authenticated instructor workspace and are limited to your teaching assignments. Student profiles and enrolments cannot be edited here.</span></div><Badge tone="success">Read only</Badge></div>
      <div className="toolbar card">
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search assigned students" placeholder="Search student, ID, email, course or section…" value={studentSearch} onChange={event => setStudentSearch(event.target.value)}/></div>
        <SelectControl label="Enrolment status" options={["All statuses","Active","Inactive","Completed","Pending"]} value={studentStatusFilter} onChange={setStudentStatusFilter}/>
      </div>
      <div className="card directory-card">
        <SectionTitle title="Assigned student directory" subtitle="A student may appear more than once when enrolled in multiple sections assigned to you."/>
        {filteredStudentRows.length
          ? <DataTable headers={["Student ID","Student","Email","Course","Section","Enrolment","Attendance summary"]} rows={filteredStudentRows.map(row => [row.studentId,row.name,row.email,row.course,row.section,row.status,row.attendance])}/>
          : <StateBlock icon="users" title={assignedStudentRows.length ? "No matching students" : "No assigned students yet"} detail={assignedStudentRows.length ? "Try a different search term or enrolment status." : "Students will appear here when they are actively enrolled in one of your assigned teaching sections."}/>}
      </div>
    </div>;
  } else if (page === "My Timetable") {
    const timetableItems = batches.flatMap(batch => batch.timetable.map(item => ({ ...item, batch })));
    const dayNames = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
    const dayLabel = (item: typeof timetableItems[number]) => item.one_time_date
      ? new Date(item.one_time_date + "T00:00:00").toLocaleDateString("en-NG",{day:"numeric",month:"short",year:"numeric"})
      : (item.weekday_numbers || []).map(day => dayNames[day - 1]).filter(Boolean).join(", ") || "Days not set";
    content = <div className="instructor-timetable-page">
      <div className="hero-row"><div><span className="page-title">My Timetable</span><span className="page-subtitle">Published class schedules for your assigned sections.</span></div><Badge tone="success">Assigned schedule</Badge></div>
      <div className="instructor-summary-grid">
        <div><strong>{timetableItems.length}</strong><span className="page-subtitle">Published timetable items</span></div>
        <div><strong>{new Set(timetableItems.map(item => item.batch.id)).size}</strong><span className="page-subtitle">Sections scheduled</span></div>
        <div><strong>{new Set(timetableItems.map(item => item.room).filter(Boolean)).size}</strong><span className="page-subtitle">Teaching rooms</span></div>
      </div>
      {timetableItems.length ? <div className="instructor-timetable-list">{timetableItems.map(item => <div className="card instructor-timetable-card" key={item.id}>
        <div className="instructor-timetable-card__time"><span>{item.start_time}</span><span>to</span><strong>{item.end_time}</strong></div>
        <div className="instructor-timetable-card__details">
          <strong>{item.title}</strong><span>{item.batch.course?.code || "Course"} · {item.batch.course?.title || "Course details unavailable"}</span>
          <div className="instructor-timetable-card__meta"><span><Icon name="users" size={13}/>{item.batch.display_name || item.batch.batch_code}</span><span><Icon name="calendar" size={13}/>{dayLabel(item)}</span><span>{item.room || "Room not set"}</span><span>{item.delivery_mode === "online" ? "Online" : item.delivery_mode === "hybrid" ? "Hybrid" : "In person"}</span></div>{(item.delivery_mode === "online" || item.delivery_mode === "hybrid") && item.meeting_url && <a href={item.meeting_url} target="_blank" rel="noopener noreferrer" className="instructor-timetable-meeting-link">Open online class</a>}
        </div>
      </div>)}</div> : <div className="card"><StateBlock icon="calendar" title="No published timetable yet" detail="Your timetable will appear here when an Admin publishes schedules for your assigned sections."/></div>}
    </div>;
  } else if (page === "My Class Sections") {
    const activeSections = batches.filter(batch => batch.status === "active");
    const completedSections = batches.filter(batch => batch.status === "completed");
    const historicalSections = batches.filter(batch => ["cancelled", "archived"].includes(batch.status));
    const assignedCourses = [...new Map(batches.filter(batch => batch.course).map(batch => [batch.course!.id, batch.course!])).values()];
    const sectionCard = (batch: InstructorBatch) => <div className="card" key={batch.id} style={{padding:16}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:12,flexWrap:"wrap"}}>
        <div><strong>{batch.display_name || batch.batch_code}</strong><div className="page-subtitle">{batch.batch_code}</div></div>
        <Badge tone={batch.status === "active" ? "success" : batch.status === "completed" ? "neutral" : "warning"}>{batch.status.replaceAll("_"," ")}</Badge>
      </div>
      <div style={{marginTop:12,display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:10}}>
        <div><span className="page-subtitle">Course</span><strong style={{display:"block"}}>{batch.course?.code || "—"} · {batch.course?.title || "Course details unavailable"}</strong></div>
        <div><span className="page-subtitle">Shift</span><strong style={{display:"block"}}>{batch.shift?.name || "Not set"}</strong></div>
        <div><span className="page-subtitle">Assigned students</span><strong style={{display:"block"}}>{batch.students.length}</strong></div>
        <div><span className="page-subtitle">Published timetable</span><strong style={{display:"block"}}>{batch.timetable.length} item(s)</strong></div>
      </div>
      <div className="page-subtitle" style={{marginTop:10}}> {batch.starts_on || "Start date not set"} – {batch.ends_on || "End date not set"}</div>
    </div>;
    content = <div style={{display:"grid",gap:16}}>
      <div className="card directory-card">
        <SectionTitle title="Sections overview" subtitle="A summary of the sections, courses and students assigned to your instructor account."/>
        <div className="instructor-summary-grid" style={{marginTop:14}}>
          <div><strong>{batches.length}</strong><span className="page-subtitle">Assigned sections</span></div>
          <div><strong>{activeSections.length}</strong><span className="page-subtitle">Active sections</span></div>
          <div><strong>{assignedCourses.length}</strong><span className="page-subtitle">Assigned classes / courses</span></div>
          <div><strong>{uniqueStudents.length}</strong><span className="page-subtitle">Assigned students</span></div>
          <div><strong>{completedSections.length}</strong><span className="page-subtitle">Completed sections</span></div>
        </div>
      </div>
      <div className="card directory-card">
        <SectionTitle title="Active assigned sections" subtitle="Your current teaching responsibilities are shown first."/>
        {activeSections.length ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12,marginTop:12}}>{activeSections.map(sectionCard)}</div> : <StateBlock icon="book" title="No active sections assigned" detail="Your active sections will appear here when an Admin assigns you to an active section."/>}
      </div>
      <div className="card directory-card">
        <SectionTitle title="Completed sections" subtitle="Sections whose teaching period has been completed."/>
        {completedSections.length ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12,marginTop:12}}>{completedSections.map(sectionCard)}</div> : <StateBlock icon="check" title="No completed sections" detail="Completed sections will appear here when one of your assigned sections is marked completed."/>}
      </div>
      <div className="card directory-card">
        <SectionTitle title="Section history" subtitle="Cancelled and archived assignments are retained here for reference."/>
        {historicalSections.length ? <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))",gap:12,marginTop:12}}>{historicalSections.map(sectionCard)}</div> : <StateBlock icon="clock" title="No section history" detail="Cancelled or archived sections will appear here when available."/>}
      </div>
    </div>;
  } else if (page === "Class Sessions") {
    const now = Date.now();
    const sessionStatus = (status: string) => status.toLowerCase().replaceAll("_", " ");
    const isCompleted = (item: typeof sessions[number]) => ["finalized", "completed"].includes(item.status.toLowerCase());
    const isCancelled = (item: typeof sessions[number]) => item.status.toLowerCase() === "cancelled";
    const isInProgress = (item: typeof sessions[number]) => item.status.toLowerCase() === "open";
    const upcomingSessions = sessions.filter(item => !isCompleted(item) && !isCancelled(item) && new Date(item.starts_at).getTime() > now);
    const inProgressSessions = sessions.filter(isInProgress);
    const completedSessions = sessions.filter(isCompleted);
    const visibleSessions = sessions.filter(item => {
      const status = item.status.toLowerCase();
      const statusMatches = sessionStatusFilter === "All sessions"
        || (sessionStatusFilter === "Upcoming" && upcomingSessions.some(session => session.id === item.id))
        || (sessionStatusFilter === "In progress" && isInProgress(item))
        || (sessionStatusFilter === "Completed" && isCompleted(item))
        || (sessionStatusFilter === "Cancelled" && isCancelled(item));
      const searchText = [
        item.batch.course?.code || "",
        item.batch.course?.title || "",
        item.batch.display_name || "",
        item.batch.batch_code,
        item.session_date,
        item.status,
      ].join(" ").toLowerCase();
      return statusMatches && searchText.includes(sessionSearch.trim().toLowerCase());
    });
    const selectedSession = visibleSessions.find(item => item.id === selectedSessionId)
      ?? visibleSessions[0]
      ?? sessions.find(item => item.id === selectedSessionId)
      ?? null;
    const studentById = new Map(uniqueStudents.map(student => [student.profile_id, student]));
    const selectedAttendance = selectedSession
      ? workspace.attendance.filter(record => record.session_id === selectedSession.id).map(record => {
          const student = studentById.get(record.student_profile_id);
          return [
            student?.student_number || "—",
            student?.full_name || "Student record unavailable",
            record.attendance_status.charAt(0).toUpperCase() + record.attendance_status.slice(1),
            record.check_in_at ? new Date(record.check_in_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: workspace.organisation.timezone }) : "—",
            record.check_out_at ? new Date(record.check_out_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: workspace.organisation.timezone }) : "—",
          ];
        })
      : [];
    const statusTone = (status: string): "success" | "danger" | "neutral" | "warning" =>
      status === "open" ? "success" : status === "cancelled" ? "danger" : ["finalized", "completed"].includes(status) ? "neutral" : "warning";
    content = <div className="instructor-session-workspace">
      <div className="instructor-summary-grid instructor-session-overview">
        <div><strong>{sessions.length}</strong><span className="page-subtitle">Total assigned sessions</span></div>
        <div><strong>{upcomingSessions.length}</strong><span className="page-subtitle">Upcoming sessions</span></div>
        <div><strong>{inProgressSessions.length}</strong><span className="page-subtitle">In progress</span></div>
        <div><strong>{completedSessions.length}</strong><span className="page-subtitle">Completed sessions</span></div>
      </div>
      <div className="status-banner"><Icon name="shield"/><div><strong>Your assigned sessions only</strong><span>Sessions and attendance registers are limited to your authenticated teaching assignments. Attendance records on this page are read-only.</span></div><Badge tone="success">Read only</Badge></div>
      <div className="toolbar card instructor-session-toolbar">
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search class sessions" placeholder="Search course, section or date…" value={sessionSearch} onChange={event => setSessionSearch(event.target.value)}/></div>
        <SelectControl label="Session status" options={["All sessions","Upcoming","In progress","Completed","Cancelled"]} value={sessionStatusFilter} onChange={setSessionStatusFilter}/>
      </div>
      <div className="session-management-grid">
        <div className="card directory-card instructor-session-list-card">
          <SectionTitle title="Scheduled class sessions" subtitle="Select a session to view its schedule and attendance register."/>
          {visibleSessions.length ? visibleSessions.map(item => <button type="button" className={`session-manage-row ${selectedSession?.id === item.id ? "selected" : ""}`} key={item.id} onClick={() => setSelectedSessionId(item.id)}>
            <span className="session-manage-copy">
              <strong>{item.batch.course?.code || "Course"} · {item.batch.display_name || item.batch.batch_code}</strong>
              <span>{new Date(item.starts_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: workspace.organisation.timezone })}</span>
              <small>{item.batch.course?.title || "Course title unavailable"}</small>
            </span>
            <Badge tone={statusTone(item.status)}>{sessionStatus(item.status)}</Badge>
          </button>) : <StateBlock icon="calendar" title={sessions.length ? "No matching sessions" : "No class sessions yet"} detail={sessions.length ? "Try another search or status filter." : "Sessions will appear here when they are generated from your published timetable."}/>}
        </div>
        <div className="card session-detail-card">
          <SectionTitle title="Session details" subtitle={selectedSession?.session_date || "Select a session"}/>
          {selectedSession ? <>
            <div className="session-detail-course">
              <strong>{selectedSession.batch.course?.title || selectedSession.batch.course?.code || "Course"}</strong>
              <span>{selectedSession.batch.course?.code || "Course code unavailable"} · {selectedSession.batch.display_name || selectedSession.batch.batch_code} · {selectedSession.batch.shift?.name || "Shift not set"}</span>
              <Badge tone={statusTone(selectedSession.status)}>{sessionStatus(selectedSession.status)}</Badge>
            </div>
            <div className="session-detail-stats">
              <div><strong>{selectedSession.batch.students.length}</strong><span>Assigned students</span></div>
              <div><strong>{attendanceBySession.get(selectedSession.id) ?? 0}</strong><span>Attendance records</span></div>
              <div><strong>{selectedSession.attendance_finalized_at ? "Yes" : "No"}</strong><span>Finalised</span></div>
            </div>
            <div className="data-note"><Icon name="clock" size={15}/> {new Date(selectedSession.starts_at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: workspace.organisation.timezone })} – {new Date(selectedSession.ends_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: workspace.organisation.timezone })} · {workspace.organisation.timezone}</div>
            <SectionTitle title="Session attendance register" subtitle="Read-only attendance entries recorded for this particular session."/>
            {selectedAttendance.length ? <DataTable headers={["Student ID","Student","Status","Check-in","Check-out"]} rows={selectedAttendance}/> : <StateBlock icon="users" title="No attendance recorded" detail="Student attendance will appear here after a verified check-in or authorised staff entry."/>}
          </> : <StateBlock icon="calendar" title="Select a class session" detail="Choose one of your assigned sessions to inspect its attendance register."/>}
        </div>
      </div>
    </div>;
  } else if (page === "Student Attendance") {
    const studentMap = new Map(uniqueStudents.map(student => [student.profile_id, student]));
    const sessionMap = new Map(sessions.map(session => [session.id, session]));
    const attendanceStatuses = workspace.attendance.map(record => record.attendance_status.toLowerCase());
    const countStatus = (status: string) => attendanceStatuses.filter(value => value === status).length;
    const visibleAttendance = workspace.attendance.filter(record => {
      const student = studentMap.get(record.student_profile_id);
      const session = sessionMap.get(record.session_id);
      const status = record.attendance_status.toLowerCase();
      const statusMatches = attendanceStatusFilter === "All statuses" || status === attendanceStatusFilter.toLowerCase();
      const searchText = [
        student?.student_number || "",
        student?.full_name || "",
        session?.batch.course?.code || "",
        session?.batch.course?.title || "",
        session?.batch.display_name || "",
        session?.batch.batch_code || "",
        session?.session_date || "",
        status,
      ].join(" ").toLowerCase();
      return statusMatches && searchText.includes(attendanceSearch.trim().toLowerCase());
    });
    const attendanceRows = visibleAttendance.map(record => {
      const student = studentMap.get(record.student_profile_id);
      const session = sessionMap.get(record.session_id);
      return [
        student?.student_number || "—",
        student?.full_name || "Student record unavailable",
        session?.batch.course?.title || session?.batch.course?.code || "Session unavailable",
        session?.batch.display_name || session?.batch.batch_code || "—",
        session?.session_date || "—",
        record.attendance_status.charAt(0).toUpperCase() + record.attendance_status.slice(1),
        record.check_in_at ? new Date(record.check_in_at).toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: workspace.organisation.timezone }) : "—",
      ];
    });
    content = <>
      <div className="instructor-summary-grid instructor-session-overview">
        <div><strong>{workspace.attendance.length}</strong><span className="page-subtitle">Total records</span></div>
        <div><strong>{countStatus("present")}</strong><span className="page-subtitle">Present</span></div>
        <div><strong>{countStatus("late")}</strong><span className="page-subtitle">Late</span></div>
        <div><strong>{countStatus("absent")}</strong><span className="page-subtitle">Absent</span></div>
      </div>
      <div className="status-banner"><Icon name="shield"/><div><strong>Assigned-class attendance</strong><span>These records belong only to your assigned teaching sections. This page is read-only; attendance changes must be made through the authorised session workflow.</span></div><Badge tone="success">Read only</Badge></div>
      <div className="toolbar card instructor-session-toolbar">
        <div className="search editable"><Icon name="search" size={17}/><input aria-label="Search attendance records" placeholder="Search student, course, section or date…" value={attendanceSearch} onChange={event => setAttendanceSearch(event.target.value)}/></div>
        <SelectControl label="Attendance status" options={["All statuses","Present","Late","Absent"]} value={attendanceStatusFilter} onChange={setAttendanceStatusFilter}/>
      </div>
      {attendanceRows.length
        ? <div className="card directory-card"><DataTable headers={["Student ID","Student","Course","Section","Session date","Status","Check-in"]} rows={attendanceRows}/></div>
        : empty(workspace.attendance.length ? "No matching attendance records" : "No attendance records yet", workspace.attendance.length ? "Try a different search term or status filter." : "Attendance will appear here after students check in to your assigned class sessions.")}
    </>;
  } else if (page === "Attendance History") {
    const sessionMap = new Map(sessions.map(item => [item.id, item]));
    const studentMap = new Map(uniqueStudents.map(student => [student.profile_id, student]));
    content = table(["Date","Student","Status","Check-in","Check-out"], workspace.attendance.map(record => {
      const session = sessionMap.get(record.session_id);
      const student = studentMap.get(record.student_profile_id);
      return [session?.session_date || "—", student?.full_name || student?.student_number || "Student", record.attendance_status, record.check_in_at ? new Date(record.check_in_at).toLocaleTimeString() : "—", record.check_out_at ? new Date(record.check_out_at).toLocaleTimeString() : "—"];
    }), "No attendance history", "Attendance records for your assigned class sessions will appear here.");
  } else if (page === "Student Approvals") {
    content = <StudentApprovalsPage role="Instructor" notify={notify}/>;
  } else if (page === "Institution QR Poster") {
    content = <InstitutionQrPosterLivePage role="Instructor" notify={notify}/>;
  } else {
    const messages: Record<string, [string,string]> = {
      "QR Attendance Scanner": ["Scanner not ready yet", "The secure instructor attendance scanner will be enabled when your first class session is assigned and the live attendance workflow is connected."],
      "Manual Attendance": ["Manual attendance is not available yet", "Attendance can only be recorded against a verified, assigned class session. This action will be enabled with the live attendance workflow."],
      "My Digital ID": ["Instructor ID card connection pending", "Your verified staff identity is available. The digital ID card will appear here when the live staff ID-card workflow is connected."],
      "My Devices": ["No registered devices", "Your registered instructor devices will appear here after device management is connected."],
      "Reports": ["No teaching reports yet", "Reports will appear when attendance and class-session records are available."],
      "Notifications": ["No new notifications", "There are no instructor notifications to display right now."],
    };
    const [title, detail] = messages[page] || ["Workspace section not available", "This section will be connected to your assigned academic records."];
    content = empty(title, detail);
  }

  const localHour = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: workspace.organisation.timezone || "Africa/Lagos" }).format(new Date()));
  const greeting = localHour >= 5 && localHour < 12 ? "Good morning" : localHour >= 12 && localHour < 17 ? "Good afternoon" : localHour >= 17 && localHour < 21 ? "Good evening" : "Good night";
  const instructorNameParts = workspace.instructor.full_name.trim().split(/\s+/).filter(Boolean);
  const explicitTitle = /^(Mr\.?|Mrs\.?|Ms\.?|Miss|Dr\.?)$/i.test(instructorNameParts[0] || "") ? instructorNameParts.shift() : "";
  const instructorFirstName = instructorNameParts[0] || "Instructor";
  const greetingName = explicitTitle ? `${explicitTitle} ${instructorFirstName}` : instructorFirstName;

  return <div className="instructor-workspace"><div className="hero-row"><div>{page === "Dashboard" ? <><span className="page-title">{greeting}, {greetingName}</span><span className="page-subtitle">Welcome to your nTells teaching dashboard. Here is your teaching overview.</span></> : <><span className="page-title">{page}</span><span className="page-subtitle">Your assigned nTells records only. Access is checked by the server.</span></>}</div><Action variant="secondary" icon="arrow" onClick={() => void load()}>Refresh</Action></div>{content}</div>;
}

export default function App() {
  const [realAccount,setRealAccount]=useState(false);
  const [accountName,setAccountName]=useState("");
  const [liveOverview,setLiveOverview]=useState<InstitutionOverview|null>(null);
  const [liveStudents,setLiveStudents]=useState<InstitutionStudent[]>([]);
  const [liveInstructors,setLiveInstructors]=useState<InstitutionInstructor[]>([]);
  const [workspaceLoading,setWorkspaceLoading]=useState(false);
  const [workspaceError,setWorkspaceError]=useState("");
  const [accountStatus,setAccountStatus]=useState<"approved"|"pending"|"error">("approved");
  const [accountMessage,setAccountMessage]=useState("");
  const [authCallbackError,setAuthCallbackError]=useState("");
  const [googleOnboarding,setGoogleOnboarding]=useState<{fullName:string;email:string}|null>(null);
  const [passwordRecovery,setPasswordRecovery]=useState(false);
  const [signedIn,setSignedIn]=useState(false);
  const [role,setRole]=useState<Role>("Admin");
  const [active,setActive]=useState("Dashboard");
  const [mobileOpen,setMobileOpen]=useState(false);
  const [scannerOpen,setScannerOpen]=useState(false);
  const [scannerSessionId,setScannerSessionId]=useState("");
  const [offlineOpen,setOfflineOpen]=useState(false);
  const [toast,setToast]=useState("");
  const [attendanceAudit,setAttendanceAudit]=useState<AttendanceAuditEntry[]>([]);
  const [timetableEntries,setTimetableEntries]=useState<TimetableEntry[]>(seedTimetable);
  const [sessions,setSessions]=useState<DemoSession[]>(initialSessions);
  const [attendanceRecords,setAttendanceRecords]=useState<AttendanceRecord[]>(attendanceStudents);
  const [profilePhotos,setProfilePhotos]=useState<Partial<Record<Role,string>>>({});
  const [idApprovals,setIdApprovals]=useState<IdApprovalRecord[]>(initialIdApprovals);
  const [deviceRecords,setDeviceRecords]=useState<DeviceRecord[]>(initialDeviceRecords);
  const [trainingShifts,setTrainingShifts]=useState<TrainingShift[]>(initialTrainingShifts);
  const [trainingBatches,setTrainingBatches]=useState<TrainingBatch[]>(initialTrainingBatches);
  const [batchInstructorAssignments,setBatchInstructorAssignments]=useState<TrainingBatchInstructorAssignment[]>(initialBatchInstructorAssignments);
  const [academicInstructors,setAcademicInstructors]=useState<AcademicInstructor[]>(initialAcademicInstructors);
  useEffect(()=>{const sync=()=>setSessions(previous=>{const now=new Date();const next=buildTodaySessions(timetableEntries,previous,now);const newlyFinalised=next.filter(session=>session.autoManaged&&session.status==="Finalised"&&previous.some(old=>old.id===session.id&&old.status!=="Finalised"));if(newlyFinalised.length){const ids=new Set(newlyFinalised.flatMap(enrolledDemoIds));setAttendanceRecords(records=>records.map(record=>ids.has(record.id)&&record.status==="Pending"?{...record,status:"Absent"}:record));setAttendanceAudit(audit=>[...newlyFinalised.map(session=>({timestamp:now.toLocaleString(),actor:"NTrack system",action:"Automatic session finalisation",student:session.course+" · "+session.section,before:"Closing",after:"Finalised",reason:"Timetable end time plus 15-minute close-out window elapsed."})),...audit]);}return next;});sync();const timer=window.setInterval(sync,30000);return()=>window.clearInterval(timer);},[timetableEntries]);
  const nav = navByRole[role];
  const user=realAccount
    ? { ...users[role], name: accountName || users[role].name, initials: (accountName || users[role].name).split(/\\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join("").toUpperCase() }
    : users[role];
  const notify=(text:string)=>{setToast(text);window.setTimeout(()=>setToast(""),4200);};
  const loadWorkspace = async (accessToken: string) => {
    setWorkspaceLoading(true);
    setWorkspaceError("");
    try {
      const [overview, students, instructors] = await Promise.all([
        getInstitutionOverview(accessToken),
        listInstitutionStudents(accessToken),
        listInstitutionInstructors(accessToken),
      ]);
      setLiveOverview(overview);
      setLiveStudents(students);
      setLiveInstructors(instructors);
    } catch (cause) {
      setLiveOverview(null);
      setLiveStudents([]);
      setLiveInstructors([]);
      setWorkspaceError(cause instanceof Error ? cause.message : "Unable to load the OnTells workspace.");
    } finally {
      setWorkspaceLoading(false);
    }
  };
  useEffect(() => {
    const refreshDirectory = () => {
      void getSupabaseClient().auth.getSession().then(({ data }) => {
        if (data.session?.access_token) void loadWorkspace(data.session.access_token);
      });
    };
    window.addEventListener("ontells:student-directory-refresh", refreshDirectory);
    return () => window.removeEventListener("ontells:student-directory-refresh", refreshDirectory);
  }, []);

  const handleStudentRegistration = async (registration: { fullName: string; email: string; phone: string; shiftIds: string[]; shiftNames: string[]; password: string }) => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase.auth.signUp({
      email: registration.email.trim().toLowerCase(),
      password: registration.password,
      options: {
        emailRedirectTo: window.location.origin,
        data: {
          full_name: registration.fullName.trim(),
          phone: registration.phone.trim(),
          shift_ids: registration.shiftIds,
          shift_names: registration.shiftNames,
        },
      },
    });
    if (error) throw error;
    if (!data.user) throw new Error("Registration could not be completed. Please try again.");
    if (data.session) {
      setRole("Student");
      setAccountStatus("approved");
      setAccountName(registration.fullName.trim());
      setAccountMessage("");
      setRealAccount(true);
      setSignedIn(true);
    }
    return { emailConfirmationRequired: !data.session };
  };
  const handleSignIn = async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw error;
    // The single auth-state listener below resolves the profile role and opens
    // the matching workspace for password and Google sign-ins alike. Avoid a
    // second profile lookup here, which could race and sign out a valid user.
  };
  const handleGoogleSignIn = async () => {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.href, queryParams: { prompt: "select_account" } } });
    if (error) throw error;
  };
  const handleGoogleStudentOnboarding = async (details: { fullName: string; phone: string; shiftIds: string[] }) => {
    const supabase = getSupabaseClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!sessionData.session?.user) throw new Error("Your Google sign-in session has expired. Please sign in again.");
    const { error } = await supabase.rpc("complete_google_student_onboarding", {
      p_full_name: details.fullName,
      p_phone: details.phone,
      p_shift_ids: details.shiftIds,
    });
    if (error) throw error;
    // Confirm this installation before exposing attendance actions. The device
    // RPC automatically approves new student devices; previously revoked devices
    // remain blocked and are directed to the review workflow.
    let deviceRegistrationMessage = "";
    try {
      await registerCurrentDevice();
    } catch (cause) {
      deviceRegistrationMessage = cause instanceof Error ? cause.message : "Device registration could not be confirmed.";
    }
    setRole("Student");
    setAccountName(details.fullName);
    setAccountStatus("approved");
    setAccountMessage("");
    setGoogleOnboarding(null);
    setAuthCallbackError("");
    setRealAccount(true);
    setSignedIn(true);
    if (deviceRegistrationMessage) notify(`Your account is ready, but this device could not be registered: ${deviceRegistrationMessage} Open My Devices to retry.`);
  };
  const handlePasswordReset = async (email: string) => {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) throw error;
  };
  const handleUpdatePassword = async (password: string) => {
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    // The invitation/recovery callback has been consumed. Remove its one-time
    // URL parameters so a refresh cannot reopen the password setup screen.
    window.history.replaceState(null, "", window.location.pathname);
    await supabase.auth.signOut();
    setPasswordRecovery(false); setRealAccount(false); setSignedIn(false);
  };
  useEffect(() => {
    let active = true;
    let subscription: { unsubscribe: () => void } | undefined;
    let restoringUserId: string | null = null;
    let restoredUserId: string | null = null;

    // Supabase returns provider failures to the app as URL parameters. Surface a
    // safe, actionable message instead of silently leaving the user on login.
    const callbackParams = new URLSearchParams(
      window.location.search.slice(1) + "&" + window.location.hash.slice(1),
    );
    const callbackError = callbackParams.get("error_description") || callbackParams.get("error");
    // Supabase invitation links return a verified session with type=invite.
    // Route successful invitees through the secure password-creation screen.
    if (callbackParams.get("type") === "invite" && !callbackError) setPasswordRecovery(true);
    if (callbackError) {
      const lowerError = callbackError.toLowerCase();
      setAuthCallbackError(
        /invalid_client|client secret|unauthorized_client|unable to exchange external code/.test(lowerError)
          ? "Google sign-in could not be completed because Supabase rejected the configured Google OAuth credential. Your existing OnTells account has not been changed. You can still use password sign-in."
          : /access_denied/.test(lowerError)
            ? "Google sign-in was cancelled. You can try again or use password sign-in."
            : "Google sign-in could not be completed. Please try again later or use password sign-in.",
      );
    }

    const restoreSession = async (session: Session) => {
      const userId = session.user.id;
      if (restoringUserId === userId || restoredUserId === userId) return;
      restoringUserId = userId;
      try {
        const account = await loadSupabaseAccount(userId);
        if (!active) return;
        if (account.role === "Student" && session.user.app_metadata?.provider === "google") {
          const { data: studentProfile, error: studentProfileError } = await getSupabaseClient()
            .from("student_profiles").select("profile_id").eq("profile_id", userId).maybeSingle();
          if (studentProfileError) throw studentProfileError;
          if (!studentProfile) {
            const googleName = account.full_name || session.user.user_metadata?.full_name || session.user.user_metadata?.name || account.email || "";
            setRole("Student");
            setAccountName(googleName);
            setGoogleOnboarding({ fullName: googleName, email: account.email || session.user.email || "" });
            setAccountStatus("approved");
            setAccountMessage("");
            setRealAccount(true);
            setSignedIn(false);
            setAuthCallbackError("");
            restoredUserId = userId;
            return;
          }
        }
        setGoogleOnboarding(null);
        // Wait for device registration to finish before exposing the student
        // attendance workspace. A successful registration is automatically
        // approved for new devices; revoked-device errors remain visible without
        // preventing access to the rest of the account.
        let deviceRegistrationMessage = "";
        try {
          await registerCurrentDevice();
        } catch (cause) {
          deviceRegistrationMessage = cause instanceof Error ? cause.message : "Device registration could not be confirmed.";
        }
        if (!active) return;
        setRole(account.role);
        setAccountStatus(account.status);
        setAccountMessage("");
        setAccountName(account.full_name || account.email || "OnTells user");
        if (account.status === "approved" && (account.role === "Admin" || account.role === "Super Admin")) {
          await loadWorkspace(session.access_token);
        }
        if (!active) return;
        setAuthCallbackError("");
            setRealAccount(true);
        setSignedIn(true);
        if (deviceRegistrationMessage && active) {
          notify(`Your account is signed in, but this device could not be registered: ${deviceRegistrationMessage} Open My Devices to retry.`);
        }
        restoredUserId = userId;
      } catch (cause) {
        if (!active) return;
        setAccountStatus("error");
        setAccountMessage(cause instanceof Error ? cause.message : "Unable to restore your OnTells account.");
        setRealAccount(true);
        setSignedIn(false);
      } finally {
        if (restoringUserId === userId) restoringUserId = null;
      }
    };

    try {
      const supabase = getSupabaseClient();
      const authListener = supabase.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
        if (event === "SIGNED_OUT") {
          restoredUserId = null;
          restoringUserId = null;
          setAuthCallbackError("");
          setRealAccount(false);
          setSignedIn(false);
          setAccountStatus("approved");
          setAccountMessage("");
        }
        if (session?.user && ["INITIAL_SESSION", "SIGNED_IN", "TOKEN_REFRESHED"].includes(event)) {
          const currentSession = session;
          queueMicrotask(() => { if (active) void restoreSession(currentSession); });
        }
      });
      subscription = authListener.data.subscription;

      // getSession covers existing sessions; the auth listener covers OAuth
      // callbacks and sign-ins that complete while this component is mounted.
      void supabase.auth.getSession().then(({ data, error }) => {
        if (error) throw error;
        if (data.session?.user) return restoreSession(data.session);
      }).catch(cause => {
        if (!active) return;
        setAccountStatus("error");
        setAccountMessage(cause instanceof Error ? cause.message : "Unable to restore your OnTells account.");
        setRealAccount(true);
        setSignedIn(false);
      });
    } catch (cause) {
      setAuthCallbackError(cause instanceof Error ? cause.message : "Supabase Auth is not configured for this preview.");
    }
    return () => { active = false; subscription?.unsubscribe(); };
  }, []);
  // Enforce a 30-minute app inactivity timeout for authenticated accounts.
  // This signs out the current browser session locally; it is not a server-side
  // maximum session lifetime and does not revoke other devices or refresh tokens.
  useEffect(() => {
    if (!realAccount || !signedIn || passwordRecovery) return;
    const idleTimeoutMs = 30 * 60 * 1000;
    let timer: number | undefined;
    let expired = false;
    const expireSession = async () => {
      if (expired) return;
      expired = true;
      try {
        await getSupabaseClient().auth.signOut({ scope: "local" });
      } catch {
        // The app still clears its protected workspace if the network is unavailable.
      }
      setRealAccount(false);
      setSignedIn(false);
      setAccountStatus("approved");
      setAccountMessage("");
      setAuthCallbackError("You were signed out after 30 minutes of inactivity. Please sign in again.");
    };
    const resetIdleTimer = () => {
      if (expired) return;
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => { void expireSession(); }, idleTimeoutMs);
    };
    const activityEvents: (keyof WindowEventMap)[] = ["pointerdown", "keydown", "touchstart", "scroll", "wheel"];
    activityEvents.forEach(eventName => window.addEventListener(eventName, resetIdleTimer, { passive: true }));
    resetIdleTimer();
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      activityEvents.forEach(eventName => window.removeEventListener(eventName, resetIdleTimer));
    };
  }, [realAccount, signedIn, passwordRecovery]);

  const navigate=(page:string)=>{setActive(page);setMobileOpen(false);window.scrollTo(0,0);};
  const signOut=async()=>{
    try { await getSupabaseClient().auth.signOut(); } catch { /* Return to sign-in even if the network is unavailable. */ }
    setRealAccount(false); setAccountStatus("approved"); setAccountMessage("");
    setSignedIn(false);
    window.history.replaceState(null,"",window.location.pathname);
  };
  useEffect(()=>{if(!nav.some(n=>n.label===active) && active!=="Dashboard")setActive("Dashboard");},[role]);
  const page=useMemo(()=>{
    const qrParams = new URLSearchParams(window.location.search);
    const institutionSlug = qrParams.get("institution_qr") || "";
    if(realAccount && role==="Student" && institutionSlug) return <StudentInstitutionCheckInPage institutionSlug={institutionSlug}/>;
    const qrSessionId = qrParams.get("session_id") || "";
    const qrToken = qrParams.get("token") || "";
    if(realAccount && role==="Student" && qrSessionId && qrToken) return <StudentSessionCheckInPage sessionId={qrSessionId} token={qrToken}/>;
    if(realAccount && (role==="Admin" || role==="Super Admin") && active==="Digital ID Management") return <DigitalIdManagementPage mode="management"/>;
    if(realAccount && (role==="Student" || role==="Instructor") && active==="My Digital ID") return <DigitalIdManagementPage mode="self" role={role}/>;
    if(realAccount && active==="My Profile") return <ProfilePage role={role} notify={notify} onProfileUpdated={setAccountName} onNavigate={navigate}/>;
    if(realAccount && role==="Instructor" && active==="Student Attendance") return <LiveAttendancePage role="Instructor" notify={notify}/>;
    if(realAccount && role!=="Student" && active.includes("Report")) return <LiveAttendanceReportsPage role={role as "Admin" | "Super Admin" | "Instructor"}/>;
    if(realAccount && active==="Awards & Certificates" && (role==="Admin" || role==="Super Admin" || role==="Student")) return <LiveAwardsCertificatesPage role={role} notify={notify}/>;
    if(realAccount && role==="Instructor" && active==="My Timetable") return <LiveMyTimetablePage role="Instructor"/>;
    if(realAccount && role==="Student" && active==="My Timetable") return <LiveMyTimetablePage role="Student"/>;
    if(realAccount && role==="Instructor" && active==="My Attendance") return <StaffAttendancePage/>;
    if(realAccount && role==="Instructor" && active==="Attendance History") return <LiveMyAttendanceHistoryPage role="Instructor"/>;
    if(realAccount && role==="Student" && active==="Attendance History") return <LiveMyAttendanceHistoryPage role="Student"/>;
    if(realAccount && (role==="Admin"||role==="Super Admin"||role==="Student") && active==="Awards & Certificates") return <LiveAwardsCertificatesPage role={role} notify={notify}/>;
    if(realAccount && role==="Instructor" && active==="Notifications") return <LiveNotificationsPage role="Instructor"/>;
    if(realAccount && role==="Instructor" && active==="Student Attendance") return <LiveAttendancePage role="Instructor" notify={notify}/>;
    if(realAccount && role==="Instructor" && active==="My Digital ID") return <DigitalIdManagementPage mode="self" role="Instructor"/>;
    
    if(realAccount && role==="Instructor" && active==="Reports") return <LiveAttendanceReportsPage role="Instructor"/>;
    if(realAccount && role==="Instructor" && ["Dashboard","My Courses","My Class Sections","My Students","My Timetable","Class Sessions","Student Attendance"].includes(active)) return <InstructorWorkspacePage page={active} notify={notify}/>;
    // Keep the dedicated live device screen ahead of the student workspace catch-all.
    if(realAccount && (role==="Student" || role==="Admin") && active==="My Devices") return <LiveMyDevicesPage/>;
    if(realAccount && role==="Student" && active==="Check In") return <StudentInstitutionCheckInPage/>;
    if(realAccount && role==="Student" && active==="My Courses") return <LiveStudentCoursesPage/>;
    if(realAccount && role==="Student" && active==="Daily Attendance") return <StudentDailyAttendancePage/>;
    if(realAccount && role==="Student" && active==="Session History") return <StudentShiftAttendanceHistoryPage />;
    if(realAccount && role==="Student" && active==="Notifications") return <LiveNotificationsPage role="Student"/>;
    // Dedicated Student support page must be resolved before the generic workspace fallback.
    if(realAccount && role==="Student" && active.trim().toLowerCase().includes("support")) return <SupportTicketsPage role="Student" notify={notify}/>;
    if(realAccount && role==="Student" && active!=="Dashboard") return <StudentLiveWorkspacePage page={active}/>;
    if(realAccount && role==="Instructor" && ["Dashboard","My Students","My Courses","My Timetable","My Class Sections","Class Sessions","Student Attendance"].includes(active)) return <InstructorWorkspacePage page={active} notify={notify}/>;
    if(active==="Dashboard") return <Dashboard role={role} navigate={navigate} openModal={(type)=>type==="sync"&&setOfflineOpen(true)} liveOverview={realAccount?liveOverview:null} displayName={realAccount?accountName:undefined} isLiveAccount={realAccount} isSignedIn={signedIn}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Academic Periods") return <AcademicPeriodsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && (active==="Programmes"||active==="Courses")) return <AcademicCataloguePage page={active} role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Sections") return <LiveTrainingBatchesPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Enrolments") return <LiveEnrolmentsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Instructor Assignments") return <LiveInstructorAssignmentsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Timetable") return <LiveTimetablePage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Class Sessions") return <LiveClassSessionsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Attendance Management") return <LiveAttendancePage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Training Shifts") return <LiveTrainingShiftsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Shift Assignments") return <LiveStudentShiftAssignmentsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Notifications") return <LiveAdminNotificationsPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Support Inbox") return <SupportTicketsPage role={role} notify={notify}/>;
    if(realAccount && active==="Notifications") return <LiveNotificationsPage role={role}/>;
    if(realAccount && active==="Device Management" && role==="Super Admin") return <LiveDeviceManagementPage role={role}/>;
    if(realAccount && active==="Device Management" && role!=="Super Admin") return <LiveMyDevicesPage/>;
    if(realAccount && role==="Super Admin" && active==="Attendance Audit History") return <LiveAttendanceAuditPage/>;
    if(realAccount && role!=="Student" && role!=="Instructor" && !["Student Approvals","Students","Instructors","Admin Management","Digital ID Management","Programmes","Courses","Sections","Instructor Assignments","Enrolments","Audit Logs","Institution Settings","Training Shifts","Shift Assignments","Device Management","My Devices","Institution QR Poster"].includes(active)) return <LiveFeaturePlaceholder page={active} role={role}/>;
    if(active==="Training Batches" && (role==="Admin"||role==="Super Admin")) return <TrainingBatchesPage batches={trainingBatches} setBatches={setTrainingBatches} shifts={trainingShifts} courses={initialAcademicCourses} role={role} notify={notify}/>;
    if(active==="Instructor Assignments" && (role==="Admin"||role==="Super Admin")) return <InstructorAssignmentsPage assignments={batchInstructorAssignments} setAssignments={setBatchInstructorAssignments} batches={trainingBatches} shifts={trainingShifts} courses={initialAcademicCourses} instructors={academicInstructors} role={role} notify={notify}/>;
    if(active==="My Students" && role==="Instructor") return <MyStudentsPage notify={notify}/>;
     if(active==="Student Approvals") return <StudentApprovalsPage role={role} notify={notify}/>;
    if(active==="Timetable" || active==="My Timetable") return <TimetablePage role={role} notify={notify} entries={timetableEntries} setEntries={setTimetableEntries}/>;
    if(["Academic Periods","Programmes","Courses","My Courses","Sections","Enrolments"].includes(active)) return <AcademicManagementPage page={active} role={role} notify={notify}/>;
    if(active==="Class Sessions") return <ClassSessionsPage role={role} notify={notify} sessions={sessions} setSessions={setSessions} setRecords={setAttendanceRecords}/>;
    if((!realAccount && (active==="Admin Management"||active==="Instructors"||active==="Instructor Oversight")) || (realAccount && active==="Admin Management" && role==="Super Admin") || (realAccount && active==="Instructors" && (role==="Admin"||role==="Super Admin"))) return <StaffManagementPage page={active==="Instructor Oversight"?"Instructors":active} role={role} notify={notify} idApprovals={idApprovals} setIdApprovals={setIdApprovals} profilePhotos={profilePhotos} setAuditEntries={setAttendanceAudit} batches={trainingBatches} batchAssignments={batchInstructorAssignments} setBatchAssignments={setBatchInstructorAssignments} instructors={academicInstructors} setInstructors={setAcademicInstructors} liveMode={realAccount}/>;
    if(active==="Students" && realAccount) return <LiveDirectoryPage title="Students" students={liveStudents} notify={notify} role={role}/>;
    if(active==="Students") return <DirectoryPage page={active} notify={notify} role={role} idApprovals={idApprovals} setIdApprovals={setIdApprovals} profilePhotos={profilePhotos}/>;
    if(active==="Institution QR Poster") return <InstitutionQrPosterLivePage role={role} notify={notify}/>;
    
    if(realAccount && active==="Device Management") return <LiveDeviceManagementPage role={role}/>;
    if(active==="My Devices" || active==="Device Management") return <DeviceManagementPage role={role} records={deviceRecords} setRecords={setDeviceRecords} notify={notify}/>;
    if(active==="Attendance History" && role==="Instructor") return <AttendanceHistoryPage role={role} sessions={sessions} notify={notify}/>;
    if(active.includes("Attendance")||["Check In","Daily Attendance","Session History","QR Attendance Scanner"].includes(active)) return <AttendancePage role={role} page={active} openScanner={(sessionId)=>{setScannerSessionId(sessionId);setScannerOpen(true)}} notify={notify} auditEntries={attendanceAudit} setAuditEntries={setAttendanceAudit} records={attendanceRecords} setRecords={setAttendanceRecords} sessions={sessions} setSessions={setSessions}/>;
    if(active.includes("Report")) return <ReportsPage role={role} notify={notify} sessions={sessions}/>;
    if(active==="Awards & Certificates") return <LiveAwardsCertificatesPage role={role} notify={notify}/>;
    if(realAccount && (role==="Admin"||role==="Super Admin") && active==="Notifications") return <LiveAdminNotificationsPage role={role} notify={notify}/>;
    if(active==="Notifications") return <NotificationsPage role={role}/>;
    if(active==="My Digital ID" && (role==="Student"||role==="Instructor")) {
      const id=role==="Student"?"ONT-26-001":"STF-26-001";
      const approval=idApprovals.find(record=>record.id===id) || {id,name:users[role].name,role,department:"Computer Studies",submittedAt:"Today",status:"Pending" as IdApprovalStatus};
      return <DigitalId role={role} photo={profilePhotos[role]||""} onPhotoChange={(value)=>setProfilePhotos(prev=>({...prev,[role]:value}))} notify={notify} approval={approval} onSubmitApproval={()=>setIdApprovals(current=>current.map(record=>record.id===id?{...record,status:"Pending",reason:undefined,submittedAt:"Just now"}:record))}/>;
    }
    if(realAccount && role==="Super Admin" && active==="Audit Logs") return <LiveAuditLogsPage/>;
    if(realAccount && role==="Super Admin" && active==="Institution Settings") return <LiveInstitutionSettingsPage/>;
    if(active==="Audit Logs") return <AuditPage attendanceAudit={attendanceAudit}/>;
    if(active==="Training Shifts" && role==="Super Admin") return <ShiftConfigurationPage shifts={trainingShifts} setShifts={setTrainingShifts} notify={notify}/>;
    if(active==="Institution Settings" && role==="Super Admin") return <InstitutionSettingsPage notify={notify}/>;
    return <SettingsPage role={role} notify={notify}/>;
  },[active,role,attendanceAudit,timetableEntries,sessions,attendanceRecords,profilePhotos,deviceRecords,idApprovals,trainingShifts,trainingBatches,realAccount,signedIn,liveOverview,liveStudents,liveInstructors,accountName]);
  const certificateVerificationPath = window.location.pathname.match(/^\/verify-certificate\/([^/]+)\/?$/);
  if(certificateVerificationPath) return <CertificateVerificationPage certificateNumber={decodeURIComponent(certificateVerificationPath[1])}/>;
  if(realAccount && !passwordRecovery && (accountStatus !== "approved")) return <div className="auth-shell"><div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="OnTells Academy logo" /></div><span>Institutional attendance and academic management.</span></div><div className="auth-panel"><div className="auth-card card">
    <span className="page-title">{accountStatus === "pending" ? "Application awaiting approval" : accountStatus === "error" ? "Account access needs attention" : "Signed in to OnTells Academy"}</span>
    <span className="page-subtitle">{accountStatus === "pending" ? "Your student account is awaiting administrator review. Protected academic records and attendance remain restricted until approval." : accountStatus === "error" ? accountMessage : "Your email and password were verified successfully. The original dashboard is being connected to live institutional records in the next implementation stage. Sample records are intentionally not shown to real accounts."}</span>
    <button className="action action--primary auth-submit" type="button" onClick={() => void signOut()}>Sign out</button>
  </div></div></div>;
  if(realAccount && !passwordRecovery && (role === "Admin" || role === "Super Admin") && !liveOverview) return <div className="auth-shell"><div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="OnTells Academy logo" /></div><span>Institutional attendance and academic management.</span></div><div className="auth-panel"><div className="auth-card card"><span className="page-title">{workspaceLoading ? "Loading your OnTells workspace" : "Workspace connection needs attention"}</span><span className="page-subtitle">{workspaceLoading ? "Your account is verified. The app is retrieving live institutional records." : workspaceError || "The live workspace could not be loaded."}</span>{!workspaceLoading && <button className="action action--primary auth-submit" type="button" onClick={() => { void getSupabaseClient().auth.getSession().then(({data}) => { if(data.session?.access_token) void loadWorkspace(data.session.access_token); }); }}>Retry connection</button>}<button className="action action--secondary auth-submit" type="button" onClick={() => void signOut()}>Sign out</button></div></div></div>;
  if(!signedIn || passwordRecovery) return <AuthScreen
    onSignIn={handleSignIn}
    onStudentRegistration={handleStudentRegistration}
    onGoogleSignIn={handleGoogleSignIn}
    authError={authCallbackError}
    onPasswordReset={handlePasswordReset}
    onUpdatePassword={handleUpdatePassword}
    passwordRecovery={passwordRecovery}
    googleOnboarding={googleOnboarding || undefined}
    onGoogleStudentOnboarding={handleGoogleStudentOnboarding}
  />;
  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen?"sidebar--open":""}`}>
      <div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="NTrack logo" /></div>
      <div className="role-card"><span className="avatar avatar--admin">{user.initials}</span><div><strong>{user.name}</strong><span>{user.title}</span></div><Icon name="arrow" size={15}/></div>
      <nav className="nav-list" aria-label={`${role} navigation`}><span className="nav-label">{role} workspace</span>{nav.map(item=><div role="button" tabIndex={0} className={`nav-item ${active===item.label?"nav-item--active":""}`} key={item.label} onClick={()=>navigate(item.label)} onKeyDown={(e)=>activate(e,()=>navigate(item.label))}><Icon name={item.icon}/><span>{item.label}</span></div>)}<span className="nav-label nav-label--lower">Account</span>{!nav.some(i=>i.label.includes("Profile"))&&<div className={`nav-item ${active==="My Profile"?"nav-item--active":""}`} onClick={()=>navigate("My Profile")}><Icon name="person"/><span>My Profile</span></div>}<div className="nav-item" onClick={signOut}><Icon name="logout"/><span>Sign out</span></div></nav>
      <div className="sidebar-footer"><div className="sync-state"><span className="live-dot"/><div><strong>Account authenticated</strong><span>OnTells Academy account</span></div></div><span className="version">OnTells Academy · NTrack</span></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="mobile-menu" role="button" tabIndex={0} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?"close":"menu"}/></div><div className="breadcrumbs"><span>{role}</span><Icon name="arrow" size={14}/><strong>{active}</strong></div><div className="topbar__right"><div className="backend-pill"><span className="live-dot"/><span>OnTells account</span></div>{realAccount && (role==="Instructor" || role==="Student") ? <AnnouncementNotificationBell navigate={navigate}/> : <InstitutionNotificationCenter enabled={realAccount && role==="Super Admin"} navigate={navigate}/>}<div className="profile"><span className="avatar avatar--admin">{user.initials}</span><div><strong>{user.name}</strong><span>{role}</span></div><Icon name="arrow" size={14}/></div></div></header>
      <main className="main-content">{page}</main>
      <div className="mobile-nav">{nav.slice(0,4).map(item=><div className={active===item.label?"active":""} key={item.label} onClick={()=>navigate(item.label)}><Icon name={item.icon}/><span>{item.label.replace(" Management","").replace("Student ","")}</span></div>)}</div>
    </div>
    {mobileOpen&&<div className="sidebar-scrim" onClick={()=>setMobileOpen(false)}/>}
    
    {scannerOpen&&<ScannerPanelModal onClose={()=>setScannerOpen(false)} notify={notify} sessionLabel={sessions.find(s=>s.id===scannerSessionId)?.course||"No selected session"} onIdentify={(raw)=>{const match=raw.toUpperCase().match(/ONT-26-\d{3}/);const id=match?.[0];const student=studentRows.find(row=>row[0]===id&&row[3]==="Active");if(!student){notify("QR not recognised. Scan an active N-Tells student ID.");return;}const enrolments=demoStudentEnrolments[student[0]]||[];const assignments=demoInstructorAssignments;const session=sessions.find(item=>item.id===scannerSessionId&&(item.status==="Open"||item.status==="In progress")&&(role!=="Instructor"||(item.instructor===demoInstructorName&&assignments.some(a=>a.course===item.course&&a.section===item.section)))&&enrolments.some(enrolment=>enrolment.courseCode===item.course.split(" · ")[0].trim()&&enrolment.section===item.section));if(!session){notify("Selected session is no longer open or this student is not enrolled in it. Attendance was not changed.");return;}const existing=attendanceRecords.find(record=>record.id===student[0]&&(record.sessionId===session.id||(!record.sessionId&&session.course.startsWith("CSC-201"))));if(existing&&existing.status!=="Pending"){notify(existing.name+" is already marked "+existing.status+" in this session. Duplicate attendance blocked.");return;}const time=new Date().toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});setSessions(prev=>prev.map(item=>item.id===session.id?{...item,checkedIn:item.checkedIn+1,status:"In progress"}:item));setAttendanceRecords(prev=>existing?prev.map(record=>record.id===student[0]&&record.sessionId===session.id?{...record,status:"Present",time,method:"Instructor QR scan"}:record):[...prev,{id:student[0],name:student[1],status:"Present",time,method:"Instructor QR scan",sessionId:session.id}]);setAttendanceAudit(prev=>[{timestamp:new Date().toLocaleString(),actor:users[role].name,action:"Instructor QR scan",student:student[1]+" · "+student[0],before:existing?.status||"No record",after:"Present",reason:"Active student ID scanned for "+session.course+" · "+session.section+"."},...prev]);notify("Attendance recorded for "+student[1]+" in "+session.course+".");}}/>}
    {offlineOpen&&<OfflineModal onClose={()=>setOfflineOpen(false)} notify={notify}/>}
    {toast&&<div className="toast"><Icon name="check" size={18}/><span>{toast}</span><div onClick={()=>setToast("")}><Icon name="close" size={15}/></div></div>}
  </div>;
}
function ScannerPanelModal({onClose,notify,onIdentify,sessionLabel}:{onClose:()=>void;notify:(t:string)=>void;onIdentify:(raw:string)=>void;sessionLabel:string}) {
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const [cameraState,setCameraState]=useState("Requesting camera access…");
  const [manualCode,setManualCode]=useState("");
  const [cameraSupported,setCameraSupported]=useState(true);
  const identifyRef=useRef(onIdentify);
  useEffect(()=>{identifyRef.current=onIdentify;},[onIdentify]);
  useEffect(()=>{
    let stopped=false;
    let stream:MediaStream|null=null;
    let frame=0;
    const BarcodeDetectorCtor=(window as unknown as {BarcodeDetector?:new(options:{formats:string[]})=>{detect:(source:HTMLVideoElement)=>Promise<Array<{rawValue:string}>>}}).BarcodeDetector;
    if(!BarcodeDetectorCtor){setCameraSupported(false);setCameraState("This browser does not support built-in QR detection. Use the ID field below.");return;}
    const detector=new BarcodeDetectorCtor({formats:["qr_code"]});
    const startCamera=async()=>{
      try{
        stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});
        if(stopped){stream.getTracks().forEach(track=>track.stop());return;}
        if(videoRef.current){videoRef.current.srcObject=stream;await videoRef.current.play();}
        setCameraState("Camera ready · Point at a student ID QR code");
        const scan=async()=>{
          if(stopped||!videoRef.current)return;
          if(videoRef.current.readyState>=2){
            try{
              const codes=await detector.detect(videoRef.current);
              if(codes.length&&codes[0].rawValue){stopped=true;setCameraState("QR code detected");stream?.getTracks().forEach(track=>track.stop());identifyRef.current(codes[0].rawValue);return;}
            }catch{/* Continue scanning when a frame cannot be decoded. */}
          }
          if(!stopped)frame=window.requestAnimationFrame(()=>{void scan();});
        };
        frame=window.requestAnimationFrame(()=>{void scan();});
      }catch{
        setCameraState("Camera unavailable · Check permission or use manual ID entry.");
      }
    };
    if(navigator.mediaDevices)void startCamera();
    else {setCameraSupported(false);setCameraState("Camera access is unavailable in this browser.");}
    return()=>{stopped=true;window.cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());};
  },[]);
  const submitManual=()=>{
    if(!manualCode.trim()){notify("Enter a student ID or scanned QR value.");return;}
    identifyRef.current(manualCode.trim());
  };
  return <div className="modal-backdrop"><div className="modal scanner-modal"><div className="modal__head"><div><span className="section-title__main">Scan student ID</span><span>Active session · {sessionLabel}</span></div><button className="icon-action" type="button" onClick={onClose} aria-label="Close scanner"><Icon name="close"/></button></div><div className="scanner scanner-live"><video ref={videoRef} className="scanner-video" muted playsInline aria-label="Live QR scanner camera"/><div className="scanner-overlay"><span className="corner corner--tl"/><span className="corner corner--tr"/><span className="corner corner--bl"/><span className="corner corner--br"/></div><div className="scanner__content"><Icon name="scan" size={38}/><strong>{cameraState}</strong><span>Hold the student ID QR code inside the frame.</span></div></div><div className="scanner-status"><span className="live-dot"/><div><strong>{cameraSupported?"Camera scanner":"Manual scanner"}</strong><span>{cameraState}</span></div><Badge tone={cameraState.startsWith("Camera ready")?"success":"warning"}>{cameraState.startsWith("Camera ready")?"Ready":"Fallback"}</Badge></div><div className="scanner-manual"><label htmlFor="scanner-student-code">Demo / manual QR value</label><div className="scanner-manual__row"><input id="scanner-student-code" value={manualCode} onChange={e=>setManualCode(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")submitManual();}} placeholder="e.g. ONT-26-001"/><Action compact onClick={submitManual}>Identify</Action></div><small>For this frontend preview, enter a demo student ID. Production QR codes will use secure, non-readable signed identifiers.</small></div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close scanner</Action></div></div></div>;
}
