import { useCallback, useEffect, useState } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyRegisteredDevices, registerCurrentDevice, requestCurrentDeviceReactivation, type MyRegisteredDevice } from "../src/services/deviceManagementService";

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export default function LiveMyDevicesPage() {
  const [devices, setDevices] = useState<MyRegisteredDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [requestingReview, setRequestingReview] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setDevices(await listMyRegisteredDevices()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load your registered devices."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const requestReview = async () => {\n    setRequestingReview(true); setError(""); setMessage("");\n    try {\n      await requestCurrentDeviceReactivation();\n      setMessage("Your request has been sent. This device is pending Super Admin approval; QR attendance remains unavailable until approval.");\n      await load();\n    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to request device review."); }\n    finally { setRequestingReview(false); }\n  };\n\n  const registerThisDevice = async () => {
    setRegistering(true); setError(""); setMessage("");
    try {
      const device = await registerCurrentDevice();
      setMessage(device.approval_status === "pending"
        ? "This device is registered. It is waiting for your institution Super Admin to approve it."
        : "This device is registered to your OnTells account.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to register this device."); }
    finally { setRegistering(false); }
  };

  return <>
    <div className="hero-row">
      <div><span className="page-title">My Devices</span><span className="page-subtitle">Devices registered to your OnTells Academy account.</span></div>
      <Action variant="secondary" icon="clock" disabled={loading || registering} onClick={() => void load()}>Refresh</Action>
    </div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Automatic device identification</strong><span>OnTells detects the operating system and browser. It stores a one-way hash of a random installation identifier, not your location or hardware serial number.</span></div><Badge tone="success">Private to you</Badge></div>
    <div className="card" style={{padding:16,marginBottom:14}}>
      <div className="hero-row" style={{marginBottom:0}}>
        <div><strong>Register this device</strong><div className="page-subtitle">Use this if automatic registration did not complete or you are using a new browser.</div></div>
        <Action icon="plus" disabled={registering} onClick={() => void registerThisDevice()}>{registering ? "Registering…" : "Register this device"}</Action>
      </div>
    </div>
    {message && <div className="form-message success" role="status"><Icon name="check" size={15}/>{message}</div>}
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}
    {devices.some(device => !!device.revoked_at) && <div className="card" style={{padding:16,marginBottom:14}}>\n      <div className="hero-row" style={{marginBottom:0}}>\n        <div><strong>Previously revoked device?</strong><div className="page-subtitle">If this is the same browser or app installation that was revoked, you can ask your Super Admin to review it again.</div></div>\n        <Action icon="shield" disabled={requestingReview} onClick={() => void requestReview()}>{requestingReview ? "Sending request…" : "Request device review"}</Action>\n      </div>\n    </div>}\n    <div className="card device-list-card">
      <div className="section-title"><div><span className="section-title__main">Your registered devices</span><span className="page-subtitle">Only devices linked to your signed-in profile are shown.</span></div></div>
      {loading ? <StateBlock icon="id" title="Loading your devices" detail="Checking your private device register."/> :
       devices.length === 0 ? <StateBlock icon="id" title="No registered devices yet" detail="Register this browser or app installation to see it listed here."/> :
       <div className="device-record-list">{devices.map(device => <div className="device-record" key={device.id}>
         <div className="device-record__icon"><Icon name="id" size={21}/></div>
         <div className="device-record__main"><strong>{device.device_label || "Unnamed device"}</strong><small>{device.platform}{device.app_version ? " · App " + device.app_version : ""}</small><small>Last seen: {formatDate(device.last_seen_at)} · Registered: {formatDate(device.created_at)}</small></div>
         <div className="device-record__status"><Badge tone={device.revoked_at ? "danger" : device.approval_status === "approved" ? "success" : device.approval_status === "pending" ? "warning" : "danger"}>{device.revoked_at ? "Revoked" : device.approval_status === "pending" ? "Awaiting approval" : device.approval_status === "approved" ? "Approved" : "Not approved"}</Badge>{device.revoked_at && <small>Revoked: {formatDate(device.revoked_at)}</small>}</div>
       </div>)}</div>}
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>New device review</strong><span>New student devices are marked as awaiting approval. If your current device was revoked, request a review above. The Super Admin must approve it before QR attendance is available again. Contact the institution if a device is not recognised or if you need help.</span></div></div>
  </>;
}
