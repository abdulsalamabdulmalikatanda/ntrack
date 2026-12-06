import { useEffect, useState, type FormEvent } from "react";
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

export default function AuthScreen({ onPreview, onDemoLogin, onSignIn, onStudentRegistration, onGoogleSignIn, authError, onPasswordReset, onUpdatePassword, passwordRecovery }: { onPreview: () => void; onDemoLogin: (role: Role) => void; onSignIn: (email: string, password: string) => Promise<void>; onStudentRegistration: (registration: { fullName: string; email: string; phone: string; programme: string; courses: string[]; password: string }) => Promise<{ emailConfirmationRequired: boolean }>; onGoogleSignIn: () => Promise<void>; authError?: string; onPasswordReset: (email: string) => Promise<void>; onUpdatePassword: (password: string) => Promise<void>; passwordRecovery: boolean }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [busy, setBusy] = useState(false);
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

  useEffect(() => { if (passwordRecovery) { setMode("reset"); setMessage(""); setResetPreviewSubmitted(false); } }, [passwordRecovery]);

  const changeMode = (next: "login" | "register" | "forgot" | "reset") => {
    setMode(next);
    setMessage("");
    setResetPreviewSubmitted(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "forgot") {
      setBusy(true);
      try {
        await onPasswordReset(email.trim());
        setResetPreviewSubmitted(true);
        setMessage("If an account exists for that email, a password recovery link has been sent. Check your inbox and spam folder.");
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Unable to send a recovery email. Please try again.");
      } finally { setBusy(false); }
      return;
    }
    if (mode === "reset") {
      if (password.length < 8) { setMessage("Use a password with at least 8 characters."); return; }
      if (password !== confirmation) { setMessage("The passwords do not match. Please check and try again."); return; }
      setBusy(true);
      try {
        await onUpdatePassword(password);
        setPassword(""); setConfirmation(""); setMessage("Your password has been updated. You can now sign in with your new password.");
        setMode("login");
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Unable to update your password. Request a new recovery link and try again.");
      } finally { setBusy(false); }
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
      setBusy(true);
      setMessage("");
      try {
        const result = await onStudentRegistration({
          fullName: name,
          email,
          phone,
          programme,
          courses,
          password,
        });
        setPassword("");
        setConfirmation("");
        setMessage(result.emailConfirmationRequired
          ? "Your student application has been submitted. Check your email to confirm your address. Your account will remain pending until OnTells reviews it."
          : "Your student application has been created and is awaiting OnTells approval.");
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Unable to submit your student application. Please try again.");
      } finally {
        setBusy(false);
      }
      return;
    }
    const account = demoAccounts.find(item => item.email === email.trim().toLowerCase());
    if (account && password === demoPassword) { onDemoLogin(account.role); return; }
    try {
      await onSignIn(email.trim(), password);
      setMessage("");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to sign in. Check your details and try again.");
    }
  };

  const toggleCourse = (course: string) => {
    setCourses(current => current.includes(course) ? current.filter(item => item !== course) : [...current, course]);
  };

  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="NTrack logo" /></div><span>Institutional attendance and academic management.</span><div className="auth-trust"><Icon name="shield" size={30}/><div><strong>Secure institutional access</strong><span>Your workspace is determined by your approved account permissions.</span></div></div></div>
    <div className="auth-panel">
      <div className="auth-card card">
        <span className="page-title">{mode === "login" ? "Welcome back" : mode === "register" ? "Student registration" : mode === "reset" ? "Choose a new password" : "Reset your password"}</span>
        <span className="page-subtitle">{mode === "login" ? "Sign in with your institutional account." : mode === "register" ? "Enter the essential details needed to create your student application." : mode === "reset" ? "Choose a new password for your OnTells account." : "Enter the email address linked to your account."}</span>
        {authError && mode === "login" && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{authError}</div>}
        {(mode === "login" || mode === "register") && <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => changeMode("login")}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => changeMode("register")}>Student registration</button>
        </div>}
        {mode === "forgot" && resetPreviewSubmitted ? <div className="auth-form" role="status"><div className="form-message info"><Icon name="shield" size={16}/>{message}</div><div className="mock-notice"><Icon name="alert" size={16}/><span>For security, the page does not reveal whether an account with that email exists.</span></div></div> : <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <>
            <Field label="Full name" value={name} placeholder="Enter your full name" onChange={setName} autoComplete="name" required />
            <Field label="Phone number (optional)" value={phone} placeholder="Enter your phone number if required" onChange={setPhone} inputType="tel" autoComplete="tel" />
          </>}
          {mode !== "reset" && <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />}
          {mode === "register" && <>
            <label className="field"><span>Programme</span><select className="field__control" value={programme} required onChange={event => { setProgramme(event.target.value); setCourses([]); }}><option value="">Select your programme</option>{programmes.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
            {programme && <fieldset className="course-picker"><legend>Course selection</legend><span className="course-picker__hint">Select the courses you are applying to enrol in.</span>{availableCourses.map(course => <label className="course-option" key={course}><input type="checkbox" checked={courses.includes(course)} onChange={() => toggleCourse(course)}/><span>{course}</span></label>)}</fieldset>}
          </>}
          {(mode === "login" || mode === "register" || mode === "reset") && <Field label="Password" value={password} placeholder={mode === "register" || mode === "reset" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "login" ? "current-password" : "new-password"} required />}
          {(mode === "register" || mode === "reset") && <Field label="Confirm password" value={confirmation} placeholder="Re-enter your password" onChange={setConfirmation} secret autoComplete="new-password" required />}
          {message && <div className={message.includes("updated") || message.includes("sent") || message.includes("submitted") || message.includes("awaiting") ? "form-message info" : "form-message error"} role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          <button className="action action--primary auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Submit student application" : mode === "reset" ? "Update password" : "Send recovery email"}</button>
        </form>}
        {(mode === "login" || mode === "register") && <div className="auth-google-wrap"><span className="auth-or">or</span><button className="action action--secondary auth-submit auth-google" type="button" disabled={busy} onClick={async () => { setBusy(true); setMessage(""); try { await onGoogleSignIn(); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Unable to continue with Google. Please try again."); } finally { setBusy(false); } }}><strong>G</strong>Continue with Google</button></div>}
        {(mode === "forgot" || mode === "reset") && <div className="auth-recovery-actions">{mode === "forgot" && resetPreviewSubmitted && <button className="auth-back" type="button" onClick={() => { setResetPreviewSubmitted(false); setMessage(""); }}>Use a different email</button>}<button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button></div>}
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
