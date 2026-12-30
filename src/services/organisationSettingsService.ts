import { getSupabaseClient } from "../lib/supabase";


export type StudentAttendanceLocation = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radius_meters: number;
};

export async function listStudentAttendanceLocations(): Promise<StudentAttendanceLocation[]> {
  const { data, error } = await getSupabaseClient().rpc("list_student_attendance_locations");
  if (error) throw error;
  return (data ?? []) as StudentAttendanceLocation[];
}

export type OrganisationProfileSettings = {
  id: string;
  name: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  logo_path: string | null;
  default_academic_period_id: string | null;
  student_id_prefix: string;
  staff_id_prefix: string;
  id_sequence_digits: number;
  attendance_late_after_minutes: number;
  qr_checkin_early_minutes: number;
  updated_at: string;
};

export async function getOrganisationProfileSettings(): Promise<OrganisationProfileSettings> {
  const { data, error } = await getSupabaseClient()
    .from("organisations")
    .select("id,name,timezone,contact_email,contact_phone,address,logo_path,default_academic_period_id,student_id_prefix,staff_id_prefix,id_sequence_digits,attendance_late_after_minutes,qr_checkin_early_minutes,updated_at")
    .single();
  if (error) throw error;
  return data as OrganisationProfileSettings;
}

export async function saveOrganisationProfileSettings(input: {
  name: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
}): Promise<OrganisationProfileSettings> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_profile_settings", {
    p_name: input.name,
    p_timezone: input.timezone,
    p_contact_email: input.contact_email,
    p_contact_phone: input.contact_phone,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution settings update returned no record.");
  return record as OrganisationProfileSettings;
}

export async function saveExtendedOrganisationProfileSettings(input: {
  name: string;
  timezone: string;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  default_academic_period_id: string | null;
  logo_path: string | null;
}): Promise<OrganisationProfileSettings> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_profile_extended", {
    p_name: input.name,
    p_timezone: input.timezone,
    p_contact_email: input.contact_email,
    p_contact_phone: input.contact_phone,
    p_address: input.address,
    p_default_academic_period_id: input.default_academic_period_id,
    p_logo_path: input.logo_path,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution profile update returned no record.");
  return record as OrganisationProfileSettings;
}

export async function uploadOrganisationLogo(file: File, organisationId: string): Promise<string> {
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (!allowedTypes.includes(file.type)) {
    throw new Error("Choose a JPG, PNG or WebP image.");
  }
  if (file.size > 3 * 1024 * 1024) {
    throw new Error("The institution logo must be 3 MB or smaller.");
  }
  const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
  const path = `${organisationId}/logo/${crypto.randomUUID()}.${extension}`;
  const { error } = await getSupabaseClient()
    .storage.from("institution-assets")
    .upload(path, file, { cacheControl: "3600", contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

export function getOrganisationLogoUrl(path: string): string {
  return getSupabaseClient().storage.from("institution-assets").getPublicUrl(path).data.publicUrl;
}

export async function removeOrganisationLogo(path: string): Promise<void> {
  const { error } = await getSupabaseClient().storage.from("institution-assets").remove([path]);
  if (error) throw error;
}

export async function saveOrganisationIdSettings(input: {
  student_id_prefix: string;
  staff_id_prefix: string;
  id_sequence_digits: number;
}): Promise<Pick<OrganisationProfileSettings, "id" | "student_id_prefix" | "staff_id_prefix" | "id_sequence_digits" | "updated_at">> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_id_settings", {
    p_student_prefix: input.student_id_prefix,
    p_staff_prefix: input.staff_id_prefix,
    p_sequence_digits: input.id_sequence_digits,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The identity format update returned no record.");
  return record;
}

export async function saveOrganisationAttendanceSettings(input: {
  attendance_late_after_minutes: number;
  qr_checkin_early_minutes: number;
}): Promise<Pick<OrganisationProfileSettings, "id" | "attendance_late_after_minutes" | "qr_checkin_early_minutes" | "updated_at">> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_attendance_settings", {
    p_late_after_minutes: input.attendance_late_after_minutes,
    p_qr_early_minutes: input.qr_checkin_early_minutes,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The attendance settings update returned no record.");
  return record;
}


export type OrganisationNotificationPreferences = {
  student_approved: boolean;
  student_rejected: boolean;
  student_absence: boolean;
  support_ticket_created: boolean;
  support_ticket_reply: boolean;
  support_ticket_status_changed: boolean;
};

export async function getOrganisationNotificationPreferences(): Promise<OrganisationNotificationPreferences> {
  const { data, error } = await getSupabaseClient().rpc("get_organisation_notification_preferences");
  if (error) throw error;
  const result: OrganisationNotificationPreferences = {
    student_approved: true,
    student_rejected: true,
    student_absence: true,
    support_ticket_created: true,
    support_ticket_reply: true,
    support_ticket_status_changed: true,
  };
  for (const row of (data ?? []) as Array<{ event_type: keyof OrganisationNotificationPreferences; enabled: boolean }>) {
    if (row.event_type in result) result[row.event_type] = row.enabled;
  }
  return result;
}

export async function saveOrganisationNotificationPreferences(
  preferences: OrganisationNotificationPreferences,
): Promise<OrganisationNotificationPreferences> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_notification_preferences", {
    p_preferences: preferences,
  });
  if (error) throw error;
  const result: OrganisationNotificationPreferences = { ...preferences };
  for (const row of (data ?? []) as Array<{ event_type: keyof OrganisationNotificationPreferences; enabled: boolean }>) {
    if (row.event_type in result) result[row.event_type] = row.enabled;
  }
  return result;
}


export type OrganisationStaffAttendanceLocation = {
  id: string;
  name: string;
  address: string;
  google_maps_place_id: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number;
  is_active: boolean;
  supports_student_attendance: boolean;
  supports_staff_attendance: boolean;
  max_location_accuracy_meters: number;
  updated_at: string;
};

export async function listOrganisationStaffAttendanceLocations(): Promise<OrganisationStaffAttendanceLocation[]> {
  const { data, error } = await getSupabaseClient().rpc("list_organisation_staff_attendance_locations");
  if (error) throw error;
  return (data ?? []) as OrganisationStaffAttendanceLocation[];
}

export async function saveOrganisationStaffAttendanceLocation(input: {
  id: string | null;
  name: string;
  address: string;
  google_maps_place_id: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_meters: number;
  is_active: boolean;
  supports_student_attendance: boolean;
  supports_staff_attendance: boolean;
  max_location_accuracy_meters: number;
}): Promise<OrganisationStaffAttendanceLocation> {
  const { data, error } = await getSupabaseClient().rpc("save_organisation_staff_attendance_location", {
    p_location_id: input.id,
    p_name: input.name,
    p_address: input.address,
    p_google_maps_place_id: input.google_maps_place_id,
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_radius_meters: input.radius_meters,
    p_is_active: input.is_active,
    p_supports_student_attendance: input.supports_student_attendance,
    p_supports_staff_attendance: input.supports_staff_attendance,
    p_max_location_accuracy_meters: input.max_location_accuracy_meters,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution attendance location was not saved.");
  return record as OrganisationStaffAttendanceLocation;
}

export type StaffAttendanceLocationSettings = {
  latitude: number;
  longitude: number;
  radius_meters: number;
  is_active: boolean;
  updated_at: string;
};

export async function getStaffAttendanceLocationSettings(): Promise<StaffAttendanceLocationSettings | null> {
  const { data, error } = await getSupabaseClient().rpc("get_organisation_staff_attendance_location_settings");
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  return record ? record as StaffAttendanceLocationSettings : null;
}

export async function saveStaffAttendanceLocationSettings(input: {
  latitude: number;
  longitude: number;
  radius_meters: number;
}): Promise<StaffAttendanceLocationSettings> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_staff_attendance_location_settings", {
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_radius_meters: input.radius_meters,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution attendance location was not saved.");
  return record as StaffAttendanceLocationSettings;
}
