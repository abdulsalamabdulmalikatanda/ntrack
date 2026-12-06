import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { Role } from "../types";
import { Action, Badge, Field, Icon, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";

type ProfileRecord = {
  id: string;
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

export default function ProfilePage({ role, notify, onProfileUpdated }: { role: Role; notify: (message: string) => void; onProfileUpdated?: (name: string) => void }) {
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [studentIdentity, setStudentIdentity] = useState<StudentIdentity | null>(null);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState("");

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
        .select("id,full_name,email,phone,avatar_url,department,role,is_active,approval_status,created_at")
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
        .select("id,full_name,email,phone,avatar_url,department,role,is_active,approval_status,created_at")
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
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ avatar_url: path })
        .eq("id", profile.id)
        .select("id,full_name,email,phone,avatar_url,department,role,is_active,approval_status,created_at")
        .single();
      if (updateError) throw updateError;
      setProfile(data as ProfileRecord);
      const { data: signed, error: signedError } = await supabase.storage
        .from("profile-photos")
        .createSignedUrl(path, 3600);
      if (signedError) throw signedError;
      setPhotoUrl(signed.signedUrl);
      notify("Your profile photo has been updated.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to upload your profile photo.");
    } finally {
      setPhotoBusy(false);
    }
  };

  if (loading) return <div className="card profile-state"><StateBlock icon="person" title="Loading your profile" detail="Retrieving your verified OnTells account information."/></div>;
  if (!profile) return <div className="card profile-state"><StateBlock icon="alert" title="Profile unavailable" detail={error || "Your signed-in profile could not be loaded."}/><div className="profile-state__action"><Action variant="secondary" onClick={() => void loadProfile()}>Try again</Action></div></div>;

  const status = profile.is_active ? profile.approval_status === "approved" ? "Active" : profile.approval_status : "Inactive";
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
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={uploadPhoto} disabled={photoBusy}/>
          </label>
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
          {error && <div className="profile-error" role="alert">{error}</div>}
          <div className="profile-form__actions"><button className="action action--primary" type="submit" disabled={saving || photoBusy}>{saving ? "Saving…" : "Save changes"}</button></div>
        </form>
      </section>

      <section className="card profile-card profile-card--account">
        <div className="section-title"><div><span className="section-title__main">Account information</span><span className="section-title__sub">Verified details from your institutional record.</span></div></div>
        <div className="profile-account-grid">
          <div><span>Account role</span><strong>{roleLabels[role]}</strong></div>
          <div><span>Member since</span><strong>{new Date(profile.created_at).toLocaleDateString()}</strong></div>
          {profile.department && <div><span>Department</span><strong>{profile.department}</strong></div>}
          {role === "Student" && <div><span>Student ID</span><strong>{studentIdentity?.student_number || "Not issued"}</strong></div>}
          {role === "Student" && <div><span>Admission date</span><strong>{studentIdentity?.admission_date ? new Date(studentIdentity.admission_date + "T00:00:00").toLocaleDateString() : "Pending"}</strong></div>}
          {role === "Student" && <div><span>Academic status</span><strong>{studentIdentity?.status || "Awaiting enrolment"}</strong></div>}
        </div>
      </section>
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>Your account identity is protected</strong><span>Profile editing is limited to your own name, phone number and photo. Email, role, student number, approval status and access permissions remain controlled by trusted Academy workflows.</span></div></div>
  </div>;
}
