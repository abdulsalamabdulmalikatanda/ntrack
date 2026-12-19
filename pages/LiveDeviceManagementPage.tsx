import { useCallback, useEffect, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyRegisteredDevices, type RegisteredDevice } from "../src/services/deviceManagementService";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function LiveDeviceManagementPage({ role }: { role: Role }) {
  const [devices, setDevices] = useState<RegisteredDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setDevices(await listMyRegisteredDevices()); }
    catch (cause) { setDevices([]); setError(cause instanceof Error ? cause.message : "Unable to load registered devices."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const active = devices.filter(device => !device.revoked_at).length;
  const revoked = devices.length - active;
  return <>
    <div className="hero-row"><div><span className="page-title">{role==="Student"||role==="Instructor"?"My Devices":"Device Management"}</span><span className="page-subtitle">Device registration records associated with your signed-in account.</span></div><Action variant="secondary" icon="clock" disabled={loading} onClick={()=>void load()}>{loading?"Refreshing…":"Refresh"}</Action></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Personal device records · Read only</strong><span>Records are restricted by database row-level security to your own account. Device installation hashes are never returned to this page.</span></div><Badge tone="success">Account scoped</Badge></div>
    <div className="staff-account-summary"><div><strong>{devices.length}</strong><span>Registered devices</span></div><div><strong>{active}</strong><span>Active</span></div><div><strong>{revoked}</strong><span>Revoked</span></div><div><strong>—</strong><span>Pending requests</span></div></div>
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="card device-list-card"><div className="section-title"><div><span className="section-title__main">Your registered devices</span><span className="page-subtitle">Only records linked to your authenticated profile are visible.</span></div></div>
      {loading?<StateBlock icon="id" title="Loading device records" detail="Checking the secure device register."/>:devices.length===0?<StateBlock icon="id" title="No registered devices" detail="There are currently no device registration records for your account. Device registration and replacement requests are not yet enabled."/>:
      <div className="device-record-list">{devices.map(device=><div className="device-record" key={device.id}><div className="device-record__icon"><Icon name="id" size={21}/></div><div className="device-record__main"><strong>{device.device_label||"Unnamed device"}</strong><span>{device.platform}{device.app_version?" · App "+device.app_version:""}</span><small>Registered: {formatDate(device.created_at)}</small><small>Last seen: {formatDate(device.last_seen_at)}</small></div><div className="device-record__status"><Badge tone={device.revoked_at?"danger":"success"}>{device.revoked_at?"Revoked":"Active"}</Badge>{device.revoked_at&&<small>Revoked: {formatDate(device.revoked_at)}</small>}</div></div>)}</div>}
    </div>
    {(role==="Admin"||role==="Super Admin")&&<div className="security-note"><Icon name="alert"/><div><strong>Institution-wide device oversight is not connected</strong><span>The current database policy permits each account to read only its own device records. No administrator-wide device access or revocation workflow is enabled, so this page does not pretend to manage other users' devices.</span></div></div>}
    <div className="security-note"><Icon name="shield"/><div><strong>Device registration and recovery</strong><span>This page is read-only. Secure device enrolment, replacement approval, identity verification and revocation require additional backend workflows. No browser fingerprint or device label is treated as proof of identity.</span></div></div>
  </>;
}
