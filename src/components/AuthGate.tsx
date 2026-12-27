import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import App from "../../App";
import { getSupabaseClient } from "../lib/supabase";

type GateStatus = "checking" | "signed_out" | "pending" | "authenticated";

export default function AuthGate() {
  const configured = Boolean(import.meta.env.VITE_SUPABASE_URL && (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY));
  const registrationEnabled = import.meta.env.VITE_ENABLE_STUDENT_SIGNUP === "true";
  const demoEnabled = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_MODE === "true";
  const [status, setStatus] = useState<GateStatus>("checking");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false);
  const passwordChecks = { length: password.length >= 8, uppercase: /[A-Z]/.test(password), number: /[0-9]/.test(password) };
  const passwordValid = passwordChecks.length && passwordChecks.uppercase && passwordChecks.number;
  const passwordsMatch = confirmation.length > 0 && password === confirmation;

  useEffect(() => {
    if (!configured) { setStatus("signed_out"); return; }
    let active = true;
    const supabase = getSupabaseClient();
    const resolveSession = async (session: Session | null) => {
      if (!session) { if (active) { setStatus("signed_out"); setRole(""); } return; }
      try {
        const { data, error: profileError } = await supabase.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!data) throw new Error("Your sign-in succeeded, but your OnTells profile was not found. Please contact the administrator.");
        const profile = data as { role?: string; is_active?: boolean; approval_status?: string };
        if (profile.is_active === false || profile.approval_status === "rejected") throw new Error("This account is inactive or has been rejected. Please contact OnTells Academy.");
        if (profile.approval_status && profile.approval_status !== "approved") { if (active) setStatus("pending"); return; }
        const roles: Record<string, string> = { super_admin: "Super Admin", admin: "Admin", teacher: "Instructor", instructor: "Instructor", student: "Student" };
        const mapped = roles[profile.role ?? ""];
        if (!mapped) throw new Error("Your account role is not recognised. Please contact the administrator.");
        if (active) { setRole(mapped); setError(""); setStatus("authenticated"); }
      } catch (cause) {
        if (active) { setError(cause instanceof Error ? cause.message : "Unable to load your account."); setStatus("signed_out"); }
        await supabase.auth.signOut().catch(() => undefined);
      }
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => { queueMicrotask(() => { if (active) void resolveSession(session); }); });
    void supabase.auth.getSession().then(({ data, error: sessionError }) => { if (sessionError) throw sessionError; return resolveSession(data.session); }).catch(cause => { if (active) { setError(cause instanceof Error ? cause.message : "Unable to restore your session."); setStatus("signed_out"); } }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; subscription.unsubscribe(); };
  }, [configured]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setNotice("");
    if (!configured) return;
    if (mode === "register") {
      if (!registrationEnabled) { setError("Student registration opens after Migration 0002 is installed and verified."); return; }
      if (!fullName.trim()) { setError("Please enter your full name."); return; }
      if (!passwordValid) { setError("Your password must contain at least 8 characters, one uppercase letter, and one number."); return; }
      if (password !== confirmation) { setError("The passwords do not match. Please check both fields."); return; }
    }
    setBusy(true);
    try {
      const supabase = getSupabaseClient();
      if (mode === "login") { const { error: e } = await supabase.auth.signInWithPassword({ email: email.trim(), password }); if (e) throw e; }
      else { const { data, error: e } = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: fullName.trim() } } }); if (e) throw e; if (!data.session) setNotice("Check your email for verification. Your application will proceed to approval after verification."); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Authentication failed."); }
    finally { setBusy(false); }
  };
  const signOut = async () => { await getSupabaseClient().auth.signOut(); setStatus("signed_out"); setRole(""); };
  if (demo) return <App />;
  if (status === "checking") return <div className="auth-shell"><div className="auth-card card">Checking secure session…</div></div>;
  if (status === "pending") return <div className="auth-shell"><div className="auth-card card"><span className="page-title">Application awaiting approval</span><p>Your student account is awaiting administrator review. Records and attendance stay restricted until approval.</p><button className="action action--primary auth-submit" onClick={() => void signOut()}>Sign out</button></div></div>;
  if (status === "authenticated") return <div className="auth-shell"><div className="auth-card card"><span className="page-title">Signed in to OnTells Academy</span><p>Your Supabase session is authenticated. Account role: <strong>{role}</strong>. Academic records are still being connected, so sample records are hidden from real accounts.</p><button className="action action--primary auth-submit" onClick={() => void signOut()}>Sign out</button></div></div>;
  return <div className="auth-shell">
    <div className="auth-brand"><div className="brand"><img className="brand__logo" src="/ntrack-logo.svg" alt="OnTells Academy logo" /></div><span>Institutional attendance and academic management.</span></div>
    <div className="auth-panel"><div className="auth-card card">
      <span className="page-title">{mode === "login" ? "Welcome back" : "Student registration"}</span>
      <span className="page-subtitle">Sign in with your institutional account.</span>
      <div className="auth-tabs" role="tablist" aria-label="Account access">
        <button type="button" role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => { setMode("login"); setError(""); }}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === "register"} disabled={!registrationEnabled} onClick={() => { setMode("register"); setError(""); }}>Student registration{registrationEnabled ? "" : " (coming soon)"}</button>
      </div>
      <form className="auth-form" onSubmit={submit}>
        {mode === "register" && <label className="field"><span>Full name</span><input className="field__control" value={fullName} onChange={event => setFullName(event.target.value)} required /></label>}
        <label className="field"><span>Email address</span><input className="field__control" type="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
        <label className="field"><span>Password</span><div className="auth-password-control"><input className="field__control" type={showPassword ? "text" : "password"} value={password} onChange={event => setPassword(event.target.value)} autoComplete={mode === "register" ? "new-password" : "current-password"} required /><button className="auth-password-toggle" type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>{showPassword ? "Hide" : "Show"}</button></div>{mode === "register" && password.length > 0 && <div className="password-requirements" aria-live="polite"><span className={passwordChecks.length ? "is-valid" : "is-invalid"}>{passwordChecks.length ? "✓" : "•"} At least 8 characters</span><span className={passwordChecks.uppercase ? "is-valid" : "is-invalid"}>{passwordChecks.uppercase ? "✓" : "•"} One uppercase letter (A–Z)</span><span className={passwordChecks.number ? "is-valid" : "is-invalid"}>{passwordChecks.number ? "✓" : "•"} One number (0–9)</span></div>}</label>
        {mode === "register" && <label className="field"><span>Confirm password</span><div className="auth-password-control"><input className="field__control" type={showConfirmation ? "text" : "password"} value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" required /><button className="auth-password-toggle" type="button" onClick={() => setShowConfirmation(value => !value)} aria-label={showConfirmation ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmation}>{showConfirmation ? "Hide" : "Show"}</button></div>{confirmation.length > 0 && <span className={passwordsMatch ? "password-match is-valid" : "password-match is-invalid"} role="status">{passwordsMatch ? "✓ Passwords match" : "✕ Passwords do not match"}</span>}</label>}
        {error && <div className="form-message error" role="alert">{error}</div>}
        {notice && <div className="form-message info" role="status">{notice}</div>}
        {!configured && <div className="mock-notice">Supabase Auth is not configured for this environment.</div>}
        <button className="action action--primary auth-submit" type="submit" disabled={!configured || busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Submit student application"}</button>
      </form>
      {demoEnabled && <div className="preview-access"><div className="divider"><span>Preview tools · sample data only</span></div><button className="action action--secondary auth-submit" type="button" onClick={() => setDemo(true)}>Open sample workspace</button></div>}
    </div></div>
  </div>;
}
