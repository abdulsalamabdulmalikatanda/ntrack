import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { Role } from "../types";
import { Action, Badge, Field, Icon, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";

type ProfileRecord = {
  id: string;
  organisation_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  department: string | null;
  role: string;
  is_active: boolean;
  approval_status: string;
  created_at: string;
};
type OrganisationRecord = {
  name: string;
  slug: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
  is_active: boolean;
};
type StudentIdentity = {
  student_number: string;
  admission_date: string;
  status: string;
};

const roleLabels: Record<Role, string> = {
  "Super Admin": "Super Administrator",
  Admin: "Administrator",
  Instructor: "Instructor",
  Student: "Student",
};

const profileFields = "id,organisation_id,full_name,email,phone,avatar_url,department,role,is_active,approval_status,created_at";

export default function ProfilePage({ role, notify, onProfileUpdated }: { role: Role; notify: (message: string) => void; onProfileUpdated?: (name: string) => void }) {
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [organisation, setOrganisation] = useState<OrganisationRecord | null>(null);
  const [studentIdentity, setStudentIdentity] = useState<StudentIdentity | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoRemoving, setPhotoRemoving] = useState(false);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [sessionBusy, setSessionBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [securityMessage, setSecurityMessage] = useState("");
  const [orgMessage, setOrgMessage] = useState("");

  const loadProfile = async () => {
    setLoading(true);
    setError("");
    const supabase = getSupabaseClient();
    try {
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.user) throw new Error("Your session has expired. Please sign in again.");
      const { data, error: profileError } = await supabase
        .from("profiles")
        .select(profileFields)
        .eq("id", session.user.id)
        .single();
      if (profileError) throw profileError;
      const record = data as ProfileRecord;
      setProfile(record);
      setFullName(record.full_name ?? "");
      setPhone(record.phone ?? "");

      if (record.avatar_url) {
        if (/^https?:\/\//i.test(record.avatar_url)) {
          setPhotoUrl(record.avatar_url);
        } else {
          const { data: signed, error: photoError } = await supabase.storage
            .from("profile-photos")
            .createSignedUrl(record.avatar_url, 3600);
          if (!photoError) setPhotoUrl(signed.signedUrl);
          else setPhotoUrl("");
        }
      } else {
        setPhotoUrl("");
      }

      if (record.organisation_id) {
        const { data: org, error: orgError } = await supabase
          .from("organisations")
          .select("name,slug,timezone,contact_email,contact_phone,is_active")
          .eq("id", record.organisation_id)
          .single();
        if (orgError) {
          setOrganisation(null);
          setOrgMessage("Your organisation is linked to this account, but its details could not be loaded with the current access policy.");
        } else {
          setOrganisation(org as OrganisationRecord);
          setOrgMessage("");
        }
      } else {
        setOrganisation(null);
        setOrgMessage(record.organisation_id ? "" : "No institution is currently linked to this profile.");
      }

      if (record.role === "student") {
        const { data: identity } = await supabase
          .from("student_profiles")
          .select("student_number,admission_date,status")
          .eq("profile_id", record.id)
          .maybeSingle();
        setStudentIdentity(identity as StudentIdentity | null);
      } else {
        setStudentIdentity(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your profile.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void loadProfile(); }, []);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile) return;
    if (fullName.trim().length < 2) {
      setError("Enter your full name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ full_name: fullName.trim(), phone: phone.trim() || null })
        .eq("id", profile.id)
        .select(profileFields)
        .single();
      if (updateError) throw updateError;
      setProfile(data as ProfileRecord);
      onProfileUpdated?.(data.full_name ?? "");
      setFullName(data.full_name ?? "");
      setPhone(data.phone ?? "");
      notify("Your profile details have been saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const uploadPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !profile) return;
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.type)) {
      setError("Choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError("Your profile photo must be 3 MB or smaller.");
      return;
    }
    setPhotoBusy(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: { session }, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!session?.user) throw new Error("Your session has expired. Please sign in again.");
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `profiles/${session.user.id}/avatar-${Date.now()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from("profile-photos")
        .upload(path, file, { cacheControl: "3600", contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const previousPath = profile.avatar_url && !/^https?:\/\//i.test(profile.avatar_url) ? profile.avatar_url : null;
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: path })
        .eq("id", profile.id)
        .select(profileFields)
        .single();
      if (updateError) {
        await supabase.storage.from("profile-photos").remove([path]);
        throw updateError;
      }
      setProfile(data as ProfileRecord);
      const { data: signed, error: signedError } = await supabase.storage
        .from("profile-photos")
        .createSignedUrl(path, 3600);
      if (signedError) throw signedError;
      setPhotoUrl(signed.signedUrl);
      if (previousPath) await supabase.storage.from("profile-photos").remove([previousPath]);
      notify("Your profile photo has been updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to upload your profile photo.");
    } finally {
      setPhotoBusy(false);
    }
  };

  const removePhoto = async () => {
    if (!profile?.avatar_url) return;
    setPhotoRemoving(true);
    setError("");
    try {
      const supabase = getSupabaseClient();
      const oldPath = !/^https?:\/\//i.test(profile.avatar_url) ? profile.avatar_url : null;
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: null })
        .eq("id", profile.id)
        .select(profileFields)
        .single();
      if (updateError) throw updateError;
      setProfile(data as ProfileRecord);
      setPhotoUrl("");
      if (oldPath) {
        const { error: removeError } = await supabase.storage.from("profile-photos").remove([oldPath]);
        if (removeError) notify("Your photo was removed from the profile, but its old storage file could not be cleaned up.");
        else notify("Your profile photo has been removed.");
      } else {
        notify("Your profile photo has been removed.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to remove your profile photo.");
    } finally {
      setPhotoRemoving(false);
    }
  };

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSecurityMessage("");
    setError("");
    if (newPassword.length < 8) {
      setError("Your new password must contain at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new password and confirmation do not match.");
      return;
    }
    if (!profile?.email) return;
    setSecurityBusy(true);
    try {
      const supabase = getSupabaseClient();
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: currentPassword,
      });
      if (verifyError) throw new Error("Your current password could not be verified. Check it and try again.");
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSecurityMessage("Your password has been changed successfully.");
      notify("Your account password has been updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to change your password.");
    } finally {
      setSecurityBusy(false);
    }
  };

  const sendPasswordRecovery = async () => {
    if (!profile?.email) return;
    setSecurityBusy(true);
    setSecurityMessage("");
    setError("");
    try {
      const supabase = getSupabaseClient();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(profile.email, {
        redirectTo: window.location.origin,
      });
      if (resetError) throw resetError;
      setSecurityMessage("A password recovery email has been requested. Check your inbox.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to request password recovery.");
    } finally {
      setSecurityBusy(false);
    }
  };

  const signOutOtherSessions = async () => {
    setSessionBusy(true);
    setError("");
    try {
      const { error: signOutError } = await getSupabaseClient().auth.signOut({ scope: "others" });
      if (signOutError) throw signOutError;
      notify("Other sessions have been signed out. This session remains active.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign out other sessions.");
    } finally {
      setSessionBusy(false);
    }
  };

  if (loading) return <div className="card profile-state"><StateBlock icon="person" title="Loading your profile" detail="Retrieving your verified OnTells account information."/></div>;
  if (!profile) return <div className="card profile-state"><StateBlock icon="alert" title="Profile unavailable" detail={error || "Your signed-in profile could not be loaded."}/><div className="profile-state__action"><Action variant="secondary" onClick={() => void loadProfile()}>Try again</Action></div></div>;

  const status = profile.is_active ? profile.approval_status === "approved" ? "Active" : profile.approval_status : "Inactive";
  const isSuperAdmin = role === "Super Admin";
  return <div className="profile-page">
    <div className="hero-row">
      <div><span className="page-title">My Profile</span><span className="page-subtitle">Manage your personal account details for OnTells Academy.</span></div>
      <Badge tone={profile.is_active ? "success" : "danger"}>{status}</Badge>
    </div>
    <div className="profile-layout">
      <section className="card profile-card profile-card--identity">
        <div className="profile-photo-wrap">
          {photoUrl ? <img className="profile-photo" src={photoUrl} alt="Your profile" /> : <div className="profile-photo profile-photo--empty"><Icon name="person" size={34}/></div>}
          <label className={`action action--secondary profile-photo-button ${photoBusy ? "is-disabled" : ""}`}>
            <Icon name="person" size={16}/><span>{photoBusy ? "Uploading…" : "Change photo"}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={photoBusy || photoRemoving}/>
          </label>
          {profile.avatar_url && <button type="button" className="profile-remove-photo" onClick={() => void removePhoto()} disabled={photoBusy || photoRemoving}>{photoRemoving ? "Removing…" : "Remove photo"}</button>}
        </div>
        <strong className="profile-display-name">{profile.full_name}</strong>
        <span className="profile-role">{roleLabels[role]}</span>
        <span className="profile-email">{profile.email}</span>
        <div className="profile-account-status"><Badge tone={profile.is_active ? "success" : "danger"}>{status}</Badge></div>
        <p className="profile-photo-hint">JPG, PNG or WebP · Maximum 3 MB</p>
      </section>

      <section className="card profile-card">
        <div className="section-title"><div><span className="section-title__main">Personal information</span><span className="section-title__sub">Only your own profile can be changed here.</span></div></div>
        <form className="profile-form" onSubmit={saveProfile}>
          <Field label="Full name" value={fullName} onChange={setFullName} placeholder="Enter your full name" required/>
          <label className="field"><span>Email address</span><input className="field__control" type="email" value={profile.email} readOnly/></label>
          <Field label="Phone number" value={phone} onChange={setPhone} placeholder="Enter your phone number" inputType="tel"/>
          {profile.department && <label className="field"><span>Department</span><input className="field__control" value={profile.department} readOnly/></label>}
          <div className="profile-readonly-note"><Icon name="shield" size={16}/><span>Email, role, account status and institution access are controlled by OnTells administrators and cannot be changed from this page.</span></div>
          <div className="profile-form__actions"><button className="action action--primary" type="submit" disabled={saving || photoBusy}>{saving ? "Saving…" : "Save changes"}</button></div>
        </form>
      </section>

      <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Account information</span><span className="section-title__sub">Verified details from your institutional record.</span></div></div>
        <div className="profile-account-grid">
          <div><span>Account role</span><strong>{roleLabels[role]}</strong></div>
          <div><span>Member since</span><strong>{new Date(profile.created_at).toLocaleDateString()}</strong></div>
          <div><span>Account status</span><strong>{status}</strong></div>
          {profile.department && <div><span>Department</span><strong>{profile.department}</strong></div>}
          {role === "Student" && <div><span>Student ID</span><strong>{studentIdentity?.student_number || "Not issued"}</strong></div>}
          {role === "Student" && <div><span>Admission date</span><strong>{studentIdentity?.admission_date ? new Date(studentIdentity.admission_date + "T00:00:00").toLocaleDateString() : "Pending"}</strong></div>}
          {role === "Student" && <div><span>Academic status</span><strong>{studentIdentity?.status || "Awaiting enrolment"}</strong></div>}
        </div>
      </section>

      {profile.organisation_id && <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Institution association</span><span className="section-title__sub">The institution linked to your authenticated account.</span></div></div>
        {organisation ? <div className="profile-account-grid">
          <div><span>Institution</span><strong>{organisation.name}</strong></div>
          <div><span>Organisation code</span><strong>{organisation.slug}</strong></div>
          <div><span>Institution timezone</span><strong>{organisation.timezone}</strong></div>
          <div><span>Institution status</span><strong>{organisation.is_active ? "Active" : "Inactive"}</strong></div>
          <div><span>Contact email</span><strong>{organisation.contact_email || "Not provided"}</strong></div>
          <div><span>Contact phone</span><strong>{organisation.contact_phone || "Not provided"}</strong></div>
        </div> : <div className="profile-readonly-note"><Icon name="alert" size={16}/><span>{orgMessage || "No organisation details are available for this account."}</span></div>}
      </section>}

      {role === "Super Admin" && <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Governance access</span><span className="section-title__sub">Your highest-level institutional administration responsibilities.</span></div></div>
        <div className="profile-readonly-note"><Icon name="shield" size={16}/><span>You can oversee institution administration, Admin accounts, institutional security policies, organisation settings and audit history. These privileges are enforced by the application and database, not by profile settings.</span></div>
      </section>}
      {role === "Admin" && <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Administrative responsibilities</span><span className="section-title__sub">Your access is limited to the institution linked to your account.</span></div></div>
        <div className="profile-readonly-note"><Icon name="shield" size={16}/><span>You can manage student applications, student and instructor records, academic programmes, courses, sections, enrolments, schedules, attendance, reports and announcements. You cannot create or manage Admin accounts, change institution-wide security settings, or access unrestricted audit history.</span></div>
      </section>}
      {role === "Instructor" && <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Teaching profile</span><span className="section-title__sub">Your teaching access follows the active assignments approved by your institution.</span></div></div>
        <div className="profile-readonly-note"><Icon name="book" size={16}/><span>Your assigned courses, sections, students and timetable are available in My Courses, My Students and My Timetable. Attendance actions are limited to sessions you are authorised to teach.</span></div>
      </section>}
      {role === "Student" && <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Learner profile</span><span className="section-title__sub">Your academic identity and access are managed by OnTells Academy.</span></div></div>
        <div className="profile-readonly-note"><Icon name="book" size={16}/><span>Your programme, approved course enrolments, timetable, attendance history and certificates are available in your student workspace when records are assigned to your account.</span></div>
      </section>}
      <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Account security</span><span className="section-title__sub">Manage your password and protect access to this account.</span></div></div>
        <form className="profile-security-form" onSubmit={changePassword}>
          <Field label="Current password" value={currentPassword} onChange={setCurrentPassword} secret placeholder="Enter your current password" required/>
          <Field label="New password" value={newPassword} onChange={setNewPassword} secret placeholder="At least 8 characters" required/>
          <Field label="Confirm new password" value={confirmPassword} onChange={setConfirmPassword} secret placeholder="Re-enter your new password" required/>
          <div className="profile-security-actions"><button className="action action--primary" type="submit" disabled={securityBusy}>{securityBusy ? "Updating…" : "Change password"}</button><button className="action action--secondary" type="button" onClick={() => void sendPasswordRecovery()} disabled={securityBusy}>Email password reset link</button></div>
        </form>
        <div className="profile-session-row">
          <div><strong>Other signed-in sessions</strong><span>Sign out other devices while keeping this session active. This does not display a list of devices.</span></div>
          <button className="action action--secondary" type="button" onClick={() => void signOutOtherSessions()} disabled={sessionBusy}>{sessionBusy ? "Signing out…" : "Sign out other sessions"}</button>
        </div>
        {securityMessage && <div className="profile-success" role="status">{securityMessage}</div>}
      </section>
    </div>
    {error && <div className="profile-error profile-page-error" role="alert">{error}</div>}
    <div className="security-note"><Icon name="shield"/><div><strong>Your account identity is protected</strong><span>Profile editing is limited to your own name, phone number and photo. Email, role, organisation association, approval status and access permissions remain controlled by trusted Academy workflows.</span></div></div>
  </div>;
}
