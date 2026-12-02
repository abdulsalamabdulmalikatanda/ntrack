import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";

type Role = "Super Admin" | "Admin" | "Instructor" | "Student";
type IconName = "grid" | "users" | "person" | "book" | "calendar" | "scan" | "chart" | "award" | "bell" | "settings" | "search" | "plus" | "arrow" | "more" | "check" | "clock" | "alert" | "trend" | "menu" | "close" | "download" | "shield" | "id" | "logout" | "wifi" | "mail" | "file";

const iconPaths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
  person: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6.5v13"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
  scan: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 12h10"/></>,
  chart: <><path d="M3 3v18h18"/><path d="m7 16 4-5 4 3 5-7"/></>,
  award: <><circle cx="12" cy="8" r="6"/><path d="M8.2 13 7 22l5-3 5 3-1.2-9"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19 15a2 2 0 0 0 .4 2l-2.5 2.5a2 2 0 0 0-2-.4 2 2 0 0 0-1.3 1.8H10A2 2 0 0 0 8.6 19a2 2 0 0 0-2 .4L4 17a2 2 0 0 0 .4-2A2 2 0 0 0 3 13.6V10a2 2 0 0 0 1.4-1.4 2 2 0 0 0-.4-2L6.6 4a2 2 0 0 0 2 .4A2 2 0 0 0 10 3h3.6A2 2 0 0 0 15 4.4a2 2 0 0 0 2-.4l2.5 2.5a2 2 0 0 0-.4 2 2 2 0 0 0 1.8 1.3v3.6A2 2 0 0 0 19 15Z"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>, arrow: <path d="m9 18 6-6-6-6"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  check: <path d="m5 12 4 4L19 6"/>, clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  alert: <><path d="M10.3 3.6 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></>,
  trend: <><path d="m3 17 6-6 4 4 8-9"/><path d="M15 6h6v6"/></>, menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>, download: <><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M5 21h14"/></>,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></>,
  id: <><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c1-2 5-2 6 0M14 10h4M14 14h4"/></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/></>,
  wifi: <><path d="M5 12.5a11 11 0 0 1 14 0M8.5 16a6 6 0 0 1 7 0M12 20h.01"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
  file: <><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 13h6M9 17h6"/></>,
};

const users = {
  "Super Admin": { name: "Eleanor Brooks", initials: "EB", title: "Super Administrator" },
  Admin: { name: "Olivia West", initials: "OW", title: "Administrator" },
  Instructor: { name: "Dr. Maya Chen", initials: "MC", title: "Instructor" },
  Student: { name: "Amelia Kim", initials: "AK", title: "Student · NTR-2026-000123" },
};

const navByRole: Record<Role, { label: string; icon: IconName }[]> = {
  "Super Admin": [
    { label: "Dashboard", icon: "grid" }, { label: "Admin Management", icon: "shield" }, { label: "Instructor Oversight", icon: "users" },
    { label: "Students", icon: "person" }, { label: "Courses", icon: "book" }, { label: "Attendance", icon: "scan" },
    { label: "Reports & Analytics", icon: "chart" }, { label: "Awards & Certificates", icon: "award" }, { label: "Audit Logs", icon: "file" },
    { label: "Institution Settings", icon: "settings" },
  ],
  Admin: [
    { label: "Dashboard", icon: "grid" }, { label: "Students", icon: "users" }, { label: "Student Approvals", icon: "person" },
    { label: "Instructors", icon: "users" }, { label: "Courses", icon: "book" }, { label: "Enrolments", icon: "book" },
    { label: "Class Sessions", icon: "calendar" }, { label: "Attendance Management", icon: "scan" }, { label: "Reports", icon: "chart" },
    { label: "Awards & Certificates", icon: "award" }, { label: "Notifications", icon: "bell" }, { label: "Settings", icon: "settings" },
  ],
  Instructor: [
    { label: "Dashboard", icon: "grid" }, { label: "My Courses", icon: "book" }, { label: "My Students", icon: "users" },
    { label: "Class Sessions", icon: "calendar" }, { label: "QR Attendance Scanner", icon: "scan" }, { label: "Manual Attendance", icon: "person" },
    { label: "Attendance History", icon: "clock" }, { label: "Reports", icon: "chart" }, { label: "Notifications", icon: "bell" },
  ],
  Student: [
    { label: "Dashboard", icon: "grid" }, { label: "My Digital ID", icon: "id" }, { label: "Check In", icon: "scan" },
    { label: "My Courses", icon: "book" }, { label: "Daily Attendance", icon: "calendar" }, { label: "Session History", icon: "clock" },
    { label: "Notifications", icon: "bell" }, { label: "Awards & Certificates", icon: "award" }, { label: "My Profile", icon: "person" },
  ],
};

const studentRows = [
  ["NTR-2026-000123", "Amelia Kim", "Computer Studies", "Active", "94.8%"],
  ["NTR-2026-000124", "Jordan Davis", "Business Studies", "Active", "91.2%"],
  ["NTR-2026-000125", "Sofia Nguyen", "Design Studies", "Pending", "—"],
  ["NTR-2026-000126", "Noah Williams", "Computer Studies", "Active", "87.6%"],
  ["NTR-2026-000127", "Leila Hassan", "Business Studies", "Suspended", "82.1%"],
];
const courseRows = [
  ["CSC-201", "Computer Studies", "Dr. Maya Chen", "42 students", "Active"],
  ["BUS-105", "Business Fundamentals", "James Okafor", "38 students", "Active"],
  ["DES-110", "Design Principles", "Amara Bello", "31 students", "Active"],
  ["MAT-203", "Applied Mathematics", "Samuel Reed", "36 students", "Draft"],
];
const instructorRows = [
  ["INS-048", "Dr. Maya Chen", "Computer Studies", "2 courses", "Active"],
  ["INS-052", "James Okafor", "Business Studies", "3 courses", "Active"],
  ["INS-061", "Amara Bello", "Design Studies", "2 courses", "Active"],
  ["INS-064", "Samuel Reed", "Mathematics", "1 course", "Invited"],
];
const sessionRows = [
  ["CSC-201", "Computer Studies", "Today · 09:00", "34 / 42", "In progress"],
  ["BUS-105", "Business Fundamentals", "Today · 11:00", "0 / 38", "Scheduled"],
  ["DES-110", "Design Principles", "Today · 13:30", "0 / 31", "Scheduled"],
  ["MAT-203", "Applied Mathematics", "Tomorrow · 10:00", "0 / 36", "Scheduled"],
];
const attendanceStudents = [
  { id: "NTR-2026-000123", name: "Amelia Kim", status: "Present", time: "09:04", method: "Student check-in" },
  { id: "NTR-2026-000124", name: "Jordan Davis", status: "Late", time: "09:17", method: "Staff scan" },
  { id: "NTR-2026-000126", name: "Noah Williams", status: "Present", time: "09:02", method: "Staff scan" },
  { id: "NTR-2026-000130", name: "Ava Thompson", status: "Pending", time: "—", method: "Manual" },
];

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;
}
function activate(event: KeyboardEvent<HTMLElement>, action?: () => void) {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); action?.(); }
}
function Action({ children, variant = "primary", icon, onClick, compact = false, disabled = false }: { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName; onClick?: () => void; compact?: boolean; disabled?: boolean }) {
  return <button type="button" disabled={disabled} className={`action action--${variant} ${compact ? "action--compact" : ""} ${disabled ? "is-disabled" : ""}`} onClick={onClick}>{icon && <Icon name={icon} size={17}/>}<span>{children}</span></button>;
}
function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge badge--${tone}`}><span className="badge__dot"/>{children}</span>;
}
function toneFor(value: string) {
  if (["Active", "Present", "Approved", "Delivered", "Finalised", "Issued", "Synced", "In progress"].includes(value)) return "success";
  if (["Late", "Pending", "Scheduled", "Invited", "Queued", "Draft"].includes(value)) return "warning";
  if (["Suspended", "Absent", "Failed", "Rejected", "Conflict"].includes(value)) return "danger";
  return "info";
}
function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="section-title"><div><span className="section-title__main">{title}</span>{subtitle && <span className="section-title__sub">{subtitle}</span>}</div>{action}</div>;
}
function Field({ label, value, placeholder, onChange, secret = false, inputType = "text", autoComplete, required = false }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void; secret?: boolean; inputType?: "text" | "email" | "tel"; autoComplete?: string; required?: boolean }) {
  return <label className="field"><span>{label}</span><input className="field__control" type={secret ? "password" : inputType} value={value} placeholder={placeholder} autoComplete={autoComplete} required={required} onChange={(event) => onChange(event.target.value)} /></label>;
}
function SelectControl({ label, options, value, onChange }: { label?: string; options: string[]; value: string; onChange: (value: string) => void }) {
  return <label className="field">{label && <span>{label}</span>}<select className="select-control" value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
}
function Kpi({ label, value, change, icon, tone }: { label: string; value: string; change: string; icon: IconName; tone: string }) {
  return <div className="card kpi"><div className={`kpi__icon kpi__icon--${tone}`}><Icon name={icon}/></div><div className="kpi__copy"><span className="eyebrow">{label}</span><span className="kpi__value">{value}</span><span className="kpi__change">{change}</span></div><Icon name="arrow" size={18}/></div>;
}
function downloadFile(filename: string, content: string, type = "text/csv") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); URL.revokeObjectURL(url);
}

function AuthScreen({ onPreview }: { onPreview: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(mode === "login"
      ? "Authentication is not connected in this preview. Your credentials have not been sent or stored."
      : "Registration is not submitted in this preview. Account creation, email verification and Admin approval will be enabled with authentication.");
  };
  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><div className="brand__mark"><span/><span/><span/></div><span className="brand__name">NTrack</span></div><span>Institutional attendance and academic management.</span><div className="auth-trust"><Icon name="shield" size={30}/><div><strong>Secure institutional access</strong><span>Your workspace is determined by your approved account permissions.</span></div></div></div>
    <div className="auth-panel">
      <div className="auth-card card">
        <span className="page-title">{mode === "login" ? "Welcome back" : "Student registration"}</span>
        <span className="page-subtitle">{mode === "login" ? "Sign in with your institutional account." : "Create a student application. Approval is required before account activation."}</span>
        <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setMessage(""); }}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => { setMode("register"); setMessage(""); }}>Student registration</button>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <Field label="Full name" value={name} placeholder="Enter your full name" onChange={setName} autoComplete="name" required />}
          <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />
          <Field label="Password" value={password} placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "register" ? "new-password" : "current-password"} required />
          {message && <div className="form-message error" role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => setMessage("Password recovery will be available when secure authentication is connected.")}>Forgot password?</button>}
          <button className="action action--primary auth-submit" type="submit">{mode === "login" ? "Sign in" : "Submit student application"}</button>
        </form>
        <div className="preview-access">
          <div className="divider"><span>Interface preview</span></div>
          <button className="action action--secondary auth-submit" type="button" onClick={onPreview}>Open sample workspace</button>
          <div className="mock-notice"><Icon name="alert" size={16}/><span>Preview only. Sample records are used; no real account or attendance data is changed.</span></div>
        </div>
      </div>
    </div>
  </div>;
}

const roleMetrics: Record<Role, [string, string, string, IconName, string][]> = {
  "Super Admin": [["Total students","1,248","8.2% this term","users","coral"],["Administrators","6","All active","shield","blue"],["Total instructors","48","3 added this month","person","amber"],["Today's attendance","92.4%","Across 18 sessions","chart","green"]],
  Admin: [["Total students","1,248","1,173 active","users","coral"],["Pending approvals","12","4 verified today","person","blue"],["Active courses","32","4 start this week","book","amber"],["Today's attendance","92.4%","2.8% vs last week","chart","green"]],
  Instructor: [["Assigned courses","4","126 students","book","coral"],["Today's sessions","3","1 in progress","calendar","blue"],["Checked in","34","8 outstanding","check","green"],["Course attendance","91.8%","2.1% improvement","chart","amber"]],
  Student: [["Student ID","000123","Active account","id","coral"],["Attendance","94.8%","Above 90% target","chart","green"],["Enrolled courses","4","2026/2027","book","blue"],["Awards earned","2","1 new certificate","award","amber"]],
};

function Dashboard({ role, navigate, openModal }: { role: Role; navigate: (page: string) => void; openModal: (type: string) => void }) {
  const firstName = users[role].name.split(" ")[0].replace("Dr.", "").trim();
  const action = role === "Student" ? ["Check in now","Check In","scan"] : role === "Instructor" ? ["Open scanner","QR Attendance Scanner","scan"] : ["Open attendance", role === "Admin" ? "Attendance Management" : "Attendance","plus"];
  return <>
    <div className="hero-row"><div><span className="page-title">Good morning, {firstName}</span><span className="page-subtitle">{role === "Student" ? "Your courses, attendance and achievements at a glance." : `Here’s what’s happening across ${role === "Instructor" ? "your assigned courses" : "Northbridge Academy"} today.`}</span></div><div className="hero-actions"><Action variant="secondary" icon="download" onClick={() => downloadFile("ntrack-summary.csv","Metric,Value\nAttendance,92.4%\nStudents,1248")}>Export summary</Action><Action icon={action[2] as IconName} onClick={() => navigate(action[1])}>{action[0]}</Action></div></div>
    <div className="kpi-grid">{roleMetrics[role].map((item) => <Kpi key={item[0]} label={item[0]} value={item[1]} change={item[2]} icon={item[3]} tone={item[4]}/>)}</div>
    <div className="analytics-grid">
      <div className="card chart-card"><SectionTitle title={role === "Student" ? "My attendance trend" : role === "Instructor" ? "Assigned course attendance" : "Institution attendance overview"} subtitle="Session attendance · last 8 weeks" action={<Badge tone="success">+3.6%</Badge>}/><div className="bar-chart">{[72,78,74,86,81,89,87,94].map((v,i) => <div key={i}><i className={`bar-height-${Math.round(v/5)*5}`}/><span>W{i+1}</span></div>)}</div></div>
      <div className="card quick-card"><SectionTitle title="Priority actions" subtitle="Items that need attention"/>{role === "Student" ? <><Quick icon="calendar" title="Computer Studies" detail="Today at 09:00 · Lab 04" action="View" onClick={() => navigate("My Courses")}/><Quick icon="bell" title="Attendance confirmed" detail="CSC-201 · Present at 09:04" action="Open" onClick={() => navigate("Notifications")}/><Quick icon="award" title="Certificate ready" detail="Outstanding Attendance" action="View" onClick={() => navigate("Awards & Certificates")}/></> : <><Quick icon="alert" title="3 sessions need review" detail="Finalise records to confirm absences" action="Review" onClick={() => navigate(role === "Admin" ? "Attendance Management" : "Attendance")}/><Quick icon="person" title="12 pending approvals" detail="4 applicants are email verified" action="Review" onClick={() => navigate(role === "Super Admin" ? "Students" : role === "Admin" ? "Student Approvals" : "My Students")}/><Quick icon="wifi" title="14 offline records" detail="Ready for server validation" action="Inspect" onClick={() => openModal("sync")}/></>}</div>
    </div>
    <div className="card activity-card"><SectionTitle title={role === "Student" ? "Recent attendance" : "Today's sessions"} subtitle="Monday, 30 September" action={<Action variant="ghost" compact onClick={() => navigate(role === "Student" ? "Session History" : "Class Sessions")}>View all <Icon name="arrow" size={15}/></Action>}/><DataTable headers={["Course","Session","Attendance","Status"]} rows={sessionRows.slice(0,3).map((r,i) => [r[0],r[1],r[2],i === 0 ? (role === "Student" ? "Present · 09:04" : r[3]) : r[4]])} onRow={() => navigate(role === "Student" ? "Session History" : "Class Sessions")}/></div>
  </>;
}
function Quick({ icon, title, detail, action, onClick }: { icon: IconName; title: string; detail: string; action: string; onClick: () => void }) {
  return <div className="quick-row"><div className="quick-row__icon"><Icon name={icon}/></div><div><strong>{title}</strong><span>{detail}</span></div><Action variant="ghost" compact onClick={onClick}>{action}</Action></div>;
}
function DataTable({ headers, rows, onRow }: { headers: string[]; rows: string[][]; onRow?: (row: string[]) => void }) {
  return <div className="data-table"><div className="data-table__head">{headers.map((h) => <span key={h}>{h}</span>)}</div>{rows.map((row,i) => <div className="data-table__row" key={`${row[0]}-${i}`} role={onRow ? "button" : undefined} tabIndex={onRow ? 0 : undefined} onClick={() => onRow?.(row)}>{row.map((cell,j) => j === row.length-1 ? <Badge key={j} tone={toneFor(cell)}>{cell}</Badge> : <span key={j} className={j === 0 ? "strong-cell" : ""}>{cell}</span>)}</div>)}</div>;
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
function DirectoryPage({ page, notify }: { page: string; notify: (text: string) => void }) {
  const config = configFor(page);
  const [filter, setFilter] = useState(config.filters[0]);
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const visible = config.rows.filter((row) => row.join(" ").toLowerCase().includes(query.toLowerCase()) && (filter.startsWith("All") || row.includes(filter)));
  return <><div className="hero-row"><div><span className="page-title">{config.title}</span><span className="page-subtitle">{config.subtitle}</span></div><Action icon="plus" onClick={() => setFormOpen(true)}>{config.action}</Action></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><div role="searchbox" contentEditable suppressContentEditableWarning data-placeholder={`Search ${page.toLowerCase()}…`} onInput={(e)=>setQuery(e.currentTarget.textContent || "")}/></div><SelectControl options={config.filters} value={filter} onChange={setFilter}/><Action variant="secondary" icon="download" onClick={()=>downloadFile(`${page.toLowerCase().replaceAll(" ","-")}.csv`,[config.headers,...visible].map(r=>r.join(",")).join("\n"))}>Export CSV</Action></div>
    <div className="card directory-card"><DataTable headers={config.headers} rows={visible} onRow={(row)=>notify(`${row[1] || row[0]} opened in read-only demo mode.`)}/>{visible.length===0 && <StateBlock icon="search" title="No matching records" detail="Try another search term or filter."/ >}</div>
    {formOpen && <RecordModal title={config.action} page={page} onClose={()=>setFormOpen(false)} onSave={()=>{setFormOpen(false);notify(`${config.action} saved locally. Backend persistence is not connected.`);}}/>}
  </>;
}

function RecordModal({ title, page, onClose, onSave }: { title: string; page: string; onClose:()=>void; onSave:()=>void }) {
  const [name,setName]=useState(""); const [code,setCode]=useState(""); const [error,setError]=useState("");
  const save=()=>{if(!name.trim()||!code.trim()) setError("Complete both required fields."); else onSave();};
  return <div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{title}</span><span>Changes are stored only for this demonstration session.</span></div><div className="icon-action" role="button" tabIndex={0} onClick={onClose}><Icon name="close"/></div></div><Field label={page.includes("Course")?"Course name":"Full name"} value={name} placeholder={page.includes("Course")?"Information Systems":"Enter full name"} onChange={setName}/><Field label={page.includes("Course")?"Unique code":"Email or identifier"} value={code} placeholder={page.includes("Course")?"INF-205":"name@northbridge.edu"} onChange={setCode}/>{error&&<div className="form-message error"><Icon name="alert" size={15}/>{error}</div>}<div className="modal__actions"><Action variant="secondary" onClick={onClose}>Cancel</Action><Action onClick={save}>Save record</Action></div></div></div>;
}

function AttendancePage({ role, page, openScanner, notify }: { role: Role; page: string; openScanner:()=>void; notify:(text:string)=>void }) {
  const [records,setRecords]=useState(attendanceStudents);
  const [sessionState,setSessionState]=useState("In progress");
  const setStatus=(id:string)=>setRecords(records.map((r)=>r.id===id?{...r,status:r.status==="Pending"?"Present":r.status==="Present"?"Late":r.status==="Late"?"Excused":"Present",time:r.time==="—"?"09:21":r.time}:r));
  const studentCheckIn=()=>notify("Check-in accepted for Amelia Kim. Duplicate attempts will return the existing record.");
  if(role==="Student" && page==="Check In") return <CheckInPage onCheckIn={studentCheckIn}/>;
  if(role==="Student") return <StudentHistory page={page}/>;
  if(page==="QR Attendance Scanner") return <ScannerPanel onScan={()=>notify("NTR-2026-000123 identified. Existing attendance: Present at 09:04.")}/>;
  return <><div className="hero-row"><div><span className="page-title">{page}</span><span className="page-subtitle">CSC-201 · Computer Studies · Today 09:00–10:30 · {sessionState}</span></div><div className="hero-actions"><Action variant="secondary" icon="scan" onClick={openScanner}>Open scanner</Action><Action icon="check" onClick={()=>{setSessionState(sessionState==="Finalised"?"Finalised":"Finalised");notify("Session finalised locally. 1 absence notification queued without duplication.");}} disabled={sessionState==="Finalised"}>{sessionState==="Finalised"?"Finalised":"Finalise session"}</Action></div></div>
    <div className="status-banner"><Icon name="alert"/><div><strong>Session lifecycle</strong><span>Scheduled → Open → In progress → Closing → Finalised. Absence is assigned only at finalisation.</span></div><Badge tone={toneFor(sessionState)}>{sessionState}</Badge></div>
    <div className="kpi-grid"><Kpi label="Enrolled" value="42" change="Eligible students" icon="users" tone="blue"/><Kpi label="Present" value={String(records.filter(r=>r.status==="Present").length)} change="Confirmed records" icon="check" tone="green"/><Kpi label="Late" value={String(records.filter(r=>r.status==="Late").length)} change="After 09:15" icon="clock" tone="amber"/><Kpi label="Pending" value={String(records.filter(r=>r.status==="Pending").length)} change="Not absent yet" icon="alert" tone="coral"/></div>
    <div className="card directory-card"><SectionTitle title="Attendance register" subtitle="Select a status to cycle Present, Late and Excused. Corrections create a local audit entry." action={<Action variant="secondary" icon="download" onClick={()=>downloadFile("CSC-201-attendance.csv","Student ID,Name,Status,Time,Method\n"+records.map(r=>Object.values(r).join(",")).join("\n"))}>Export CSV</Action>}/><div className="attendance-register">{records.map((r)=><div className="register-row" key={r.id}><span className="avatar avatar--blue">{r.name.split(" ").map(n=>n[0]).join("")}</span><div><strong>{r.name}</strong><span>{r.id}</span></div><span>{r.time}</span><span>{r.method}</span><Badge tone={toneFor(r.status)}>{r.status}</Badge><Action variant="secondary" compact onClick={()=>{setStatus(r.id);notify(`Correction recorded for ${r.name}; reason: demonstration adjustment.`);}}>Change</Action></div>)}</div></div>
  </>;
}
function ScannerPanel({ onScan }: { onScan:()=>void }) {
  const [state,setState]=useState("Camera permission required");
  return <><div className="hero-row"><div><span className="page-title">QR attendance scanner</span><span className="page-subtitle">Validates secure student ID tokens for CSC-201 only.</span></div><Badge tone={state==="Camera active"?"success":"warning"}>{state}</Badge></div><div className="scanner-page card"><div className="scanner"><div className="scanner__beam"/><span className="corner corner--tl"/><span className="corner corner--tr"/><span className="corner corner--bl"/><span className="corner corner--br"/><div className="scanner__content"><Icon name="scan" size={48}/><strong>{state}</strong><span>No camera stream is accessed in this frontend demonstration.</span></div></div><div className="scanner-controls"><Action variant="secondary" onClick={()=>setState("Camera unavailable")}>Test unavailable state</Action><Action onClick={()=>{setState("Camera active");onScan();}}>Simulate valid scan</Action></div><div className="state-strip">{["Success","Duplicate","Not enrolled","Invalid ID","Network unavailable"].map(s=><Badge key={s} tone={s==="Success"?"success":s==="Duplicate"?"warning":"danger"}>{s}</Badge>)}</div></div></>;
}
function CheckInPage({ onCheckIn }: { onCheckIn:()=>void }) {
  const [result,setResult]=useState("");
  return <div className="checkin-layout"><div><span className="page-title">Student self-check-in</span><span className="page-subtitle">Authenticated account: Amelia Kim · Only your own attendance can be recorded.</span></div><div className="checkin-card card"><div className="session-chip"><Badge tone="success">Session open</Badge><span>QR refreshes every 45 seconds</span></div><div className="qr-frame"><div className="qr-pattern"/><span>Session QR</span></div><strong>CSC-201 · Computer Studies</strong><span>Today, 09:00–10:30 · Lab 04</span><Action icon="scan" onClick={()=>{setResult("Attendance confirmed at 09:04. A repeat attempt returns this existing record.");onCheckIn();}}>Simulate QR scan</Action>{result&&<div className="form-message success"><Icon name="check" size={17}/>{result}</div>}</div><div className="security-note"><Icon name="shield"/><div><strong>Secure self-check-in</strong><span>The real server must validate your session, identity, enrolment, expiry and duplicate status. Location is never the sole proof.</span></div></div></div>;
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

function DigitalId({notify}:{notify:(t:string)=>void}) {
  return <><div className="hero-row"><div><span className="page-title">My digital ID</span><span className="page-subtitle">Use this secure identity QR for authorised staff scanning. It is not a session QR.</span></div><div className="hero-actions"><Action variant="secondary" icon="download" onClick={()=>window.print()}>Print ID</Action></div></div><div className="id-layout"><div className="student-id"><div className="student-id__top"><div className="brand"><div className="brand__mark"><span/><span/><span/></div><span className="brand__name">NTrack</span></div><span>Northbridge Academy</span></div><div className="student-id__body"><span className="id-photo">AK</span><div><small>STUDENT</small><strong>Amelia Kim</strong><span>Computer Studies · 2026/2027</span><span className="id-number">NTR-2026-000123</span><Badge tone="success">Active</Badge></div><div className="qr-pattern small"/></div><div className="student-id__foot"><Icon name="shield" size={16}/><span>Secure opaque token · Personal data is not embedded</span></div></div><div className="card id-help"><SectionTitle title="Identity status" subtitle="Approved 14 August 2026"/><Quick icon="check" title="Account active" detail="Email verified and institution approved" action="Details" onClick={()=>notify("Account approved on 14 August 2026; status Active.")}/><Quick icon="book" title="4 active enrolments" detail="Academic period 2026/2027" action="View" onClick={()=>notify("Active enrolments: CSC-201, BUS-105, DES-110 and MAT-203.")}/><Quick icon="scan" title="ID QR ready" detail="For authorised staff scanning only" action="Expand" onClick={()=>notify("Secure identity QR expanded. This token contains no personal details.")}/></div></div></>;
}

function ReportsPage({ role, notify }: { role:Role; notify:(t:string)=>void }) {
  const [type,setType]=useState(role==="Student"?"Personal attendance":"Institutional daily attendance");
  const [period,setPeriod]=useState("2026/2027");
  const [range,setRange]=useState("Last 30 days");
  const reportTypes=role==="Instructor"?["Assigned course attendance","Session attendance","Late arrivals"]:role==="Student"?["Personal attendance","Course attendance","Daily attendance"]:["Institutional daily attendance","Course attendance","Session attendance","Student attendance","Instructor attendance","Absence trends","Correction history"];
  return <><div className="hero-row"><div><span className="page-title">Reports & analytics</span><span className="page-subtitle">Every percentage uses confirmed eligible sessions; cancelled sessions are excluded.</span></div><div className="hero-actions"><Action variant="secondary" icon="file" onClick={()=>{window.print();notify("Print dialog opened. Choose Save as PDF to create a PDF.");}}>Print / save PDF</Action><Action icon="download" onClick={()=>downloadFile("ntrack-report.csv","Date,Course,Present,Late,Absent,Rate\n30 Sep,CSC-201,34,2,6,85.7%")}>Export CSV</Action></div></div><div className="report-filters card"><SelectControl label="Report type" options={reportTypes} value={type} onChange={setType}/><SelectControl label="Academic period" options={["2026/2027","2025/2026"]} value={period} onChange={setPeriod}/><SelectControl label="Date range" options={["Last 30 days","This term","Custom range"]} value={range} onChange={setRange}/><Action onClick={()=>notify(`${type} for ${period}, ${range.toLowerCase()}, refreshed from local sample data.`)}>Apply filters</Action></div><div className="kpi-grid"><Kpi label="Attendance rate" value="91.2%" change="Present ÷ eligible sessions" icon="chart" tone="green"/><Kpi label="Present records" value="8,426" change="Confirmed only" icon="check" tone="blue"/><Kpi label="Late arrivals" value="286" change="3.1% of records" icon="clock" tone="amber"/><Kpi label="Confirmed absences" value="521" change="After finalisation" icon="alert" tone="coral"/></div><div className="analytics-grid"><div className="card chart-card"><SectionTitle title={type} subtitle="Weekly attendance trend"/><div className="bar-chart tall">{[86,89,87,91,90,93,92,94].map((v,i)=><div key={i}><i className={`bar-height-${Math.round(v/5)*5}`}/><span>W{i+1}</span></div>)}</div></div><div className="card report-definition"><SectionTitle title="Calculation definition"/><div><strong>Numerator</strong><span>Present + configured excused records</span></div><div><strong>Denominator</strong><span>Eligible finalised session opportunities</span></div><div><strong>Excluded</strong><span>Cancelled sessions and pending records</span></div><div className="data-note"><Icon name="shield" size={16}/><span>Drill-down rows use the same sample record set.</span></div></div></div></>;
}

const awards=[["Perfect Attendance","100% attendance","18 students","Reviewed"],["Most Punctual Student","No late arrivals","24 students","Pending"],["Outstanding Attendance","95% or higher","86 students","Approved"],["Consistency Award","90% every month","42 students","Draft"],["Attendance Improvement","10% term improvement","17 students","Approved"]];
function AwardsPage({ role, notify }: { role:Role; notify:(t:string)=>void }) {
  const [preview,setPreview]=useState(false);
  return <><div className="hero-row"><div><span className="page-title">Awards & certificates</span><span className="page-subtitle">{role==="Student"?"Your earned recognition and verifiable certificates.":"Configure criteria, review eligibility and issue verifiable recognition."}</span></div>{role!=="Student"&&<Action icon="plus" onClick={()=>notify("New award criterion created locally in Draft state.")}>Create award criteria</Action>}</div>{role==="Student"?<div className="award-gallery"><CertificateCard title="Outstanding Attendance" date="Issued 18 July 2026" onClick={()=>setPreview(true)}/><CertificateCard title="Consistency Award" date="Issued 20 March 2026" onClick={()=>setPreview(true)}/></div>:<div className="card directory-card"><DataTable headers={["Award","Criteria","Eligible","Status"]} rows={awards} onRow={()=>setPreview(true)}/></div>}{preview&&<CertificateModal onClose={()=>setPreview(false)} notify={notify}/>}</>;
}
function CertificateCard({ title,date,onClick }:{title:string;date:string;onClick:()=>void}) { return <div className="card award-card" onClick={onClick}><div className="award-seal"><Icon name="award" size={30}/></div><strong>{title}</strong><span>{date}</span><Badge tone="success">Verified</Badge><Action variant="secondary" onClick={onClick}>View certificate</Action></div>; }
function CertificateModal({onClose,notify}:{onClose:()=>void;notify:(t:string)=>void}) { return <div className="modal-backdrop"><div className="certificate-modal"><div className="certificate"><span className="cert-kicker">Northbridge Academy</span><span className="cert-title">Certificate of Achievement</span><span className="cert-copy">This certificate is proudly presented to</span><strong>Amelia Kim</strong><span className="cert-award">Outstanding Attendance</span><span className="cert-copy">For achieving 96.8% attendance during the 2025/2026 academic period</span><div className="cert-meta"><span>Dr. Eleanor Brooks<br/>Authorised signatory</span><span>NTR-CERT-2026-00842<br/>Issued 18 July 2026</span></div></div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action variant="secondary" icon="shield" onClick={()=>notify("Verification NTR-CERT-2026-00842: valid, issued, not revoked.")}>Verify</Action><Action icon="download" onClick={()=>window.print()}>Print / save PDF</Action></div></div></div>; }

function NotificationsPage({ role }: { role:Role }) {
  const [read,setRead]=useState(false);
  const items=role==="Student"?[["Confirmed absence","DES-110 · 19 September · Finalised session","Delivered"],["Certificate issued","Outstanding Attendance is ready to download","Delivered"],["Course enrolment","You were enrolled in CSC-201","Delivered"]]:[["Pending approvals","12 student applications require review","Pending"],["Session finalised","CSC-201 completed by Dr. Maya Chen","Delivered"],["Email delivery failed","1 absence email will retry automatically","Failed"]];
  return <><div className="hero-row"><div><span className="page-title">Notifications</span><span className="page-subtitle">In-app activity and truthful delivery states. Queued email is not shown as delivered.</span></div><Action variant="secondary" disabled={read} onClick={()=>setRead(true)}>{read?"All read":"Mark all as read"}</Action></div><div className={`card notification-list ${read?"is-read":""}`}>{items.map((n,i)=><div className="notification-row" key={n[0]}><div className="quick-row__icon"><Icon name={i===2?"mail":"bell"}/></div><div><strong>{n[0]}</strong><span>{n[1]}</span><small>{i+1} hour{i?"s":""} ago</small></div><Badge tone={toneFor(n[2])}>{n[2]}</Badge></div>)}</div><div className="security-note"><Icon name="shield"/><div><strong>Absence notification policy</strong><span>One affected-student notification is queued only after finalisation. Duplicate keys prevent repeated delivery. No guardian contacts are collected.</span></div></div></>;
}
function AuditPage() {
  const rows=[["30 Sep · 10:34","Olivia West","Finalised session","CSC-201 · 30 Sep","In progress → Finalised"],["30 Sep · 09:21","Dr. Maya Chen","Corrected attendance","NTR-2026-000130","Pending → Present"],["29 Sep · 16:08","Eleanor Brooks","Suspended account","ADM-006","Active → Suspended"],["29 Sep · 14:42","Olivia West","Assigned instructor","BUS-105","Unassigned → James Okafor"]];
  return <><div className="hero-row"><div><span className="page-title">Audit logs</span><span className="page-subtitle">Traceable demonstrations of sensitive account, course and attendance changes.</span></div><Action variant="secondary" icon="download" onClick={()=>downloadFile("audit-log.csv",rows.map(r=>r.join(",")).join("\n"))}>Export log</Action></div><div className="card directory-card"><DataTable headers={["Timestamp","Actor","Action","Target","Change"]} rows={rows}/></div></>;
}
function SettingsPage({ role, notify }:{role:Role;notify:(t:string)=>void}) {
  const [late,setLate]=useState("15 minutes"); const [expiry,setExpiry]=useState("45 seconds");
  const [name,setName]=useState("Amelia Kim"); const [phone,setPhone]=useState("+1 555 014 8290"); const [excused,setExcused]=useState("Exclude from denominator");
  return <><div className="hero-row"><div><span className="page-title">{role==="Student"?"My profile":"Settings"}</span><span className="page-subtitle">{role==="Student"?"Manage permitted personal information. Student ID and attendance are read-only.":"Institutional policy defaults for this local demonstration."}</span></div><Action onClick={()=>notify("Settings saved locally. Backend policy enforcement is not connected.")}>Save changes</Action></div><div className="settings-grid"><div className="card settings-card"><SectionTitle title={role==="Student"?"Profile information":"Attendance policy"}/>{role==="Student"?<><Field label="Full name" value={name} onChange={setName}/><Field label="Contact number" value={phone} onChange={setPhone}/><div className="field"><span>Student ID (read-only)</span><div className="field__control is-readonly">NTR-2026-000123</div></div></>:<><SelectControl label="Late threshold" options={["10 minutes","15 minutes","20 minutes"]} value={late} onChange={setLate}/><SelectControl label="Session QR expiry" options={["30 seconds","45 seconds","60 seconds"]} value={expiry} onChange={setExpiry}/><SelectControl label="Excused reporting" options={["Exclude from denominator","Count as present","Count as absent"]} value={excused} onChange={setExcused}/></>}</div><div className="card settings-card"><SectionTitle title="Security and access"/><div className="setting-row"><div><strong>Deny-by-default permissions</strong><span>Required for future backend RLS policies</span></div><Badge tone="success">Required</Badge></div><div className="setting-row"><div><strong>Session validation</strong><span>Server validation required before confirmation</span></div><Badge tone="warning">Backend needed</Badge></div><div className="setting-row"><div><strong>Audit retention</strong><span>Preserve original and corrected values</span></div><Badge tone="success">Configured</Badge></div></div></div></>;
}
function OfflineModal({onClose,notify}:{onClose:()=>void;notify:(t:string)=>void}) {
  const [state,setState]=useState("Waiting to sync");
  return <div className="modal-backdrop"><div className="modal"><div className="modal__head"><div><span className="section-title__main">Offline attendance queue</span><span>Local staff records are not confirmed until server validation.</span></div><div className="icon-action" onClick={onClose}><Icon name="close"/></div></div><div className="sync-list">{[["OFF-1042","NTR-2026-000132",state],["OFF-1043","NTR-2026-000137","Conflict"],["OFF-1044","NTR-2026-000141","Rejected"]].map(r=><div key={r[0]}><div><strong>{r[1]}</strong><span>{r[0]} · CSC-201</span></div><Badge tone={toneFor(r[2])}>{r[2]}</Badge></div>)}</div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action icon="wifi" onClick={()=>{setState("Synced");notify("1 record accepted; conflict and rejected records remain for review.");}}>Simulate sync</Action></div></div></div>;
}
function StateBlock({icon,title,detail}:{icon:IconName;title:string;detail:string}) { return <div className="state-block"><Icon name={icon} size={28}/><strong>{title}</strong><span>{detail}</span></div>; }

function RoleSwitcher({ role, onChange, onClose }:{role:Role;onChange:(r:Role)=>void;onClose:()=>void}) {
  return <div className="modal-backdrop"><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">Switch demonstration role</span><span>Frontend preview only. Production roles require backend authorization.</span></div><div className="icon-action" onClick={onClose}><Icon name="close"/></div></div><div className="role-grid">{(["Super Admin","Admin","Instructor","Student"] as Role[]).map(r=><div className={`role-option ${r===role?"active":""}`} key={r} onClick={()=>onChange(r)}><span className="avatar avatar--blue">{users[r].initials}</span><div><strong>{r}</strong><span>{users[r].name}</span></div>{r===role&&<Icon name="check" size={17}/>}</div>)}</div></div></div>;
}

export default function App() {
  const [demoMode,setDemoMode]=useState(() => new URLSearchParams(window.location.search).get("demo") === "1");
  const [signedIn,setSignedIn]=useState(() => new URLSearchParams(window.location.search).get("demo") === "1");
  const [role,setRole]=useState<Role>("Admin");
  const [active,setActive]=useState("Dashboard");
  const [mobileOpen,setMobileOpen]=useState(false);
  const [roleOpen,setRoleOpen]=useState(false);
  const [scannerOpen,setScannerOpen]=useState(false);
  const [offlineOpen,setOfflineOpen]=useState(false);
  const [toast,setToast]=useState("");
  const nav=navByRole[role];
  const user=users[role];
  const notify=(text:string)=>{setToast(text);window.setTimeout(()=>setToast(""),4200);};
  const navigate=(page:string)=>{setActive(page);setMobileOpen(false);window.scrollTo(0,0);};
  const changeRole=(next:Role)=>{setRole(next);setActive("Dashboard");setRoleOpen(false);notify(`Demo role changed to ${next}.`);};
  const signOut=()=>{setSignedIn(false);setDemoMode(false);setRoleOpen(false);window.history.replaceState(null,"",window.location.pathname);};
  useEffect(()=>{if(!nav.some(n=>n.label===active) && active!=="Dashboard")setActive("Dashboard");},[role]);
  const page=useMemo(()=>{
    if(active==="Dashboard") return <Dashboard role={role} navigate={navigate} openModal={(type)=>type==="sync"&&setOfflineOpen(true)}/>;
    if(["Students","Student Approvals","Instructors","Instructor Oversight","Admin Management","Courses","My Courses","My Students","Enrolments","Class Sessions"].includes(active)) return <DirectoryPage page={active} notify={notify}/>;
    if(active.includes("Attendance")||["Check In","Daily Attendance","Session History","QR Attendance Scanner"].includes(active)) return <AttendancePage role={role} page={active} openScanner={()=>setScannerOpen(true)} notify={notify}/>;
    if(active.includes("Report")) return <ReportsPage role={role} notify={notify}/>;
    if(active==="Awards & Certificates") return <AwardsPage role={role} notify={notify}/>;
    if(active==="Notifications") return <NotificationsPage role={role}/>;
    if(active==="My Digital ID") return <DigitalId notify={notify}/>;
    if(active==="Audit Logs") return <AuditPage/>;
    return <SettingsPage role={role} notify={notify}/>;
  },[active,role]);
  if(!signedIn) return <AuthScreen onPreview={()=>{setDemoMode(true);setSignedIn(true);window.history.replaceState(null,"",window.location.pathname+"?demo=1");}}/>;
  return <div className="app-shell">
    <aside className={`sidebar ${mobileOpen?"sidebar--open":""}`}>
      <div className="brand"><div className="brand__mark"><span/><span/><span/></div><span className="brand__name">NTrack</span></div>
      <div className="role-card" role={demoMode ? "button" : undefined} tabIndex={demoMode ? 0 : undefined} onClick={demoMode ? ()=>setRoleOpen(true) : undefined} onKeyDown={demoMode ? (e)=>activate(e,()=>setRoleOpen(true)) : undefined}><span className="avatar avatar--admin">{user.initials}</span><div><strong>{user.name}</strong><span>{user.title}</span></div><Icon name="arrow" size={15}/></div>
      <nav className="nav-list" aria-label={`${role} navigation`}><span className="nav-label">{role} workspace</span>{nav.map(item=><div role="button" tabIndex={0} className={`nav-item ${active===item.label?"nav-item--active":""}`} key={item.label} onClick={()=>navigate(item.label)} onKeyDown={(e)=>activate(e,()=>navigate(item.label))}><Icon name={item.icon}/><span>{item.label}</span>{item.label.includes("Approval")&&<small>12</small>}</div>)}<span className="nav-label nav-label--lower">Account</span>{!nav.some(i=>i.label.includes("Profile"))&&<div className="nav-item" onClick={()=>navigate(role==="Student"?"My Profile":"Settings")}><Icon name="person"/><span>Profile</span></div>}<div className="nav-item" onClick={signOut}><Icon name="logout"/><span>Sign out</span></div></nav>
      <div className="sidebar-footer"><div className="sync-state"><span className="live-dot"/><div><strong>Demo data online</strong><span>No backend connected</span></div></div><span className="version">NTrack frontend preview · v1.1</span></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="mobile-menu" role="button" tabIndex={0} onClick={()=>setMobileOpen(!mobileOpen)}><Icon name={mobileOpen?"close":"menu"}/></div><div className="breadcrumbs"><span>{role}</span><Icon name="arrow" size={14}/><strong>{active}</strong></div><div className="topbar__right"><div className="backend-pill"><span className="live-dot"/><span>Local demo</span></div><div className="icon-action" onClick={()=>navigate("Notifications")}><Icon name="bell"/><i/></div><div className="profile" onClick={demoMode ? ()=>setRoleOpen(true) : undefined}><span className="avatar avatar--admin">{user.initials}</span><div><strong>{user.name}</strong><span>{role}</span></div><Icon name="arrow" size={14}/></div></div></header>
      <main className="main-content">{page}</main>
      <div className="mobile-nav">{nav.slice(0,4).map(item=><div className={active===item.label?"active":""} key={item.label} onClick={()=>navigate(item.label)}><Icon name={item.icon}/><span>{item.label.replace(" Management","").replace("Student ","")}</span></div>)}</div>
    </div>
    {mobileOpen&&<div className="sidebar-scrim" onClick={()=>setMobileOpen(false)}/>}
    {demoMode && roleOpen&&<RoleSwitcher role={role} onChange={changeRole} onClose={()=>setRoleOpen(false)}/>}
    {scannerOpen&&<ScannerPanelModal onClose={()=>setScannerOpen(false)} notify={notify}/>}
    {offlineOpen&&<OfflineModal onClose={()=>setOfflineOpen(false)} notify={notify}/>}
    {toast&&<div className="toast"><Icon name="check" size={18}/><span>{toast}</span><div onClick={()=>setToast("")}><Icon name="close" size={15}/></div></div>}
  </div>;
}
function ScannerPanelModal({onClose,notify}:{onClose:()=>void;notify:(t:string)=>void}) {
  const [state,setState]=useState("Ready for next student");
  return <div className="modal-backdrop"><div className="modal"><div className="modal__head"><div><span className="section-title__main">Scan student ID</span><span>CSC-201 · Computer Studies</span></div><div className="icon-action" onClick={onClose}><Icon name="close"/></div></div><div className="scanner"><div className="scanner__beam"/><span className="corner corner--tl"/><span className="corner corner--tr"/><span className="corner corner--bl"/><span className="corner corner--br"/><div className="scanner__content"><Icon name="scan" size={42}/><strong>Camera preview</strong><span>{state}</span></div></div><div className="scanner-status"><span className="live-dot"/><div><strong>Scanner active</strong><span>{state}</span></div><Badge tone="success">34 checked in</Badge></div><div className="modal__actions"><Action variant="secondary" onClick={onClose}>Close</Action><Action onClick={()=>{setState("Duplicate blocked · Present at 09:04");notify("Duplicate prevented. Existing record displayed; no new attendance created.");}}>Simulate scan</Action></div></div></div>;
}
