import { useCallback, useEffect, useState } from "react";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyRegisteredDevices, registerCurrentDevice, requestCurrentDeviceReactivation, type MyRegisteredDevice } from "../src/services/deviceManagementService";
import { listStudentAttendanceLocations, type StudentAttendanceLocation } from "../src/services/organisationSettingsService";

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-NG", { timeZone: "Africa/Lagos", dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatDeviceName(label: string | null) {
  if (!label) return "Unnamed device";
  if (/^android$/i.test(label.trim())) return "Android device (model unavailable)";
  if (/^(ios|iphone\/ipad)$/i.test(label.trim())) return "Apple device";
  return label;
}

export default function LiveMyDevicesPage() {
  const [devices, setDevices] = useState<MyRegisteredDevice[]>([]);
  const [attendanceLocations, setAttendanceLocations] = useState<StudentAttendanceLocation[]>([]);
  const [locationsError, setLocationsError] = useState("");
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [requestingReview, setRequestingReview] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setDevices(await listMyRegisteredDevices()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load your registered devices."); }
    try {
      setAttendanceLocations(await listStudentAttendanceLocations());
      setLocationsError("");
    } catch (cause) {
      setLocationsError(cause instanceof Error ? cause.message : "Unable to load institution attendance locations.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const requestReview = async () => {
    setRequestingReview(true); setError(""); setMessage("");
    try {
      await requestCurrentDeviceReactivation();
      setMessage("Your request has been sent. Your previously revoked device is awaiting Super Admin review; QR attendance remains unavailable until it is reactivated.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to request device review."); }
    finally { setRequestingReview(false); }
  };

  const registerThisDevice = async () => {
    setRegistering(true); setError(""); setMessage("");
    try {
      const device = await registerCurrentDevice();
      setMessage(device.approval_status === "pending"
        ? "This device is awaiting Super Admin review because it was previously revoked."
        : "This device is registered and automatically approved for your OnTells account.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to register this device."); }
    finally { setRegistering(false); }
  };

  return <>
    <div className="hero-row">
      <div><span className="page-title">My Devices</span><span className="page-subtitle">Devices registered to your OnTells Academy account. Student accounts can have up to 2 active devices.</span></div>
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
    {devices.some(device => !!device.revoked_at) && <div className="card" style={{padding:16,marginBottom:14}}>
      <div className="hero-row" style={{marginBottom:0}}>
        <div><strong>Previously revoked device?</strong><div className="page-subtitle">A device revoked by your institution requires Super Admin review before it can be used again.</div></div>
        <Action icon="shield" disabled={requestingReview} onClick={() => void requestReview()}>{requestingReview ? "Sending request…" : "Request device review"}</Action>
      </div>
    </div>}
    <div className="card" style={{ padding: 16, marginBottom: 14 }}>
      <div className="section-title">
        <div><span className="section-title__main">Institution attendance location</span><span className="page-subtitle">Approved physical locations used for student attendance. This is the institution's location, not your phone's live location.</span></div>
      </div>
      {locationsError ? <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{locationsError}</div>
        : attendanceLocations.length === 0 ? <StateBlock icon="scan" title="No active student attendance location" detail="Your institution has not enabled a physical attendance location for students." />
        : <div className="device-record-list">{attendanceLocations.map((location, index) => <div className="device-record" key={location.name + index}>
          <div className="device-record__icon"><Icon name="map-pin" size={21}/></div>
          <div className="device-record__main"><strong>{location.name}</strong><small>{location.address}</small><small>Latitude: {Number(location.latitude).toFixed(7)}</small><small>Longitude: {Number(location.longitude).toFixed(7)}</small></div>
          <div className="device-record__status"><Badge tone="success">Active</Badge><small>{location.radius_meters} m attendance radius</small></div>
        </div>)}</div>}
    </div>
    <div className="card device-list-card">
      <div className="section-title"><div><span className="section-title__main">Your registered devices</span><span className="page-subtitle">Only devices linked to your signed-in profile are shown.</span></div></div>
      {loading ? <StateBlock icon="id" title="Loading your devices" detail="Checking your private device register."/> :
       devices.length === 0 ? <StateBlock icon="id" title="No registered devices yet" detail="Register this browser or app installation to see it listed here."/> :
       <div className="device-record-list">{devices.map(device => <div className="device-record" key={device.id}>
         <div className="device-record__icon"><Icon name="id" size={21}/></div>
         <div className="device-record__main"><strong>{formatDeviceName(device.device_label)}</strong><small>{device.platform}{device.app_version ? " · App " + device.app_version : ""}</small><small>Last seen: {formatDate(device.last_seen_at)} · Registered: {formatDate(device.created_at)}</small></div>
         <div className="device-record__status"><Badge tone={device.revoked_at ? "danger" : device.approval_status === "approved" ? "success" : device.approval_status === "pending" ? "warning" : "danger"}>{device.revoked_at ? "Revoked" : device.approval_status === "pending" ? "Reactivation review" : device.approval_status === "approved" ? "Approved" : "Not approved"}</Badge>{device.revoked_at && <small>Revoked: {formatDate(device.revoked_at)}</small>}</div>
       </div>)}</div>}
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>New device review</strong><span>New student devices are automatically approved, up to 2 active devices per student. Only a previously revoked device needs Super Admin review before QR attendance is restored. Contact the institution if a device is not recognised or if you need help.</span></div></div>
  </>;
}
