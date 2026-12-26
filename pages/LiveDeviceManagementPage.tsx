import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, StateBlock } from "../components/ui";
import { approveInstitutionDevice, listInstitutionRegisteredDevices, revokeInstitutionDevice, type RegisteredDevice } from "../src/services/deviceManagementService";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function LiveDeviceManagementPage({ role }: { role: Role }) {
  const [devices, setDevices] = useState<RegisteredDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [savingId, setSavingId] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      if (role !== "Super Admin") throw new Error("Institution-wide device oversight is reserved for Super Admin.");
      setDevices(await listInstitutionRegisteredDevices());
    } catch (cause) {
      setDevices([]);
      setError(cause instanceof Error ? cause.message : "Unable to load institution devices.");
    } finally { setLoading(false); }
  }, [role]);
  useEffect(() => { void load(); }, [load]);

  const pending = devices.filter(device => device.approval_status === "pending" && !device.revoked_at).length;
  const active = devices.filter(device => device.approval_status === "approved" && !device.revoked_at).length;
  const revoked = devices.filter(device => !!device.revoked_at).length;
  const filtered = useMemo(() => devices.filter(device => {
    const matchesFilter = filter === "all" ||
      (filter === "active" ? device.approval_status === "approved" && !device.revoked_at :
       filter === "pending" ? device.approval_status === "pending" && !device.revoked_at :
       filter === "revoked" ? !!device.revoked_at : device.approval_status === "rejected");
    const haystack = [device.full_name, device.email, device.role, device.device_label, device.platform, device.app_version].join(" ").toLowerCase();
    return matchesFilter && haystack.includes(search.toLowerCase());
  }), [devices, filter, search]);

  const approve = async (device: RegisteredDevice) => {
    if (device.approval_status !== "pending" || device.revoked_at || savingId) return;
    setSavingId(device.id); setError("");
    try {
      const approvedAt = await approveInstitutionDevice(device.id);
      setDevices(current => current.map(row => row.id === device.id ? { ...row, approval_status: "approved", approved_at: approvedAt } : row));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to approve this device.");
    } finally { setSavingId(""); }
  };

  const revoke = async (device: RegisteredDevice) => {
    if (device.revoked_at || savingId) return;
    const confirmed = window.confirm("Revoke this device registration? The device will no longer be authorised for this account.");
    if (!confirmed) return;
    setSavingId(device.id); setError("");
    try {
      const revokedAt = await revokeInstitutionDevice(device.id);
      setDevices(current => current.map(row => row.id === device.id ? { ...row, revoked_at: revokedAt } : row));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to revoke this device.");
    } finally { setSavingId(""); }
  };

  return <>
    <div className="hero-row">
      <div><span className="page-title">Device Management</span><span className="page-subtitle">Monitor institution devices, enforce student device limits and revoke suspicious devices.</span></div>
      <Action variant="secondary" icon="clock" disabled={loading || !!savingId} onClick={() => void load()}>{loading ? "Refreshing…" : "Refresh"}</Action>
    </div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Super Admin security controls</strong><span>New student devices are automatically approved. Students can have up to 2 active devices; only reactivation of a previously revoked device requires review.</span></div><Badge tone="success">Protected</Badge></div>
    <div className="kpi-grid">
      <Kpi label="Registered devices" value={String(devices.length)} change="Across this institution" icon="id" tone="blue"/>
      <Kpi label="Reactivation reviews" value={String(pending)} change="Previously revoked devices only" icon="clock" tone={pending ? "amber" : "green"}/>
      <Kpi label="Approved devices" value={String(active)} change="Not revoked" icon="shield" tone="green"/>
      <Kpi label="Revoked devices" value={String(revoked)} change="No longer authorised" icon="alert" tone={revoked ? "amber" : "green"}/>
    </div>
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={() => void load()}>Retry</Action></div>}
    <div className="card" style={{padding:16,marginBottom:14}}>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <input className="field__control" aria-label="Search devices" placeholder="Search person, email or device…" value={search} onChange={event => setSearch(event.target.value)} style={{flex:1,minWidth:200}}/>
        <select className="field__control" aria-label="Filter device status" value={filter} onChange={event => setFilter(event.target.value)} style={{maxWidth:190}}>
          <option value="all">All devices</option><option value="pending">Reactivation review</option><option value="active">Approved</option><option value="revoked">Revoked</option>
        </select>
      </div>
    </div>
    <div className="card device-list-card">
      <div className="section-title"><div><span className="section-title__main">Institution device register</span><span className="page-subtitle">Includes registered student, instructor, admin and Super Admin devices. New student devices are approved automatically.</span></div></div>
      {loading ? <StateBlock icon="id" title="Loading institution devices" detail="Checking the protected device register."/> :
       filtered.length === 0 ? <StateBlock icon="id" title={devices.length === 0 ? "No registered devices yet" : "No matching devices"} detail={devices.length === 0 ? "Devices appear here when users sign in on a browser or phone." : "Try a different search or status filter."}/> :
       <div className="device-record-list">{filtered.map(device => <div className="device-record" key={device.id}>
         <div className="device-record__icon"><Icon name="id" size={21}/></div>
         <div className="device-record__main"><strong>{device.device_label || "Unnamed device"}</strong><span>{device.full_name} · {device.role.replaceAll("_", " ")} · {device.email}</span><small>{device.platform}{device.app_version ? " · App " + device.app_version : ""}</small><small>Last seen: {formatDate(device.last_seen_at)} · Registered: {formatDate(device.created_at)}</small></div>
         <div className="device-record__status">
           <Badge tone={device.revoked_at ? "danger" : device.approval_status === "approved" ? "success" : device.approval_status === "pending" ? "warning" : "danger"}>{device.revoked_at ? "Revoked" : device.approval_status === "pending" ? "Reactivation review" : device.approval_status === "approved" ? "Approved" : "Rejected"}</Badge>
           {!device.revoked_at && device.approval_status === "pending" && <Action compact disabled={!!savingId} onClick={() => void approve(device)}>{savingId === device.id ? "Approving…" : "Approve reactivation"}</Action>}
           {!device.revoked_at && <Action compact variant="secondary" disabled={!!savingId || device.profile_id === ""} onClick={() => void revoke(device)}>{savingId === device.id ? "Saving…" : "Revoke"}</Action>}
           {device.approved_at && <small>Approved: {formatDate(device.approved_at)}</small>}
           {device.revoked_at && <small>Revoked: {formatDate(device.revoked_at)}</small>}
         </div>
       </div>)}</div>}
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>Audited administrative action</strong><span>Approvals and revocations are recorded in the institution audit log. New registrations are automatic. Exceptional reactivation approvals and revocations are recorded in the institution audit log.</span></div></div>
  </>;
}
