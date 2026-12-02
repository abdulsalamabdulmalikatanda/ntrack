import { useState, type FormEvent } from "react";
import { Action, Badge, Field, Icon } from "../components/ui";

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
