import { getSupabaseClient } from "../lib/supabase";
import { getCurrentDeviceInstallationHash } from "./deviceManagementService";

export type StaffAttendanceStatus = {
  attendance_date: string;
  timezone: string;
  location_configured: boolean;
  radius_meters: number | null;
  check_in_at: string | null;
};

export type StaffAttendanceRecord = {
  attendance_record_id: string;
  attendance_date: string;
  check_in_at: string;
  check_in_method: string;
  distance_from_institution_meters: number;
  location_accuracy_meters: number;
};

export async function getMyStaffAttendanceStatus(): Promise<StaffAttendanceStatus> {
  const { data, error } = await getSupabaseClient().rpc("get_my_staff_attendance_status");
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("Your staff attendance status is unavailable.");
  return record as StaffAttendanceStatus;
}

export async function listMyStaffAttendanceHistory(): Promise<StaffAttendanceRecord[]> {
  const { data, error } = await getSupabaseClient().rpc("list_my_staff_attendance_history", { p_limit: 60 });
  if (error) throw error;
  return (data ?? []) as StaffAttendanceRecord[];
}

export async function staffSelfCheckIn(input: {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}): Promise<StaffAttendanceRecord> {
  const { data, error } = await getSupabaseClient().rpc("staff_self_check_in", {
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_accuracy_meters: input.accuracyMeters,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record?.attendance_record_id) throw new Error("The server did not confirm your attendance check-in.");
  return record as StaffAttendanceRecord;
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
  radiusMeters: number;
}): Promise<StaffAttendanceLocationSettings> {
  const { data, error } = await getSupabaseClient().rpc("update_organisation_staff_attendance_location_settings", {
    p_latitude: input.latitude,
    p_longitude: input.longitude,
    p_radius_meters: input.radiusMeters,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record) throw new Error("The institution attendance location was not saved.");
  return record as StaffAttendanceLocationSettings;
}

export type StaffSessionAttendanceRecord = {
  session_id: string;
  attendance_status: "present" | "late";
  checked_in_at: string;
  verification_method: "gps" | "gps_device" | "online_device";
  location_accuracy_meters: number | null;
  distance_from_institution_meters: number | null;
  allowed_radius_meters: number | null;
};

export async function listMyStaffSessionAttendance(): Promise<StaffSessionAttendanceRecord[]> {
  const { data, error } = await getSupabaseClient().rpc("list_my_staff_session_attendance");
  if (error) throw error;
  return (data ?? []) as StaffSessionAttendanceRecord[];
}

export async function staffSessionCheckIn(input: {
  sessionId: string;
  deliveryMode: "in_person" | "online";
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
}): Promise<StaffSessionAttendanceRecord> {
  if (input.deliveryMode === "in_person" &&
    (input.latitude == null || input.longitude == null || input.accuracyMeters == null)) {
    throw new Error("Your current location is required for physical class attendance.");
  }

  const installationIdHash = await getCurrentDeviceInstallationHash();
  const { data, error } = await getSupabaseClient().rpc("staff_session_check_in", {
    p_session_id: input.sessionId,
    p_delivery_mode: input.deliveryMode,
    p_installation_id_hash: installationIdHash,
    p_latitude: input.deliveryMode === "in_person" ? input.latitude : null,
    p_longitude: input.deliveryMode === "in_person" ? input.longitude : null,
    p_accuracy_meters: input.deliveryMode === "in_person" ? input.accuracyMeters : null,
  });
  if (error) throw error;
  const record = Array.isArray(data) ? data[0] : data;
  if (!record?.session_id) throw new Error("The server did not confirm attendance for this class session.");
  return record as StaffSessionAttendanceRecord;
}
