import { useCallback, useEffect, useState } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyRegisteredDevices, registerCurrentDevice, type MyRegisteredDevice } from "../src/services/deviceManagementService";

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function LiveMyDevicesPage() {
  const [devices, setDevices] = useState<MyRegisteredDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setDevices(await listMyRegisteredDevices());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load your registered devices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const registerThisDevice = async () => {
    setRegistering(true);
    setError("");
    setMessage("");
    try {
      await registerCurrentDevice();
      setMessage("This browser or app installation is now registered to your OnTells account.");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to register this device.");
    } finally {
      setRegistering(false);
    }
  };

  return <>
    <div className="hero-row">
      <div><span className="page-title">My Devices</span><span className="page-subtitle">Devices registered to your OnTells Academy account.</span></div>
      <Action variant="secondary" icon="refresh" disabled={loading || registering} onClick={() => void load()}>Refresh</Action>
    </div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Account device register</strong><span>OnTells stores a random installation identifier as a one-way hash. It does not collect device location or a hardware serial number.</span></div><Badge tone="success">Private to you</Badge></div>
    <div className="card" style={{padding:16,marginBottom:14}}>
      <div className="hero-row" style={{marginBottom:0}}>
        <div><strong>Register this device</strong><div className="page-subtitle">Use this if automatic registration did not complete or you are using a new browser.</div></div>
        <Action icon="plus" disabled={registering} onClick={() => void registerThisDevice()}>{registering ? "Registering…" : "Register this device"}</Action>
      </div>
    </div>
    {message && <div className="form-message success" role="status"><Icon name="check" size={15}/>{message}</div>}
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}
    <div className="card device-list-card">
      <div className="section-title"><div><span className="section-title__main">Your registered devices</span><span className="page-subtitle">Only devices linked to your signed-in profile are shown.</span></div></div>
      {loading ? <StateBlock icon="id" title="Loading your devices" detail="Checking your private device register."/> :
       devices.length === 0 ? <StateBlock icon="id" title="No registered devices yet" detail="Register this browser or app installation to see it listed here."/> :
       <div className="device-record-list">{devices.map(device => <div className="device-record" key={device.id}>
         <div className="device-record__icon"><Icon name="id" size={21}/></div>
         <div className="device-record__main"><strong>{device.device_label || "Unnamed device"}</strong><small>{device.platform}{device.app_version ? " · App " + device.app_version : ""}</small><small>Last seen: {formatDate(device.last_seen_at)} · Registered: {formatDate(device.created_at)}</small></div>
         <div className="device-record__status"><Badge tone={device.revoked_at ? "danger" : "success"}>{device.revoked_at ? "Revoked" : "Active"}</Badge>{device.revoked_at && <small>Revoked: {formatDate(device.revoked_at)}</small>}</div>
       </div>)}</div>}
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>Device recovery</strong><span>If you lose access to a device or see one you do not recognise, contact your institution Super Admin to review or revoke it. Revoked registrations cannot be reactivated automatically. Device registration is being introduced in stages; sign-in is not yet blocked by this list.</span></div></div>
  </>;
}
