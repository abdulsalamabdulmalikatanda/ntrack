import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Action, Badge, Icon, StateBlock } from "./ui";
import { listOrganisationStaffAttendanceLocations, saveOrganisationStaffAttendanceLocation, type OrganisationStaffAttendanceLocation } from "../src/services/organisationSettingsService";

type Draft = { id: string | null; name: string; address: string; google_maps_place_id: string; latitude: string; longitude: string; radius_meters: number; is_active: boolean; supports_student_attendance: boolean; supports_staff_attendance: boolean; max_location_accuracy_meters: number };
const blank = (): Draft => ({ id: null, name: "", address: "", google_maps_place_id: "", latitude: "", longitude: "", radius_meters: 100, is_active: false, supports_student_attendance: true, supports_staff_attendance: true, max_location_accuracy_meters: 100 });

export default function StaffAttendanceLocationsManager() {
  const [locations, setLocations] = useState<OrganisationStaffAttendanceLocation[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setLocations(await listOrganisationStaffAttendanceLocations()); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to load attendance locations."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const edit = (item?: OrganisationStaffAttendanceLocation) => {
    setDraft(item ? {
      id: item.id, name: item.name, address: item.address, google_maps_place_id: item.google_maps_place_id ?? "",
      latitude: item.latitude == null ? "" : String(item.latitude), longitude: item.longitude == null ? "" : String(item.longitude),
      radius_meters: Number(item.radius_meters), is_active: item.is_active,
      supports_student_attendance: item.supports_student_attendance, supports_staff_attendance: item.supports_staff_attendance,
      max_location_accuracy_meters: Number(item.max_location_accuracy_meters ?? 100),
    } : blank());
    setError(""); setSuccess(""); setEditing(true);
  };

  const capture = () => {
    setError(""); setSuccess("");
    if (!navigator.geolocation) { setError("This browser does not support location services."); return; }
    setCapturing(true);
    navigator.geolocation.getCurrentPosition(
      p => { setDraft(d => ({ ...d, latitude: p.coords.latitude.toFixed(7), longitude: p.coords.longitude.toFixed(7) })); setCapturing(false); setSuccess("Coordinates captured. Review them before activating the geofence."); },
      e => { setCapturing(false); setError(e.code === e.PERMISSION_DENIED ? "Location access is blocked for this site. In Chrome, open the site controls beside the address bar, set Location to Allow, then reload and try again. If you are not at the office, leave this blank and enter verified coordinates later." : "Could not read this device's location. Check that Location is enabled on your phone, or enter coordinates manually instead."); },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setSuccess("");
    const lat = draft.latitude.trim() === "" ? null : Number(draft.latitude);
    const lng = draft.longitude.trim() === "" ? null : Number(draft.longitude);
    if ((lat == null) !== (lng == null)) { setError("Enter both latitude and longitude, or leave both blank."); return; }
    if (lat != null && (!Number.isFinite(lat) || lat < -90 || lat > 90)) { setError("Enter a valid latitude between -90 and 90."); return; }
    if (lng != null && (!Number.isFinite(lng) || lng < -180 || lng > 180)) { setError("Enter a valid longitude between -180 and 180."); return; }
    if (draft.is_active && (lat == null || lng == null)) { setError("Add verified coordinates before activating this location."); return; }
    setSaving(true);
    try {
      await saveOrganisationStaffAttendanceLocation({ id: draft.id, name: draft.name.trim(), address: draft.address.trim(),
        google_maps_place_id: draft.google_maps_place_id.trim() || null, latitude: lat, longitude: lng,
        radius_meters: draft.radius_meters, is_active: draft.is_active,
        supports_student_attendance: draft.supports_student_attendance, supports_staff_attendance: draft.supports_staff_attendance,
        max_location_accuracy_meters: draft.max_location_accuracy_meters });
      await load(); setEditing(false); setSuccess("Branch attendance location saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to save this location."); }
    finally { setSaving(false); }
  };

  const toggle = async (item: OrganisationStaffAttendanceLocation) => {
    setError(""); setSuccess("");
    if (!item.is_active && (item.latitude == null || item.longitude == null)) { edit(item); setError("Enter verified coordinates before activating this location."); return; }
    try {
      await saveOrganisationStaffAttendanceLocation({ id: item.id, name: item.name, address: item.address,
        google_maps_place_id: item.google_maps_place_id, latitude: item.latitude, longitude: item.longitude,
        radius_meters: item.radius_meters, is_active: !item.is_active,
        supports_student_attendance: item.supports_student_attendance, supports_staff_attendance: item.supports_staff_attendance,
        max_location_accuracy_meters: item.max_location_accuracy_meters });
      await load(); setSuccess(item.is_active ? item.name + " has been deactivated." : item.name + " is now active.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update this location."); }
  };

  const activeCount = locations.filter(x => x.is_active && x.latitude != null && x.longitude != null).length;
  return <section className="card settings-card attendance-location-manager" aria-labelledby="attendance-locations-heading">
    <div className="section-title">
      <span className="section-title__main" id="attendance-locations-heading">Branch & attendance locations</span>
      <span className="section-title__sub">Manage each campus or office branch and its attendance boundary. Each branch can independently allow student attendance, staff attendance, or both.</span>
    </div>
    <div className="status-banner"><Icon name="scan" /><div>
      <strong>{activeCount} active geofence{activeCount === 1 ? "" : "s"}</strong>
      <span>Each active location needs verified coordinates. Address and Google Maps Place ID identify a place but do not replace GPS coordinates.</span>
    </div></div>
    {loading ? <StateBlock icon="clock" title="Loading attendance locations" detail="Retrieving saved physical attendance areas." />
      : locations.length === 0 ? <StateBlock icon="scan" title="No attendance locations" detail="Add the institution's first branch location." />
      : <div className="settings-list">{locations.map(item => {
        const ready = item.latitude != null && item.longitude != null;
        return <article className="setting-row attendance-location-row" key={item.id}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong>{item.name}</strong><Badge tone={item.is_active && ready ? "success" : "warning"}>{item.is_active && ready ? "Active" : "Inactive"}</Badge>
            </div>
            <span>{item.address}</span>
            <span>{ready ? Number(item.latitude).toFixed(6) + ", " + Number(item.longitude).toFixed(6) + " · " + item.radius_meters + " m radius" : "Coordinates not entered · geofence cannot be activated"}</span>
            <span>Applies to: {item.supports_student_attendance ? "Students" : ""}{item.supports_student_attendance && item.supports_staff_attendance ? " + " : ""}{item.supports_staff_attendance ? "Staff" : ""} · GPS accuracy up to {item.max_location_accuracy_meters} m</span>
            {item.google_maps_place_id && <a href={"https://www.google.com/maps/search/?api=1&query_place_id=" + encodeURIComponent(item.google_maps_place_id)} target="_blank" rel="noreferrer">Open Google Maps listing</a>}
          </div>
          <div className="hero-actions attendance-location-actions">
            <Action variant="secondary" onClick={() => edit(item)}>Edit</Action>
            <Action variant="secondary" onClick={() => void toggle(item)}>{item.is_active ? "Deactivate" : "Activate"}</Action>
          </div>
        </article>;
      })}</div>}
    {!editing && <div className="settings-footer"><span>Only Super Admin can manage institution locations.</span><Action icon="plus" onClick={() => edit()}>Add location</Action></div>}
    {editing && <form className="card settings-card attendance-location-form" onSubmit={save}>
      <div className="section-title">
        <span className="section-title__main">{draft.id ? "Edit attendance location" : "Add attendance location"}</span>
        <span className="section-title__sub">You can save the address now and add coordinates later. Keep the geofence inactive until coordinates are confirmed at the actual building.</span>
      </div>
      <label className="field"><span>Branch name</span><input className="field__control" required maxLength={100} value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} placeholder="Main Office Branch" /></label>
      <label className="field"><span>Full address</span><textarea className="field__control" required maxLength={250} rows={2} value={draft.address} onChange={e => setDraft(d => ({ ...d, address: e.target.value }))} /></label>
      <label className="field"><span>Google Maps Place ID (optional)</span><input className="field__control" maxLength={200} value={draft.google_maps_place_id} onChange={e => setDraft(d => ({ ...d, google_maps_place_id: e.target.value }))} /></label>
      <div className="settings-grid attendance-location-coordinate-grid">
        <label className="field"><span>Latitude</span><input className="field__control" inputMode="decimal" value={draft.latitude} onChange={e => setDraft(d => ({ ...d, latitude: e.target.value }))} placeholder="e.g. 6.4745000" /></label>
        <label className="field"><span>Longitude</span><input className="field__control" inputMode="decimal" value={draft.longitude} onChange={e => setDraft(d => ({ ...d, longitude: e.target.value }))} placeholder="e.g. 3.3308000" /></label>
      </div>
      <div className="settings-footer"><span>Optional: capture the current device location while physically at the site.</span><Action variant="secondary" icon="scan" disabled={capturing} onClick={capture}>{capturing ? "Reading location…" : "Use this device's location"}</Action></div>
      <label className="field"><span>Attendance radius</span><select className="field__control" value={draft.radius_meters} onChange={e => setDraft(d => ({ ...d, radius_meters: Number(e.target.value) }))}>{[50,75,100,125,150,200,250,300,500].map(m => <option key={m} value={m}>{m} metres</option>)}</select></label>
      <div className="field">
        <span>Who can use this location?</span>
        <label className="setting-row attendance-location-toggle"><div><strong>Student attendance</strong><span>Allow student QR check-in at this location.</span></div><input type="checkbox" checked={draft.supports_student_attendance} onChange={e => setDraft(d => ({ ...d, supports_student_attendance: e.target.checked }))} /></label>
        <label className="setting-row attendance-location-toggle"><div><strong>Staff attendance</strong><span>Keep existing staff geofencing available here.</span></div><input type="checkbox" checked={draft.supports_staff_attendance} onChange={e => setDraft(d => ({ ...d, supports_staff_attendance: e.target.checked }))} /></label>
      </div>
      <label className="field"><span>Maximum allowed GPS accuracy</span><select className="field__control" value={draft.max_location_accuracy_meters} onChange={e => setDraft(d => ({ ...d, max_location_accuracy_meters: Number(e.target.value) }))}>{[20,30,50,75,100,150,200,300,500].map(m => <option key={m} value={m}>{m} metres</option>)}</select><small className="settings-help">Check-ins with a less accurate GPS reading will be rejected.</small></label>
      <label className="setting-row attendance-location-toggle"><div><strong>Enable this geofence</strong><span>Coordinates are required before activation.</span></div><input type="checkbox" checked={draft.is_active} onChange={e => setDraft(d => ({ ...d, is_active: e.target.checked }))} /></label>
      {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
      {success && <div className="form-message success" role="status"><Icon name="check" size={15}/>{success}</div>}
      <div className="settings-footer"><Action variant="secondary" onClick={() => { setEditing(false); setError(""); }}>Cancel</Action><button className="action action--primary" type="submit" disabled={saving}><Icon name="check" size={16}/><span>{saving ? "Saving…" : "Save location"}</span></button></div>
    </form>}
    {error && !editing && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    {success && !editing && <div className="form-message success" role="status"><Icon name="check" size={15}/>{success}</div>}
    {!loading && <div className="settings-footer"><Action variant="secondary" icon="calendar" onClick={() => void load()}>Refresh locations</Action></div>}
  </section>;
}
