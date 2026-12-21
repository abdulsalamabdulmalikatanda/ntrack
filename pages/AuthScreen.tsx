import { useEffect, useState, type FormEvent } from "react";
import { Field, Icon } from "../components/ui";
import { getPublicStudentRegistrationCatalogue, type PublicProgramme, type PublicCourse } from "../src/services/publicStudentRegistrationCatalogueService";

export default function AuthScreen({ onSignIn, onStudentRegistration, onGoogleSignIn, authError, onPasswordReset, onUpdatePassword, passwordRecovery }: { onSignIn: (email: string, password: string) => Promise<void>; onStudentRegistration: (registration: { fullName: string; email: string; phone: string; programmeId: string; programmeName: string; courseIds: string[]; courseNames: string[]; password: string }) => Promise<{ emailConfirmationRequired: boolean }>; onGoogleSignIn: () => Promise<void>; authError?: string; onPasswordReset: (email: string) => Promise<void>; onUpdatePassword: (password: string) => Promise<void>; passwordRecovery: boolean }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("login");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [programmes, setProgrammes] = useState<PublicProgramme[]>([]);
  const [catalogueCourses, setCatalogueCourses] = useState<PublicCourse[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);
  const [catalogueError, setCatalogueError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [resetPreviewSubmitted, setResetPreviewSubmitted] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);
  const availableCourses = catalogueCourses.filter(course => course.programme_id === programmeId);
  const selectedProgramme = programmes.find(item => item.id === programmeId) ?? null;
  const selectedCourses = availableCourses.filter(course => courseIds.includes(course.id));

  useEffect(() => { if (passwordRecovery) { setMode("reset"); setMessage(""); setResetPreviewSubmitted(false); } }, [passwordRecovery]);

  useEffect(() => {
    if (mode !== "register" || catalogueLoaded || catalogueLoading) return;
    let active = true;
    setCatalogueLoading(true);
    setCatalogueError("");
    getPublicStudentRegistrationCatalogue()
      .then(data => {
        if (!active) return;
        setProgrammes(data.programmes);
        setCatalogueCourses(data.courses);
      })
      .catch(cause => {
        if (active) setCatalogueError(cause instanceof Error ? cause.message : "Unable to load available programmes and courses.");
      })
      .finally(() => { if (active) { setCatalogueLoading(false); setCatalogueLoaded(true); } });
    return () => { active = false; };
  }, [mode, catalogueLoaded, catalogueLoading]);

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
      if (!phone.trim()) {
        setMessage("Enter your phone number to continue.");
        return;
      }
      if (!programmeId || courseIds.length === 0 || !selectedProgramme) {
        setMessage("Select at least one course to continue.");
        return;
      }
      setBusy(true);
      setMessage("");
      try {
        await onStudentRegistration({
          fullName: name,
          email,
          phone,
          programmeId,
          programmeName: selectedProgramme.name,
          courseIds,
          courseNames: selectedCourses.map(course => course.title),
          password,
        });
        setPassword("");
        setConfirmation("");
        setMessage("");
        setMode("login");
        setApplicationSubmitted(true);
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Unable to submit your student application. Please try again.");
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      await onSignIn(email.trim(), password);
      setMessage("");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Unable to sign in. Check your details and try again.");
    }
  };

  const toggleCourse = (courseId: string) => {
    setCourseIds(current => current.includes(courseId) ? current.filter(item => item !== courseId) : [...current, courseId]);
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
            <Field label="Phone number" value={phone} placeholder="Enter your phone number" onChange={setPhone} inputType="tel" autoComplete="tel" required />
          </>}
          {mode !== "reset" && <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />}
          {mode === "register" && <>
            <label className="field"><span>Programme</span><select className="field__control" value={programmeId} required disabled={catalogueLoading || Boolean(catalogueError)} onChange={event => { setProgrammeId(event.target.value); setCourseIds([]); }}><option value="">{catalogueLoading ? "Loading programmes…" : "Select your programme"}</option>{programmes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            {catalogueError && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{catalogueError}<button type="button" onClick={() => { setProgrammes([]); setCatalogueCourses([]); setCatalogueLoaded(false); setCatalogueError(""); }}>Retry</button></div>}
            {programmeId && <fieldset className="course-picker"><legend>Course selection</legend><span className="course-picker__hint">Select the courses you are applying to enrol in.</span>{availableCourses.length === 0 ? <span className="course-picker__hint">No active courses are currently available under this programme.</span> : availableCourses.map(course => <label className="course-option" key={course.id}><input type="checkbox" checked={courseIds.includes(course.id)} onChange={() => toggleCourse(course.id)}/><span>{course.title}</span></label>)}</fieldset>}
          </>}
          {(mode === "login" || mode === "register" || mode === "reset") && <Field label="Password" value={password} placeholder={mode === "register" || mode === "reset" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "login" ? "current-password" : "new-password"} required />}
          {(mode === "register" || mode === "reset") && <Field label="Confirm password" value={confirmation} placeholder="Re-enter your password" onChange={setConfirmation} secret autoComplete="new-password" required />}
          {message && <div className={message.includes("updated") || message.includes("sent") || message.includes("submitted") || message.includes("awaiting") ? "form-message info" : "form-message error"} role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          <button className="action action--primary auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Submit student application" : mode === "reset" ? "Update password" : "Send recovery email"}</button>
        </form>}
        {(mode === "login" || mode === "register") && <div className="auth-google-wrap"><span className="auth-or">or</span><button className="action action--secondary auth-submit auth-google" type="button" disabled={busy} onClick={async () => { setBusy(true); setMessage(""); try { await onGoogleSignIn(); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Unable to continue with Google. Please try again."); } finally { setBusy(false); } }}><strong>G</strong>Continue with Google</button></div>}
        {(mode === "forgot" || mode === "reset") && <div className="auth-recovery-actions">{mode === "forgot" && resetPreviewSubmitted && <button className="auth-back" type="button" onClick={() => { setResetPreviewSubmitted(false); setMessage(""); }}>Use a different email</button>}<button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button></div>}
      </div>
    </div>
    {applicationSubmitted && <div className="auth-success-overlay" role="dialog" aria-modal="true" aria-labelledby="application-success-title">
      <div className="auth-success-modal">
        <div className="auth-success-icon"><Icon name="check" size={26}/></div>
        <h2 id="application-success-title">Application submitted!</h2>
        <p>Your student application has been received by OnTells Academy.</p>
        <p><strong>Next step:</strong> Check your email and confirm your email address. Email confirmation verifies that the address belongs to you; it does not approve your student application.</p>
        <p>Your account will remain pending until an administrator reviews and approves it. You can sign in after approval.</p>
        <button className="action action--primary auth-submit" type="button" onClick={() => setApplicationSubmitted(false)}>Go to sign in</button>
      </div>
    </div>}
  </div>;
}
