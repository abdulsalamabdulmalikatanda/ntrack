import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { getOrganisationProfileSettings, saveOrganisationIdSettings, saveOrganisationProfileSettings, type OrganisationProfileSettings } from "../src/services/organisationSettingsService";

const TIMEZONES = [
  "Africa/Lagos", "Africa/Abidjan", "Africa/Accra", "Africa/Cairo", "Africa/Johannesburg",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Dubai",
];

export default function LiveInstitutionSettingsPage() {
  const [record, setRecord] = useState<OrganisationProfileSettings | null>(null);
  const [form, setForm] = useState({ name: "", timezone: "Africa/Lagos", contact_email: "", contact_phone: "" });
  const [identityForm, setIdentityForm] = useState({ student_id_prefix: "ONT", staff_id_prefix: "STF", id_sequence_digits: 3 });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [error, setError] = useState("");
  const [identityError, setIdentityError] = useState("");
  const [success, setSuccess] = useState("");
  const [identitySuccess, setIdentitySuccess] = useState("");
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const current = await getOrganisationProfileSettings();
      setRecord(current);
      setForm({
        name: current.name ?? "",
        timezone: current.timezone ?? "Africa/Lagos",
        contact_email: current.contact_email ?? "",
        contact_phone: current.contact_phone ?? "",
      });
      setIdentityForm({
        student_id_prefix: current.student_id_prefix ?? "ONT",
        staff_id_prefix: current.staff_id_prefix ?? "STF",
        id_sequence_digits: Number(current.id_sequence_digits ?? 3),
      });
      setLastCheckedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load institution settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!form.name.trim()) {
      setError("Enter the institution name.");
      return;
    }
    setSaving(true);
    try {
      const updated = await saveOrganisationProfileSettings({
        name: form.name.trim(),
        timezone: form.timezone,
        contact_email: form.contact_email.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
      });
      setRecord(current => current ? { ...current, ...updated } : current);
      setForm({
        name: updated.name,
        timezone: updated.timezone,
        contact_email: updated.contact_email ?? "",
        contact_phone: updated.contact_phone ?? "",
      });
      setSuccess("Institution details saved to the live database and recorded in Audit Logs.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save institution settings.");
    } finally {
      setSaving(false);
    }
  };

  const saveIdentity = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIdentityError("");
    setIdentitySuccess("");
    const studentPrefix = identityForm.student_id_prefix.trim().toUpperCase();
    const staffPrefix = identityForm.staff_id_prefix.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(studentPrefix) || !/^[A-Z][A-Z0-9]{1,9}$/.test(staffPrefix)) {
      setIdentityError("Each prefix must contain 2–10 uppercase letters or numbers and begin with a letter.");
      return;
    }
    if (studentPrefix === staffPrefix) {
      setIdentityError("Student and staff prefixes must be different.");
      return;
    }
    if (!Number.isInteger(identityForm.id_sequence_digits) || identityForm.id_sequence_digits < 3 || identityForm.id_sequence_digits > 8) {
      setIdentityError("Sequence length must be between 3 and 8 digits.");
      return;
    }
    setSavingIdentity(true);
    try {
      const updated = await saveOrganisationIdSettings({
        student_id_prefix: studentPrefix,
        staff_id_prefix: staffPrefix,
        id_sequence_digits: identityForm.id_sequence_digits,
      });
      setRecord(current => current ? { ...current, ...updated } : current);
      setIdentityForm({
        student_id_prefix: updated.student_id_prefix,
        staff_id_prefix: updated.staff_id_prefix,
        id_sequence_digits: Number(updated.id_sequence_digits),
      });
      setIdentitySuccess("ID format settings saved. Existing IDs were not changed; newly issued IDs will use this format.");
    } catch (cause) {
      setIdentityError(cause instanceof Error ? cause.message : "Unable to save ID format settings.");
    } finally {
      setSavingIdentity(false);
    }
  };

  if (loading) {
    return <div className="card"><StateBlock icon="clock" title="Loading institution settings" detail="Checking the live database and retrieving the organisation profile." /></div>;
  }

  if (!record && error) {
    return <div className="card"><StateBlock icon="alert" title="Live database unavailable" detail={error} /><Action variant="secondary" onClick={() => void load()}>Try again</Action></div>;
  }

  const year = String(new Date().getFullYear() % 100).padStart(2, "0");
  const sequence = "1".padStart(identityForm.id_sequence_digits, "0");

  return (
    <>
      <div className="hero-row">
        <div>
          <span className="page-title">Institution Settings</span>
          <span className="page-subtitle">Manage institutional identity, system status and ID issuance rules for OnTells Academy.</span>
        </div>
        <Badge tone="success">Live database</Badge>
      </div>

      <div className="status-banner">
        <Icon name="shield" />
        <div>
          <strong>Super Admin control</strong>
          <span>Changes are validated and saved by the database. Successful updates are recorded in append-only Audit Logs.</span>
        </div>
      </div>

      <div className="card settings-card">
        <div className="section-title">
          <span className="section-title__main">Database & system status</span>
          <span className="section-title__sub">Status is based on a successful read from the connected institution database.</span>
        </div>
        <div className="setting-row">
          <div><strong>Institution database connection</strong><span>{lastCheckedAt ? `Last successful check: ${new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(lastCheckedAt))}` : "Connection has not yet been confirmed."}</span></div>
          <Badge tone={lastCheckedAt ? "success" : "warning"}>{lastCheckedAt ? "Connected" : "Not checked"}</Badge>
        </div>
        <div className="setting-row">
          <div><strong>Environment</strong><span>The page is connected to the configured Supabase project. Deployment environment is managed by the hosting configuration.</span></div>
          <Badge tone="info">{import.meta.env.MODE === "production" ? "Production build" : "Preview / development build"}</Badge>
        </div>
        <div className="settings-footer">
          <span>Connection check uses the live organisation profile query.</span>
          <Action variant="secondary" onClick={() => void load()}>Refresh status</Action>
        </div>
      </div>

      <form className="card settings-card" onSubmit={save}>
        <div className="section-title">
          <span className="section-title__main">Organisation identity</span>
          <span className="section-title__sub">These values are stored on the institution record.</span>
        </div>
        <label className="field">
          <span>Institution / organisation name</span>
          <input className="field__control" maxLength={120} required value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="OnTells Academy" />
        </label>
        <label className="field">
          <span>Institution time zone</span>
          <select className="field__control" value={form.timezone} onChange={event => setForm(current => ({ ...current, timezone: event.target.value }))}>
            {TIMEZONES.map(timezone => <option key={timezone} value={timezone}>{timezone.replaceAll("_", " ")}</option>)}
          </select>
          <small className="settings-help">The current database time zone is {record?.timezone || "not set"}. Choose the time zone used for institutional scheduling.</small>
        </label>
        <label className="field">
          <span>Contact email</span>
          <input className="field__control" type="email" maxLength={254} value={form.contact_email} onChange={event => setForm(current => ({ ...current, contact_email: event.target.value }))} placeholder="admin@example.com" />
        </label>
        <label className="field">
          <span>Contact phone</span>
          <input className="field__control" type="tel" maxLength={40} value={form.contact_phone} onChange={event => setForm(current => ({ ...current, contact_phone: event.target.value }))} placeholder="Institution contact number" />
        </label>
        {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
        {success && <div className="form-message success" role="status"><Icon name="check" size={15}/>{success}</div>}
        <div className="settings-footer">
          <span>{record?.updated_at ? `Last saved: ${new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(record.updated_at))}` : "Not yet saved"}</span>
          <button className="action action--primary" type="submit" disabled={saving}><Icon name="check" size={16}/><span>{saving ? "Saving…" : "Save institution details"}</span></button>
        </div>
      </form>

      <form className="card settings-card" onSubmit={saveIdentity}>
        <div className="section-title">
          <span className="section-title__main">Student and staff ID formats</span>
          <span className="section-title__sub">Configure the format used whenever a new student or staff ID is issued.</span>
        </div>
        <label className="field">
          <span>Student ID prefix</span>
          <input className="field__control" required maxLength={10} value={identityForm.student_id_prefix} onChange={event => setIdentityForm(current => ({ ...current, student_id_prefix: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))} />
        </label>
        <label className="field">
          <span>Staff ID prefix</span>
          <input className="field__control" required maxLength={10} value={identityForm.staff_id_prefix} onChange={event => setIdentityForm(current => ({ ...current, staff_id_prefix: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") }))} />
        </label>
        <label className="field">
          <span>Sequence number length</span>
          <select className="field__control" value={identityForm.id_sequence_digits} onChange={event => setIdentityForm(current => ({ ...current, id_sequence_digits: Number(event.target.value) }))}>
            {[3, 4, 5, 6, 7, 8].map(length => <option key={length} value={length}>{length} digits</option>)}
          </select>
          <small className="settings-help">Year format remains YY. The sequence expands automatically if it exceeds the selected minimum length.</small>
        </label>
        <div className="setting-row">
          <div><strong>Student ID preview</strong><span>{identityForm.student_id_prefix || "PREFIX"}-{year}-{sequence}</span></div>
          <Badge tone="success">New IDs</Badge>
        </div>
        <div className="setting-row">
          <div><strong>Staff ID preview</strong><span>{identityForm.staff_id_prefix || "PREFIX"}-{year}-{sequence}</span></div>
          <Badge tone="success">New IDs</Badge>
        </div>
        <div className="status-banner">
          <Icon name="shield" />
          <div><strong>Existing IDs are protected</strong><span>Changing these settings will not rename any ID already issued. Only new IDs will use the updated format. Each change is recorded in Audit Logs.</span></div>
        </div>
        {identityError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{identityError}</div>}
        {identitySuccess && <div className="form-message success" role="status"><Icon name="check" size={15}/>{identitySuccess}</div>}
        <div className="settings-footer">
          <span>Current format: {record?.student_id_prefix ?? "ONT"} / {record?.staff_id_prefix ?? "STF"}</span>
          <button className="action action--primary" type="submit" disabled={savingIdentity}><Icon name="check" size={16}/><span>{savingIdentity ? "Saving…" : "Save ID format settings"}</span></button>
        </div>
      </form>

      <div className="card settings-card">
        <div className="section-title">
          <span className="section-title__main">Other institution controls</span>
          <span className="section-title__sub">These controls will be connected after their backend rules and workflows are verified.</span>
        </div>
        <div className="setting-row"><div><strong>Attendance classification and late threshold</strong><span>Must be applied consistently to attendance recording, finalisation and award calculations.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>QR validity and session timing</strong><span>Must be enforced by server-side QR validation and session lifecycle rules.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>Notification preferences and audit retention</strong><span>Must be linked to the delivery and retention services before they can be safely changed.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>Institution logo upload</strong><span>The current N-Tels logo remains in use; a secure upload and asset replacement workflow is still required.</span></div><Badge tone="warning">Not connected</Badge></div>
      </div>
    </>
  );
}
