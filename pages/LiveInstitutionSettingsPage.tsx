import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { getOrganisationProfileSettings, saveOrganisationProfileSettings, type OrganisationProfileSettings } from "../src/services/organisationSettingsService";

const TIMEZONES = [
  "Africa/Lagos", "Africa/Abidjan", "Africa/Accra", "Africa/Cairo", "Africa/Johannesburg",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Dubai",
];

export default function LiveInstitutionSettingsPage() {
  const [record, setRecord] = useState<OrganisationProfileSettings | null>(null);
  const [form, setForm] = useState({ name: "", timezone: "Africa/Lagos", contact_email: "", contact_phone: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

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
      setRecord(updated);
      setForm({
        name: updated.name,
        timezone: updated.timezone,
        contact_email: updated.contact_email ?? "",
        contact_phone: updated.contact_phone ?? "",
      });
      setSuccess("Institution identity settings saved to the database and recorded in Audit Logs.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save institution settings.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="card"><StateBlock icon="clock" title="Loading institution settings" detail="Retrieving the live organisation profile." /></div>;
  }

  if (!record && error) {
    return <div className="card"><StateBlock icon="alert" title="Institution settings unavailable" detail={error} /><Action variant="secondary" onClick={() => void load()}>Try again</Action></div>;
  }

  return (
    <>
      <div className="hero-row">
        <div>
          <span className="page-title">Institution Settings</span>
          <span className="page-subtitle">Manage the organisation identity and contact details used by OnTells Academy.</span>
        </div>
        <Badge tone="success">Live database</Badge>
      </div>

      <div className="status-banner">
        <Icon name="shield" />
        <div>
          <strong>Super Admin control</strong>
          <span>Changes are validated and saved by the database. Each successful update creates an append-only Audit Logs entry.</span>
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

      <div className="card settings-card">
        <div className="section-title">
          <span className="section-title__main">Identity number formats</span>
          <span className="section-title__sub">These formats are already enforced by the database ID-issuance workflows and are fixed for OnTells Academy.</span>
        </div>
        <div className="setting-row"><div><strong>Student ID</strong><span>ONT-YY-NNN — for example, ONT-26-001. Assigned automatically when a student registration is approved.</span></div><Badge tone="success">Active</Badge></div>
        <div className="setting-row"><div><strong>Staff ID</strong><span>STF-YY-NNN — for example, STF-26-001. Assigned automatically when an instructor ID is provisioned.</span></div><Badge tone="success">Active</Badge></div>
        <div className="setting-row"><div><strong>Attendance classification and late threshold</strong><span>Must be applied consistently to attendance recording, finalisation and award calculations.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>QR validity and session timing</strong><span>Must be enforced by server-side QR validation and session lifecycle rules.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>Notification preferences and audit retention</strong><span>Must be linked to the delivery and retention services before they can be safely changed.</span></div><Badge tone="warning">Not connected</Badge></div>
        <div className="setting-row"><div><strong>Institution logo upload</strong><span>The current N-Tels logo remains in use; a secure upload and asset replacement workflow is still required.</span></div><Badge tone="warning">Not connected</Badge></div>
      </div>
    </>
  );
}
