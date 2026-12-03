import { useState, type FormEvent } from "react";
import { Field, Icon } from "../components/ui";
import type { Role } from "../types";

const programmes = ["Computer Studies", "Business Studies", "Design Studies"];
const coursesByProgramme: Record<string, string[]> = {
  "Computer Studies": ["Introduction to Computing", "Web Development", "Database Systems", "Computer Networks"],
  "Business Studies": ["Business Fundamentals", "Accounting Principles", "Marketing", "Entrepreneurship"],
  "Design Studies": ["Design Principles", "Visual Communication", "Digital Illustration", "User Experience Design"],
};

const demoPassword = "NTrackDemo!2026";
const demoAccounts: { role: Role; email: string }[] = [
  { role: "Super Admin", email: "superadmin@ntrack.demo" },
  { role: "Admin", email: "admin@ntrack.demo" },
  { role: "Instructor", email: "instructor@ntrack.demo" },
  { role: "Student", email: "student@ntrack.demo" },
];

export default function AuthScreen({ onPreview, onDemoLogin }: { onPreview: () => void; onDemoLogin: (role: Role) => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [programme, setProgramme] = useState("");
  const [courses, setCourses] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [resetPreviewSubmitted, setResetPreviewSubmitted] = useState(false);
  const availableCourses = coursesByProgramme[programme] ?? [];

  const changeMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setMessage("");
    setResetPreviewSubmitted(false);
    setResetPreviewSubmitted(false);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "forgot") {
      setMessage("Preview request recorded on this screen only. No email was sent and no password or account details were changed. A secure, time-limited reset link will be available after authentication is connected.");
      setResetPreviewSubmitted(true);
      return;
    }
    if (mode === "register") {
      if (password.length < 8) {
        setMessage("Use a password with at least 8 characters.");
        return;
      }
      if (password !== confirmation) {
        setMessage("The passwords do not match. Please check and try again.");
        return;
      }
      if (courses.length === 0) {
        setMessage("Select at least one course to continue.");
        return;
      }
      setMessage("This is a preview. Your application has not been submitted. Student account creation, email verification and Admin approval will be enabled with authentication.");
      return;
    }
    const account = demoAccounts.find(item => item.email === email.trim().toLowerCase());
    if (account && password === demoPassword) { onDemoLogin(account.role); return; }
    setMessage("Those details do not match a NTrack demo account. Choose a demo role below to fill in its test credentials.");
  };

  const toggleCourse = (course: string) => {
    setCourses(current => current.includes(course) ? current.filter(item => item !== course) : [...current, course]);
  };

  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="NTrack logo" /></div><span>Institutional attendance and academic management.</span><div className="auth-trust"><Icon name="shield" size={30}/><div><strong>Secure institutional access</strong><span>Your workspace is determined by your approved account permissions.</span></div></div></div>
    <div className="auth-panel">
      <div className="auth-card card">
        <span className="page-title">{mode === "login" ? "Welcome back" : mode === "register" ? "Student registration" : "Reset your password"}</span>
        <span className="page-subtitle">{mode === "login" ? "Sign in with your institutional account." : mode === "register" ? "Enter the essential details needed to create your student application." : "Enter the email address linked to your account."}</span>
        {mode !== "forgot" && <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => changeMode("login")}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => changeMode("register")}>Student registration</button>
        </div>}
        {mode === "forgot" && resetPreviewSubmitted ? <div className="auth-form" role="status"><div className="form-message info"><Icon name="shield" size={16}/>Recovery request preview created for <strong>{email.trim()}</strong>.</div><div className="mock-notice"><Icon name="alert" size={16}/><span>No reset email was sent and no password was changed. This screen is a frontend preview; secure recovery requires a verified, single-use reset link from the authentication service.</span></div><button className="action action--secondary auth-submit" type="button" onClick={() => { setResetPreviewSubmitted(false); setMessage(""); }}>Use a different email</button><button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button></div> : <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <>
            <Field label="Full name" value={name} placeholder="Enter your full name" onChange={setName} autoComplete="name" required />
            <Field label="Phone number (optional)" value={phone} placeholder="Enter your phone number if required" onChange={setPhone} inputType="tel" autoComplete="tel" />
          </>}
          {!(mode === "forgot" && resetPreviewSubmitted) && <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />}
          {mode === "register" && <>
            <label className="field"><span>Programme</span><select className="field__control" value={programme} required onChange={event => { setProgramme(event.target.value); setCourses([]); }}><option value="">Select your programme</option>{programmes.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
            {programme && <fieldset className="course-picker"><legend>Course selection</legend><span className="course-picker__hint">Select the courses you are applying to enrol in.</span>{availableCourses.map(course => <label className="course-option" key={course}><input type="checkbox" checked={courses.includes(course)} onChange={() => toggleCourse(course)}/><span>{course}</span></label>)}</fieldset>}
          </>}
          {mode !== "forgot" && <Field label="Password" value={password} placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "register" ? "new-password" : "current-password"} required />}
          {mode === "register" && <Field label="Confirm password" value={confirmation} placeholder="Re-enter your password" onChange={setConfirmation} secret autoComplete="new-password" required />}
          {message && <div className={message.startsWith("This is a preview") || message.startsWith("Preview request recorded") ? "form-message info" : "form-message error"} role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          {!(mode === "forgot" && resetPreviewSubmitted) && <button className="action action--primary auth-submit" type="submit">{mode === "login" ? "Sign in" : mode === "register" ? "Submit student application" : "Preview reset request"}</button>}
        </form>}
        {mode === "register" && <div className="auth-google-wrap"><span className="auth-or">or</span><button className="action action--secondary auth-submit auth-google" type="button" onClick={() => setMessage("Google sign-in will be available when secure authentication is connected.")}><strong>G</strong>Continue with Google</button></div>}
        {mode === "forgot" && <div className="auth-recovery-actions">{resetPreviewSubmitted && <button className="auth-back" type="button" onClick={() => { setResetPreviewSubmitted(false); setMessage(""); }}>Use a different email</button>}<button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button></div>}
        {mode === "login" && <div className="preview-access">
          <div className="divider"><span>Demo sign-in accounts</span></div>
          <div className="demo-account-list">
            {demoAccounts.map(account => <button className="demo-account" type="button" key={account.role} onClick={() => { setEmail(account.email); setPassword(demoPassword); setMessage(""); }}>
              <span><strong>{account.role}</strong><small>{account.email}</small></span><b>Use</b>
            </button>)}
          </div>
          <div className="demo-password-note"><strong>Demo password:</strong> <code>{demoPassword}</code></div>
          <div className="mock-notice"><Icon name="alert" size={16}/><span>Demo-only access. These test credentials are checked in your browser; they are not sent to a server or stored as real accounts. All changes use sample data.</span></div>
          <div className="divider"><span>Or explore without sign-in</span></div>
          <button className="action action--secondary auth-submit" type="button" onClick={onPreview}>Open sample workspace</button>
        </div>}
      </div>
    </div>
  </div>;
}
