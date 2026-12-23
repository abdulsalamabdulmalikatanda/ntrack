import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import {
  getOrganisationProfileSettings,
  getOrganisationLogoUrl,
  removeOrganisationLogo,
  saveExtendedOrganisationProfileSettings,
  saveOrganisationIdSettings,
  saveOrganisationAttendanceSettings,
  getStaffAttendanceLocationSettings,
  saveStaffAttendanceLocationSettings,
  type StaffAttendanceLocationSettings,
  getOrganisationNotificationPreferences,
  saveOrganisationNotificationPreferences,
  type OrganisationNotificationPreferences,
  uploadOrganisationLogo,
  type OrganisationProfileSettings,
} from "../src/services/organisationSettingsService";
import { listAcademicPeriods, type AcademicPeriod } from "../src/services/academicPeriodService";

const TIMEZONES = [
  "Africa/Lagos", "Africa/Abidjan", "Africa/Accra", "Africa/Cairo", "Africa/Johannesburg",
  "Europe/London", "Europe/Paris", "America/New_York", "America/Los_Angeles", "Asia/Dubai",
];

export default function LiveInstitutionSettingsPage() {
  const [record, setRecord] = useState<OrganisationProfileSettings | null>(null);
  const [periods, setPeriods] = useState<AcademicPeriod[]>([]);
  const [form, setForm] = useState({
    name: "", timezone: "Africa/Lagos", contact_email: "", contact_phone: "",
    address: "", default_academic_period_id: "",
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState("");
  const [removeLogo, setRemoveLogo] = useState(false);
  const [identityForm, setIdentityForm] = useState({ student_id_prefix: "ONT", staff_id_prefix: "STF", id_sequence_digits: 3 });
  const [attendanceForm, setAttendanceForm] = useState({ attendance_late_after_minutes: 10, qr_checkin_early_minutes: 0 });
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [attendanceSuccess, setAttendanceSuccess] = useState("");
  const [staffLocation, setStaffLocation] = useState<StaffAttendanceLocationSettings | null>(null);
  const [locationDraft, setLocationDraft] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationRadius, setLocationRadius] = useState(100);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [locationSuccess, setLocationSuccess] = useState("");
  const [notificationPreferences, setNotificationPreferences] = useState<OrganisationNotificationPreferences>({
    student_approved: true, student_rejected: true, student_absence: true,
  });
  const [savingNotifications, setSavingNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState("");
  const [notificationSuccess, setNotificationSuccess] = useState("");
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
      const [current, academicPeriods, currentNotificationPreferences, currentStaffLocation] = await Promise.all([
        getOrganisationProfileSettings(),
        listAcademicPeriods(),
        getOrganisationNotificationPreferences(),
        getStaffAttendanceLocationSettings(),
      ]);
      setNotificationPreferences(currentNotificationPreferences);
      setStaffLocation(currentStaffLocation);
      setLocationDraft(currentStaffLocation ? { latitude: Number(currentStaffLocation.latitude), longitude: Number(currentStaffLocation.longitude) } : null);
      setLocationRadius(Number(currentStaffLocation?.radius_meters ?? 100));
      setRecord(current);
      setPeriods(academicPeriods);
      setForm({
        name: current.name ?? "",
        timezone: current.timezone ?? "Africa/Lagos",
        contact_email: current.contact_email ?? "",
        contact_phone: current.contact_phone ?? "",
        address: current.address ?? "",
        default_academic_period_id: current.default_academic_period_id ?? "",
      });
      setIdentityForm({
        student_id_prefix: current.student_id_prefix ?? "ONT",
        staff_id_prefix: current.staff_id_prefix ?? "STF",
        id_sequence_digits: Number(current.id_sequence_digits ?? 3),
      });
      setAttendanceForm({
        attendance_late_after_minutes: Number(current.attendance_late_after_minutes ?? 10),
        qr_checkin_early_minutes: Number(current.qr_checkin_early_minutes ?? 0),
      });
      setLogoPreview(current.logo_path ? getOrganisationLogoUrl(current.logo_path) : "");
      setLogoFile(null);
      setRemoveLogo(false);
      setLastCheckedAt(new Date().toISOString());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load institution settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    return () => {
      if (logoPreview.startsWith("blob:")) URL.revokeObjectURL(logoPreview);
    };
  }, [logoPreview]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!form.name.trim()) {
      setError("Enter the institution name.");
      return;
    }
    setSaving(true);
    let uploadedLogoPath: string | null = null;
    const previousLogoPath = record?.logo_path ?? null;
    try {
      if (logoFile && record) {
        uploadedLogoPath = await uploadOrganisationLogo(logoFile, record.id);
      }
      const nextLogoPath = uploadedLogoPath ?? (removeLogo ? null : previousLogoPath);
      const updated = await saveExtendedOrganisationProfileSettings({
        name: form.name.trim(),
        timezone: form.timezone,
        contact_email: form.contact_email.trim() || null,
        contact_phone: form.contact_phone.trim() || null,
        address: form.address.trim() || null,
        default_academic_period_id: form.default_academic_period_id || null,
        logo_path: nextLogoPath,
      });
      setRecord(updated);
      setForm({
        name: updated.name,
        timezone: updated.timezone,
        contact_email: updated.contact_email ?? "",
        contact_phone: updated.contact_phone ?? "",
        address: updated.address ?? "",
        default_academic_period_id: updated.default_academic_period_id ?? "",
      });
      setLogoPreview(updated.logo_path ? getOrganisationLogoUrl(updated.logo_path) : "");
      setLogoFile(null);
      setRemoveLogo(false);
      setSuccess("Institution profile saved. The update has also been recorded in Audit Logs.");
      if (previousLogoPath && previousLogoPath !== updated.logo_path) {
        try { await removeOrganisationLogo(previousLogoPath); } catch { /* Keep the saved profile intact if old-file cleanup fails. */ }
      }
    } catch (cause) {
      if (uploadedLogoPath) {
        try { await removeOrganisationLogo(uploadedLogoPath); } catch { /* A later cleanup can remove an orphaned upload. */ }
      }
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

  const saveAttendance = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAttendanceError("");
    setAttendanceSuccess("");
    const late = attendanceForm.attendance_late_after_minutes;
    const early = attendanceForm.qr_checkin_early_minutes;
    if (!Number.isInteger(late) || late < 0 || late > 120) {
      setAttendanceError("Late threshold must be between 0 and 120 minutes.");
      return;
    }
    if (!Number.isInteger(early) || early < 0 || early > 60) {
      setAttendanceError("Early QR check-in must be between 0 and 60 minutes.");
      return;
    }
    setSavingAttendance(true);
    try {
      const updated = await saveOrganisationAttendanceSettings({
        attendance_late_after_minutes: late,
        qr_checkin_early_minutes: early,
      });
      setRecord(current => current ? { ...current, ...updated } : current);
      setAttendanceSuccess("Attendance and QR timing rules saved. New QR check-ins will use these rules immediately.");
    } catch (cause) {
      setAttendanceError(cause instanceof Error ? cause.message : "Unable to save attendance settings.");
    } finally {
      setSavingAttendance(false);
    }
  };

  const captureStaffAttendanceLocation = () => {
    setLocationError("");
    setLocationSuccess("");
    if (!navigator.geolocation) {
      setLocationError("This browser does not support location services.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      position => {
        setLocationDraft({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setLocationSuccess("Current device location captured. Save it to set the institution attendance point.");
      },
      cause => setLocationError(cause.code === cause.PERMISSION_DENIED
        ? "Location permission was denied. Allow location access in your browser and try again."
        : "Unable to get the current location. Check that location services are enabled and try again."),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const saveStaffLocation = async () => {
    if (!locationDraft) {
      setLocationError("Capture the institution's current location before saving.");
      return;
    }
    setSavingLocation(true);
    setLocationError("");
    setLocationSuccess("");
    try {
      const updated = await saveStaffAttendanceLocationSettings({
        latitude: locationDraft.latitude,
        longitude: locationDraft.longitude,
        radius_meters: locationRadius,
      });
      setStaffLocation(updated);
      setLocationDraft({ latitude: Number(updated.latitude), longitude: Number(updated.longitude) });
      setLocationSuccess("Institution attendance location saved. Staff can now check in only within this radius.");
    } catch (cause) {
      setLocationError(cause instanceof Error ? cause.message : "Unable to save the institution attendance location.");
    } finally {
      setSavingLocation(false);
    }
  };

  const saveNotifications = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setNotificationError("");
    setNotificationSuccess("");
    setSavingNotifications(true);
    try {
      const updated = await saveOrganisationNotificationPreferences(notificationPreferences);
      setNotificationPreferences(updated);
      setNotificationSuccess("Notification preferences saved. Disabled email types will remain queued but will not be sent.");
    } catch (cause) {
      setNotificationError(cause instanceof Error ? cause.message : "Unable to save notification preferences.");
    } finally {
      setSavingNotifications(false);
    }
  };

  if (loading) {
    return <div className="card"><StateBlock icon="clock" title="Loading institution settings" detail="Checking the live database and retrieving the organisation profile." /></div>;
  }

  if (!record) {
    return <div className="card"><StateBlock icon="alert" title="Institution profile unavailable" detail={error || "The institution profile could not be loaded."} /><Action variant="secondary" onClick={() => void load()}>Try again</Action></div>;
  }

  const year = String(new Date().getFullYear() % 100).padStart(2, "0");
  const sequence = "1".padStart(identityForm.id_sequence_digits, "0");
  const selectablePeriods = periods.filter(period => period.status === "active" || period.status === "planned");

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
        <div className="settings-footer">
          <span>Connection check uses the live organisation profile query.</span>
          <Action variant="secondary" onClick={() => void load()}>Refresh status</Action>
        </div>
      </div>

      <form className="card settings-card" onSubmit={save}>
        <div className="section-title">
          <span className="section-title__main">Organisation identity</span>
          <span className="section-title__sub">These values are stored on the institution record and can be used across the academy.</span>
        </div>

        <div className="field">
          <span>Institution logo</span>
          <div className="setting-row">
            {logoPreview ? <img src={logoPreview} alt="Institution logo preview" style={{ width: 88, height: 88, objectFit: "contain", borderRadius: 10, background: "var(--surface-muted, #f3f4f6)", padding: 8 }} /> : <div className="card" style={{ width: 88, height: 88, display: "grid", placeItems: "center" }}><Icon name="shield" size={26} /></div>}
            <div>
              <input className="field__control" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
                const file = event.target.files?.[0] ?? null;
                if (!file) return;
                if (file.size > 3 * 1024 * 1024) {
                  setError("The institution logo must be 3 MB or smaller.");
                  event.target.value = "";
                  return;
                }
                if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
                  setError("Choose a JPG, PNG or WebP image.");
                  event.target.value = "";
                  return;
                }
                setError("");
                setLogoFile(file);
                setLogoPreview(URL.createObjectURL(file));
                setRemoveLogo(false);
              }} />
              <small className="settings-help">PNG, JPG or WebP. Maximum file size: 3 MB.</small>
              {(record.logo_path || logoFile) && <button type="button" className="action action--secondary" onClick={() => {
                setLogoFile(null);
                setLogoPreview("");
                setRemoveLogo(true);
              }}>Remove logo</button>}
            </div>
          </div>
        </div>

        <label className="field">
          <span>Institution / organisation name</span>
          <input className="field__control" maxLength={120} required value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="OnTells Academy" />
        </label>
        <label className="field">
          <span>Institution address</span>
          <textarea className="field__control" maxLength={250} rows={2} value={form.address} onChange={event => setForm(current => ({ ...current, address: event.target.value }))} placeholder="Enter the institution's address" />
        </label>
        <label className="field">
          <span>Institution time zone</span>
          <select className="field__control" value={form.timezone} onChange={event => setForm(current => ({ ...current, timezone: event.target.value }))}>
            {TIMEZONES.map(timezone => <option key={timezone} value={timezone}>{timezone.replaceAll("_", " ")}</option>)}
          </select>
          <small className="settings-help">The current database time zone is {record.timezone || "not set"}. This is used for institutional scheduling.</small>
        </label>
        <label className="field">
          <span>Contact email</span>
          <input className="field__control" type="email" maxLength={254} value={form.contact_email} onChange={event => setForm(current => ({ ...current, contact_email: event.target.value }))} placeholder="admin@example.com" />
        </label>
        <label className="field">
          <span>Contact phone</span>
          <input className="field__control" type="tel" maxLength={40} value={form.contact_phone} onChange={event => setForm(current => ({ ...current, contact_phone: event.target.value }))} placeholder="Institution contact number" />
        </label>
        <label className="field">
          <span>Default academic period</span>
          <select className="field__control" value={form.default_academic_period_id} onChange={event => setForm(current => ({ ...current, default_academic_period_id: event.target.value }))}>
            <option value="">No default selected</option>
            {selectablePeriods.map(period => <option key={period.id} value={period.id}>{period.name} ({period.code}) — {period.status}</option>)}
          </select>
          <small className="settings-help">Only active or planned periods from this institution can be selected.</small>
        </label>

        {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
        {success && <div className="form-message success" role="status"><Icon name="check" size={15}/>{success}</div>}
        <div className="settings-footer">
          <span>{record.updated_at ? `Last saved: ${new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(record.updated_at))}` : "Not yet saved"}</span>
          <button className="action action--primary" type="submit" disabled={saving}><Icon name="check" size={16}/><span>{saving ? "Saving…" : "Save institution profile"}</span></button>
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
          <span>Current format: {record.student_id_prefix ?? "ONT"} / {record.staff_id_prefix ?? "STF"}</span>
          <button className="action action--primary" type="submit" disabled={savingIdentity}><Icon name="check" size={16}/><span>{savingIdentity ? "Saving…" : "Save ID format settings"}</span></button>
        </div>
      </form>

      <form className="card settings-card" onSubmit={saveAttendance}>
        <div className="section-title">
          <span className="section-title__main">Attendance and QR check-in rules</span>
          <span className="section-title__sub">These institution-wide rules are enforced by the database for student QR check-ins and staff student-ID QR scans.</span>
        </div>
        <label className="field">
          <span>Late attendance threshold</span>
          <select className="field__control" value={attendanceForm.attendance_late_after_minutes} onChange={event => setAttendanceForm(current => ({ ...current, attendance_late_after_minutes: Number(event.target.value) }))}>
            {[0, 5, 10, 15, 20, 30, 45, 60, 90, 120].map(minutes => <option key={minutes} value={minutes}>{minutes === 0 ? "Immediately after class starts" : `${minutes} minutes after class starts`}</option>)}
          </select>
          <small className="settings-help">A check-in after the selected threshold is recorded as Late. A check-in at or before the threshold is Present. This affects new QR check-ins only.</small>
        </label>
        <label className="field">
          <span>Allow QR check-in before class</span>
          <select className="field__control" value={attendanceForm.qr_checkin_early_minutes} onChange={event => setAttendanceForm(current => ({ ...current, qr_checkin_early_minutes: Number(event.target.value) }))}>
            {[0, 5, 10, 15, 20, 30, 45, 60].map(minutes => <option key={minutes} value={minutes}>{minutes === 0 ? "No early check-in" : `${minutes} minutes before class`}</option>)}
          </select>
          <small className="settings-help">When enabled, eligible students can see and check into a scheduled class during this early window, even before its status changes to Open.</small>
        </label>
        <div className="status-banner">
          <Icon name="shield" />
          <div><strong>Check-in window protection</strong><span>QR check-in closes at the scheduled class end time. Student approval, active enrolment, valid QR credentials and duplicate prevention remain enforced. Staff manual attendance remains available through the attendance roster.</span></div>
        </div>
        {attendanceError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{attendanceError}</div>}
        {attendanceSuccess && <div className="form-message success" role="status"><Icon name="check" size={15}/>{attendanceSuccess}</div>}
        <div className="settings-footer">
          <span>Current rule: Late after {record.attendance_late_after_minutes} min · QR opens {record.qr_checkin_early_minutes} min early</span>
          <button className="action action--primary" type="submit" disabled={savingAttendance}><Icon name="check" size={16}/><span>{savingAttendance ? "Saving…" : "Save attendance rules"}</span></button>
        </div>
      </form>

      <section className="card settings-card">
        <div className="section-title">
          <span className="section-title__main">Staff physical attendance location</span>
          <span className="section-title__sub">Set the institution geofence. Staff must be physically within this radius to mark their own attendance.</span>
        </div>
        <div className="status-banner">
          <Icon name="map-pin" />
          <div><strong>Set this while you are at the institution</strong><span>Use the Super Admin device at the actual institution premises. Staff location is checked against this saved point; remote and online classes do not bypass physical check-in.</span></div>
        </div>
        <div className="setting-row">
          <div><strong>Saved location</strong><span>{staffLocation?.is_active ? "Institution location is configured." : "No institution attendance location has been configured yet."}</span></div>
          <Badge tone={staffLocation?.is_active ? "success" : "warning"}>{staffLocation?.is_active ? "Configured" : "Not configured"}</Badge>
        </div>
        <div className="field">
          <span>Institution attendance radius</span>
          <select className="field__control" value={locationRadius} onChange={event => setLocationRadius(Number(event.target.value))}>
            {[50,75,100,150,200,250,300,500].map(metres => <option key={metres} value={metres}>{metres} metres</option>)}
          </select>
          <small className="settings-help">The default is 100 metres. Choose a radius that covers the institution premises without extending too far outside the campus.</small>
        </div>
        {locationDraft && <div className="setting-row"><div><strong>Captured coordinates</strong><span>{locationDraft.latitude.toFixed(6)}, {locationDraft.longitude.toFixed(6)}</span></div><Badge tone="success">Ready to save</Badge></div>}
        <div className="settings-footer">
          <span>{staffLocation?.updated_at ? "Last saved " + new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(staffLocation.updated_at)) : "Capture the location from the institution premises."}</span>
          <div className="hero-actions">
            <Action variant="secondary" icon="map-pin" onClick={captureStaffAttendanceLocation}>Use this device's current location</Action>
            <Action icon="check" disabled={!locationDraft || savingLocation} onClick={() => void saveStaffLocation()}>{savingLocation ? "Saving…" : "Save institution location"}</Action>
          </div>
        </div>
        {locationError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{locationError}</div>}
        {locationSuccess && <div className="form-message success" role="status"><Icon name="check" size={15}/>{locationSuccess}</div>}
      </section>

      <form className="card settings-card" onSubmit={saveNotifications}>
        <div className="section-title">
          <span className="section-title__main">Notification preferences</span>
          <span className="section-title__sub">Control which supported academy email events are sent. The scheduler runs automatically and records delivery attempts.</span>
        </div>
        <label className="setting-row">
          <div><strong>Student application approved</strong><span>Send the student their approval notice and student ID.</span></div>
          <input type="checkbox" checked={notificationPreferences.student_approved} onChange={event => setNotificationPreferences(current => ({ ...current, student_approved: event.target.checked }))} />
        </label>
        <label className="setting-row">
          <div><strong>Student application not approved</strong><span>Send the student an application decision and review note.</span></div>
          <input type="checkbox" checked={notificationPreferences.student_rejected} onChange={event => setNotificationPreferences(current => ({ ...current, student_rejected: event.target.checked }))} />
        </label>
        <label className="setting-row">
          <div><strong>Student absence notice</strong><span>Send an email when a finalized absence is recorded.</span></div>
          <input type="checkbox" checked={notificationPreferences.student_absence} onChange={event => setNotificationPreferences(current => ({ ...current, student_absence: event.target.checked }))} />
        </label>
        <div className="status-banner">
          <Icon name="shield" />
          <div><strong>Delivery safeguards</strong><span>Preferences apply to future queued delivery attempts. Turning an event off pauses its queued emails; it does not delete them or recall emails already sent.</span></div>
        </div>
        {notificationError && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{notificationError}</div>}
        {notificationSuccess && <div className="form-message success" role="status"><Icon name="check" size={15}/>{notificationSuccess}</div>}
        <div className="settings-footer">
          <span>Changes are validated by the database and written to Audit Logs.</span>
          <button className="action action--primary" type="submit" disabled={savingNotifications}><Icon name="check" size={16}/><span>{savingNotifications ? "Saving…" : "Save notification preferences"}</span></button>
        </div>
      </form>

      <section className="card settings-card" aria-labelledby="audit-retention-heading">
        <div className="section-title">
          <span className="section-title__main" id="audit-retention-heading">Audit log retention</span>
          <span className="section-title__sub">Institutional and attendance audit records are preserved as part of the academy's accountability history.</span>
        </div>
        <div className="setting-row">
          <div>
            <strong>Retention policy</strong>
            <span>General audit logs and attendance audit logs are retained indefinitely.</span>
          </div>
          <Badge tone="success">Indefinite</Badge>
        </div>
        <div className="setting-row">
          <div>
            <strong>Automatic deletion</strong>
            <span>No scheduled process is configured to delete audit records.</span>
          </div>
          <Badge tone="success">Disabled</Badge>
        </div>
        <div className="setting-row">
          <div>
            <strong>Automatic archiving</strong>
            <span>Records remain in the live audit tables; archival has not been enabled.</span>
          </div>
          <Badge tone="neutral">Not enabled</Badge>
        </div>
        <div className="status-banner">
          <Icon name="shield" />
          <div>
            <strong>Append-only protection</strong>
            <span>Application roles cannot edit or delete audit entries. The service role can insert and read records but cannot update, delete or truncate either audit table. Privileged database-owner access remains subject to platform-level controls.</span>
          </div>
        </div>
        <div className="settings-footer">
          <span>Changing this policy requires a separately reviewed and audited database change.</span>
        </div>
      </section>

    </>
  );
}
