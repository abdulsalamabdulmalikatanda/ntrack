import { useEffect, useState, type FormEvent } from "react";
import { Field, Icon } from "../components/ui";
import { getPublicActiveTrainingShifts, type PublicTrainingShift } from "../src/services/publicStudentRegistrationCatalogueService";

export default function AuthScreen({ onSignIn, onStudentRegistration, onGoogleSignIn, authError, onPasswordReset, onUpdatePassword, passwordRecovery, googleOnboarding, onGoogleStudentOnboarding }: { googleOnboarding?: { fullName: string; email: string }; onGoogleStudentOnboarding?: (details: { fullName: string; phone: string; shiftIds: string[] }) => Promise<void>; onSignIn: (email: string, password: string) => Promise<void>; onStudentRegistration: (registration: { fullName: string; email: string; phone: string; shiftIds: string[]; shiftNames: string[]; password: string }) => Promise<{ emailConfirmationRequired: boolean }>; onGoogleSignIn: () => Promise<void>; authError?: string; onPasswordReset: (email: string) => Promise<void>; onUpdatePassword: (password: string) => Promise<void>; passwordRecovery: boolean }) {
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset" | "google-onboarding">(googleOnboarding ? "google-onboarding" : "login");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedShiftIds, setSelectedShiftIds] = useState<string[]>([]);
  const [shiftMenuOpen, setShiftMenuOpen] = useState(false);
  const [shifts, setShifts] = useState<PublicTrainingShift[]>([]);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [catalogueLoaded, setCatalogueLoaded] = useState(false);
  const [catalogueError, setCatalogueError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [resetPreviewSubmitted, setResetPreviewSubmitted] = useState(false);
  const [applicationSubmitted, setApplicationSubmitted] = useState(false);
  const selectedShifts = shifts.filter(item => selectedShiftIds.includes(item.id));

  useEffect(() => { if (googleOnboarding) { setName(googleOnboarding.fullName || ""); setEmail(googleOnboarding.email || ""); setMode("google-onboarding"); } }, [googleOnboarding]);

  useEffect(() => { if (passwordRecovery) { setMode("reset"); setMessage(""); setResetPreviewSubmitted(false); } }, [passwordRecovery]);

  useEffect(() => {
    if ((mode !== "register" && mode !== "google-onboarding") || catalogueLoaded || catalogueLoading) return;
    let active = true;
    setCatalogueLoading(true);
    setCatalogueError("");
    getPublicActiveTrainingShifts()
      .then(data => {
        if (!active) return;
        setShifts(data);
      })
      .catch(cause => {
        if (active) setCatalogueError(cause instanceof Error ? cause.message : "Unable to load available shifts.");
      })
      .finally(() => { if (active) { setCatalogueLoading(false); setCatalogueLoaded(true); } });
    return () => { active = false; };
  }, [mode, catalogueLoaded]);

  const changeMode = (next: "login" | "register" | "forgot" | "reset") => {
    setMode(next);
    setMessage("");
    setResetPreviewSubmitted(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mode === "google-onboarding") {
      if (!phone.trim()) { setMessage("Enter your phone number to continue."); return; }
      if (selectedShiftIds.length < 1 || selectedShifts.length !== selectedShiftIds.length) { setMessage("Select at least one available shift."); return; }
      setBusy(true); setMessage("");
      try {
        if (!onGoogleStudentOnboarding) throw new Error("Google registration completion is unavailable. Please try again.");
        await onGoogleStudentOnboarding({ fullName: name.trim(), phone: phone.trim(), shiftIds: selectedShiftIds });
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Unable to complete Google registration. Please try again.");
      } finally { setBusy(false); }
      return;
    }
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
      if (selectedShiftIds.length < 1 || selectedShifts.length !== selectedShiftIds.length) {
        setMessage("Select at least one available shift to continue.");
        return;
      }
      setBusy(true);
      setMessage("");
      try {
        await onStudentRegistration({
          fullName: name,
          email,
          phone,
          shiftIds: selectedShiftIds,
          shiftNames: selectedShifts.map(item => item.name),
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

  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="NTrack logo" /></div><span>Institutional attendance and academic management.</span><div className="auth-trust"><Icon name="shield" size={30}/><div><strong>Secure institutional access</strong><span>Your workspace is determined by your approved account permissions.</span></div></div></div>
    <div className="auth-panel">
      <div className="auth-card card">
        <span className="page-title">{mode === "login" ? "Welcome back" : mode === "register" || mode === "google-onboarding" ? "Student registration" : mode === "reset" ? "Choose a new password" : "Reset your password"}</span>
        <span className="page-subtitle">{mode === "login" ? "Sign in with your institutional account." : mode === "register" ? "Enter the essential details needed to create your student application." : mode === "google-onboarding" ? "Complete your student details to finish creating your NTrack account." : mode === "reset" ? "Choose a new password for your OnTells account." : "Enter the email address linked to your account."}</span>
        {authError && mode === "login" && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{authError}</div>}
        {!googleOnboarding && (mode === "login" || mode === "register") && <div className="auth-tabs" role="tablist" aria-label="Account access">
          <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => changeMode("login")}>Sign in</button>
          <button type="button" role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => changeMode("register")}>Student registration</button>
        </div>}
        {mode === "forgot" && resetPreviewSubmitted ? <div className="auth-form" role="status"><div className="form-message info"><Icon name="shield" size={16}/>{message}</div><div className="mock-notice"><Icon name="alert" size={16}/><span>For security, the page does not reveal whether an account with that email exists.</span></div></div> : <form className="auth-form" onSubmit={submit}>
          {(mode === "register" || mode === "google-onboarding") && <>
            <Field label="Full name" value={name} placeholder="Enter your full name" onChange={setName} autoComplete="name" required />
            <Field label="Phone number" value={phone} placeholder="Enter your phone number" onChange={setPhone} inputType="tel" autoComplete="tel" required />
          </>}
          {mode !== "reset" && mode !== "google-onboarding" && <Field label="Email address" value={email} placeholder="name@institution.edu" onChange={setEmail} inputType="email" autoComplete="email" required />}
          {(mode === "register" || mode === "google-onboarding") && <>
            <div className="field"><span>Choose your shift(s)</span><span className="page-subtitle">Select one or more shifts. The institution can manage your assignments later.</span><div style={{ position: "relative", marginTop: 8 }}><button type="button" className="field__control" aria-haspopup="listbox" aria-expanded={shiftMenuOpen} disabled={catalogueLoading || Boolean(catalogueError) || shifts.length === 0} onClick={() => setShiftMenuOpen(open => !open)} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", textAlign: "left", cursor: "pointer" }}><span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{catalogueLoading ? "Loading shifts…" : selectedShifts.length ? selectedShifts.map(item => item.name).join(", ") : "Select your shift(s)"}</span><span aria-hidden="true">{shiftMenuOpen ? "▲" : "▼"}</span></button>{shiftMenuOpen && <div role="listbox" aria-multiselectable="true" aria-label="Available shifts" style={{ position: "absolute", zIndex: 20, top: "calc(100% + 6px)", left: 0, right: 0, padding: 8, border: "1px solid var(--border, #d0d5dd)", borderRadius: 10, background: "var(--surface, #fff)", boxShadow: "0 12px 28px rgba(16,24,40,.14)", display: "grid", gap: 4 }}>{shifts.map(shift => <label key={shift.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 8px", borderRadius: 7, cursor: "pointer" }}><input type="checkbox" checked={selectedShiftIds.includes(shift.id)} onChange={event => setSelectedShiftIds(current => event.target.checked ? [...current, shift.id] : current.filter(id => id !== shift.id))} /><span>{shift.name}</span></label>)}<button type="button" className="action action--secondary" style={{ justifySelf: "end", padding: "7px 14px" }} onClick={() => setShiftMenuOpen(false)}>Done</button></div>}</div>{selectedShifts.length > 0 && <span className="page-subtitle" style={{ marginTop: 5 }}>{selectedShifts.length} shift{selectedShifts.length === 1 ? "" : "s"} selected</span>}</div>
            {catalogueError && <div className="form-message error" role="alert"><Icon name="alert" size={16}/>{catalogueError}<button type="button" onClick={() => { setShifts([]); setCatalogueLoaded(false); setCatalogueError(""); }}>Retry</button></div>}
            {!catalogueLoading && !catalogueError && shifts.length === 0 && <div className="form-message info" role="status">There are no active shifts available for registration right now. Please check again later.</div>}
          </>}
          {(mode === "login" || mode === "register" || mode === "reset") && <Field label="Password" value={password} placeholder={mode === "register" || mode === "reset" ? "At least 8 characters" : "Enter your password"} onChange={setPassword} secret autoComplete={mode === "login" ? "current-password" : "new-password"} required />}
          {(mode === "register" || mode === "reset") && <Field label="Confirm password" value={confirmation} placeholder="Re-enter your password" onChange={setConfirmation} secret autoComplete="new-password" required />}
          {message && <div className={message.includes("updated") || message.includes("sent") || message.includes("submitted") || message.includes("awaiting") ? "form-message info" : "form-message error"} role="status"><Icon name="alert" size={16}/>{message}</div>}
          {mode === "login" && <button className="auth-forgot" type="button" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          <button className="action action--primary auth-submit" type="submit" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : mode === "register" ? "Create student account" : mode === "google-onboarding" ? "Complete registration" : mode === "reset" ? "Update password" : "Send recovery email"}</button>
        </form>}
        {mode === "login" && <div className="auth-google-wrap"><span className="auth-or">or</span><button className="action action--secondary auth-submit auth-google" type="button" disabled={busy} onClick={async () => { setBusy(true); setMessage(""); try { await onGoogleSignIn(); } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Unable to continue with Google. Please try again."); } finally { setBusy(false); } }}><strong>G</strong>Continue with Google</button></div>}
        {(mode === "forgot" || mode === "reset") && <div className="auth-recovery-actions">{mode === "forgot" && resetPreviewSubmitted && <button className="auth-back" type="button" onClick={() => { setResetPreviewSubmitted(false); setMessage(""); }}>Use a different email</button>}<button className="auth-back" type="button" onClick={() => changeMode("login")}>← Back to sign in</button></div>}
      </div>
    </div>
    {applicationSubmitted && <div className="auth-success-overlay" role="dialog" aria-modal="true" aria-labelledby="application-success-title">
      <div className="auth-success-modal">
        <div className="auth-success-icon"><Icon name="check" size={26}/></div>
        <h2 id="application-success-title">Student account created!</h2>
        <p>Your registration and shift selection have been saved.</p>
        <p><strong>Next step:</strong> Check your email and confirm your email address, then sign in. Email confirmation is still required before account access.</p>
        <p>Your account is active and assigned to the selected shift(s). You do not need to wait for an administrator to approve your registration.</p>
        <button className="action action--primary auth-submit" type="button" onClick={() => setApplicationSubmitted(false)}>Go to sign in</button>
      </div>
    </div>}
  </div>;
}
