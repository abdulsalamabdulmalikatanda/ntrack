import { getSupabaseClient } from "../lib/supabase";

export type RegisteredDevice = {
  id: string; profile_id: string; full_name: string; email: string; role: string;
  platform: string; device_label: string | null; app_version: string | null;
  last_seen_at: string; revoked_at: string | null; created_at: string;
  approval_status: "pending" | "approved" | "rejected"; approved_at: string | null;
};
export type MyRegisteredDevice = {
  id: string; platform: string; device_label: string | null; app_version: string | null;
  last_seen_at: string; revoked_at: string | null; created_at: string;
  approval_status: "pending" | "approved" | "rejected"; approved_at: string | null;
};
const INSTALLATION_STORAGE_KEY = "ontells.device-installation.v1";
const WEB_APP_VERSION = "web";

function getInstallationId(): string {
  let installationId = window.localStorage.getItem(INSTALLATION_STORAGE_KEY);
  if (!installationId) {
    if (typeof crypto.randomUUID === "function") installationId = crypto.randomUUID();
    else installationId = Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(INSTALLATION_STORAGE_KEY, installationId);
  }
  return installationId;
}
async function hashInstallationId(installationId: string): Promise<string> {
  if (!crypto.subtle) throw new Error("Secure device registration is not available in this browser. Open OnTells using its secure HTTPS address.");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(installationId));
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, "0")).join("");
}
export async function getCurrentDeviceInstallationHash(): Promise<string> {
  return hashInstallationId(getInstallationId());
}
function getDeviceDescription(): { platform: "web" | "android" | "ios"; label: string } {
  const ua = navigator.userAgent;
  const isIOS = ua.includes("iPhone") || ua.includes("iPad") || ua.includes("iPod") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = ua.includes("Android");
  const platform = isIOS ? "ios" : isAndroid ? "android" : "web";
  const os = isIOS ? "iPhone/iPad" : isAndroid ? "Android" : ua.includes("Windows") ? "Windows" : (ua.includes("Macintosh") || ua.includes("Mac OS X")) ? "Mac" : ua.includes("Linux") ? "Linux" : "Web device";
  const browser = ua.includes("Edg/") ? "Edge" : ua.includes("Firefox/") ? "Firefox" : ua.includes("Chrome/") ? "Chrome" : ua.includes("Safari/") ? "Safari" : "Browser";
  const userAgentData = (navigator as Navigator & { userAgentData?: { model?: string } }).userAgentData;
  const model = userAgentData?.model?.trim() ?? "";
  const deviceText = `${model} ${ua}`.toLowerCase();
  const brandRules: Array<[RegExp, string]> = [
    [/\b(tecno)\b/, "TECNO"],
    [/\b(samsung|sm-[a-z0-9]+)/, "Samsung"],
    [/\b(infinix)\b/, "Infinix"],
    [/\b(itel)\b/, "itel"],
    [/\b(xiaomi|redmi|poco)\b/, deviceText.includes("poco") ? "POCO" : deviceText.includes("redmi") ? "Redmi" : "Xiaomi"],
    [/\b(oppo)\b/, "OPPO"],
    [/\b(vivo)\b/, "vivo"],
    [/\b(oneplus)\b/, "OnePlus"],
    [/\b(huawei)\b/, "HUAWEI"],
    [/\b(honor)\b/, "HONOR"],
    [/\b(pixel)\b/, "Google"],
    [/\b(iphone|ipad|ipod)\b/, "Apple"],
  ];
  const detectedBrand = brandRules.find(([pattern]) => pattern.test(deviceText))?.[1];
  // iOS browsers commonly hide the hardware model. Identify the device
  // family where possible instead of reducing every iPhone/iPad to "Apple".
  const appleDevice = ua.includes("iPhone")
    ? "iPhone (model unavailable)"
    : ua.includes("iPad") || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
      ? "iPad (model unavailable)"
      : "Apple device (model unavailable)";
  // Prefer an exposed model; otherwise show only the family the browser can prove.
  const deviceName = model || (isIOS ? appleDevice : detectedBrand || (isAndroid ? "Android device (model unavailable)" : os));
  return { platform, label: deviceName };
}
export async function registerCurrentDevice(): Promise<MyRegisteredDevice> {
  const installationIdHash = await getCurrentDeviceInstallationHash();
  const device = getDeviceDescription();
  const { data, error } = await getSupabaseClient().rpc("register_current_device", {
    p_installation_id_hash: installationIdHash, p_platform: device.platform,
    p_device_label: device.label, p_app_version: WEB_APP_VERSION,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.id) throw new Error("The device registration was not confirmed by OnTells.");
  const registered = result as MyRegisteredDevice;
  // The registration RPC is authoritative. A secondary list refresh must not
  // turn a successful registration into a misleading "registration failed" state.
  try {
    const current = await listMyRegisteredDevices();
    return current.find(device => device.id === registered.id) ?? registered;
  } catch {
    return registered;
  }
}
export async function listMyRegisteredDevices(): Promise<MyRegisteredDevice[]> {
  const { data, error } = await getSupabaseClient().rpc("list_my_device_registrations_with_approval");
  if (error) throw error;
  return (data ?? []) as MyRegisteredDevice[];
}
export async function listInstitutionRegisteredDevices(): Promise<RegisteredDevice[]> {
  const { data, error } = await getSupabaseClient().rpc("list_institution_device_approvals");
  if (error) throw error;
  return (data ?? []) as RegisteredDevice[];
}
export async function approveInstitutionDevice(deviceId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("approve_institution_device", { p_device_id: deviceId });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.approved_at) throw new Error("The device approval was not confirmed by the database.");
  return result.approved_at as string;
}
export async function revokeInstitutionDevice(deviceId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc("revoke_institution_device", { p_device_id: deviceId });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.revoked_at) throw new Error("The device revocation was not confirmed by the database.");
  return result.revoked_at as string;
}
export async function requestCurrentDeviceReactivation(): Promise<MyRegisteredDevice> {
  const installationIdHash = await getCurrentDeviceInstallationHash();
  const device = getDeviceDescription();
  const { data, error } = await getSupabaseClient().rpc("request_device_reactivation", {
    p_installation_id_hash: installationIdHash,
    p_platform: device.platform,
    p_device_label: device.label,
    p_app_version: WEB_APP_VERSION,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result?.device_id) throw new Error("The device review request was not confirmed by OnTells.");
  const devices = await listMyRegisteredDevices();
  const updated = devices.find(item => item.id === result.device_id);
  if (!updated) throw new Error("The review request was submitted, but the device status could not be refreshed.");
  return updated;
}
