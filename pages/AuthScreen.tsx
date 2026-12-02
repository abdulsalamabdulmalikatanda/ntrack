import { useState, type FormEvent } from "react";
import { Field, Icon } from "../components/ui";

const programmes = ["Computer Studies", "Business Studies", "Design Studies"];
const coursesByProgramme: Record<string, string[]> = {
  "Computer Studies": ["Introduction to Computing", "Web Development", "Database Systems", "Computer Networks"],
  "Business Studies": ["Business Fundamentals", "Accounting Principles", "Marketing", "Entrepreneurship"],
  "Design Studies": ["Design Principles", "Visual Communication", "Digital Illustration", "User Experience Design"],
};

export default function AuthScreen({ onPreview }: { onPreview: () => void }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [programme, setProgramme] = useState("");
  const [courses, setCourses] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const availableCourses = coursesByProgramme[programme] ?? [];

  const changeMode = (next: "login" | "register" | "forgot") => {
    setMode(next);
    setMessage("");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "forgot") {
      setMessage("Password reset is a preview only. Email-based reset links will be sent when secure authentication is connected.");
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
    setMessage("Authentication is not connected in this preview. Your credentials have not been sent or stored.");
  };

  const toggleCourse = (course: string) => {
    setCourses(current => current.includes(course) ? current.filter(item => item !== course) : [...current, course]);
  };

  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><img className="brand__mark" src="https://www.ontells.com/imgs/all/ntells-logo-1.png" alt="NTrack logo" /><span className="brand__name">Track</span></div><span>Institutional attendance and academic management.</span><div className="auth-trust"><Icon name="shield" size={30}/><div><strong>Secure institutional access</strong><span>Your workspace is determined by your approved account permissions.</span></div></div></div>
    <div className="auth-panel">
      <div className="auth-card card">
        <span className="page-title">{mode === "login" ? "Welcome back" : mode === "register" ? "Student registration" : "Reset your password"}</span>
        <span className="page-subtitle">{mode === "login" ? "Sign in with your institutional account." : mode === "register" ? "Enter the essential details needed to create your student application." : "Enter the email address linked to your account."}</span>
        {mode !== "forgot" && <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => changeMode("login")}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => changeMode("register")}>Student registration</button>
        </div>}
        <form className="auth-form" onSubmit={submit}>
          {mode === "register" && <>
            <Field label="Full name" value={name} placeholder="Enter your full name" onChange={setName} autoComplete="name" required />
            <Field label="Phone number (optional)" value={phone} placeholder="Enter your phone number if required" onChange={setPhone} inputType="tel" autoComplete="tel" />
          </>}
          <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />
          {mode === "register" && <>
            <label className="field"><span>Programme</span><select className="field__control" value={programme} required onChange={event => { setProgramme(event.target.value); setCourses([]); }}><option value="">Select your programme</option>{programmes.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
            {programme && <fieldset className="course-picker"><legend>Course selection</legend><span className="course-picker__hint">Select the courses you are applying to enrol in.</span>{availableCourses.map(course => <label className="course-option" key={course}><input type="checkbox" checked={courses.includes(course)} onChange={() => toggleCourse(course)}/><span>{course}</span></label>)}</fieldset>}
          </>}
          {mode !== "forgot" && <Field label="Password" value={password} placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "register" ? "new-password" : "current-password"} required />}
          {mode === "register" && <Field label="Confirm password" value={confirmation} placeholder="Re-enter your password" onChange={setConfirmation} secret autoComplete="new-password" required />}
          {message && <div className={message.startsWith("This is a preview") || message.startsWith("Password reset is a preview") ? "form-message info" : "form-message error"} role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          <button className="action action--primary auth-submit" type="submit">{mode === "login" ? "Sign in" : mode === "register" ? "Submit student application" : "Send password reset link"}</button>
        </form>
        {mode === "register" && <div className="auth-google-wrap"><span className="auth-or">or</span><button className="action action--secondary auth-submit auth-google" type="button" onClick={() => setMessage("Google sign-in will be available when secure authentication is connected.")}><strong>G</strong>Continue with Google</button></div>}
        {mode === "forgot" && <button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button>}
        <div className="preview-access">
          <div className="divider"><span>Interface preview</span></div>
          <button className="action action--secondary auth-submit" type="button" onClick={onPreview}>Open sample workspace</button>
          <div className="mock-notice"><Icon name="alert" size={16}/><span>Preview only. Sample records are used; no real account or attendance data is changed.</span></div>
        </div>
      </div>
    </div>
  </div>;
}
