import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, StateBlock } from "../components/ui";
import { listMyNotifications, listMyInstitutionNotifications, markAllNotificationsRead, markAllInstitutionNotificationsRead, markNotificationRead, markInstitutionNotificationRead, type AwardAdminNotification, type InstitutionNotification } from "../src/services/notificationService";
import { listMyAnnouncementInbox, markAnnouncementRead, markAllAnnouncementsRead, type AnnouncementInboxItem } from "../src/services/announcementService";


type Props = { role: Role };
function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function LiveNotificationsPage({ role }: Props) {
  const [items, setItems] = useState<AwardAdminNotification[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementInboxItem[]>([]);
  const [attendanceNotifications, setAttendanceNotifications] = useState<InstitutionNotification[]>([]);
  const [awardCertificateNotifications, setAwardCertificateNotifications] = useState<InstitutionNotification[]>([]);
  const [supportNotifications, setSupportNotifications] = useState<InstitutionNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const [selected, setSelected] = useState<AwardAdminNotification | null>(null);
  const [selectedAnnouncement, setSelectedAnnouncement] = useState<AnnouncementInboxItem | null>(null);
  const supportedRole = role === "Admin" || role === "Super Admin";

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      if (supportedRole) {
        const [awardItems, institutionItems] = await Promise.all([
          listMyNotifications(),
          listMyInstitutionNotifications(),
        ]);
        setItems(awardItems);
        setAwardCertificateNotifications(institutionItems.filter(item => item.category === "Awards"));
        setSupportNotifications(institutionItems.filter(item => item.category === "Support"));
      } else {
        const [messages, institutionItems] = await Promise.all([
          listMyAnnouncementInbox(),
          listMyInstitutionNotifications(),
        ]);
        setAnnouncements(messages);
        setAttendanceNotifications(institutionItems.filter(item => item.category === "Attendance"));
        setAwardCertificateNotifications(institutionItems.filter(item => item.category === "Awards"));
        setSupportNotifications(institutionItems.filter(item => item.category === "Support"));
      }
    } catch (cause) {
      setItems([]); setAnnouncements([]); setAttendanceNotifications([]); setAwardCertificateNotifications([]); setSupportNotifications([]);
      setError(cause instanceof Error ? cause.message : "Unable to load notifications.");
    } finally { setLoading(false); }
  }, [supportedRole]);
  useEffect(() => { void load(); }, [load]);

  const unread = supportedRole ? items.filter(item => !item.read_at).length + awardCertificateNotifications.filter(item => !item.read_at).length + supportNotifications.filter(item => !item.read_at).length : announcements.filter(item => !item.read_at).length + attendanceNotifications.filter(item => !item.read_at).length + awardCertificateNotifications.filter(item => !item.read_at).length + supportNotifications.filter(item => !item.read_at).length;
  const filtered = useMemo(() => items.filter(item =>
    (filter === "all" || (filter === "unread" ? !item.read_at : !!item.read_at)) &&
    (item.title + " " + item.message).toLowerCase().includes(query.toLowerCase())
  ), [items, filter, query]);
  const filteredAnnouncements = useMemo(() => announcements.filter(item =>
    (filter === "all" || (filter === "unread" ? !item.read_at : !!item.read_at)) &&
    (item.subject + " " + item.body + " " + item.sender_name).toLowerCase().includes(query.toLowerCase())
  ), [announcements, filter, query]);
  const filteredAttendance = useMemo(() => attendanceNotifications.filter(item =>
    (filter === "all" || (filter === "unread" ? !item.read_at : !!item.read_at)) &&
    (item.title + " " + item.message).toLowerCase().includes(query.toLowerCase())
  ), [attendanceNotifications, filter, query]);
  const filteredAwards = useMemo(() => awardCertificateNotifications.filter(item =>
    (filter === "all" || (filter === "unread" ? !item.read_at : !!item.read_at)) &&
    (item.title + " " + item.message).toLowerCase().includes(query.toLowerCase())
  ), [awardCertificateNotifications, filter, query]);
  const filteredSupport = useMemo(() => supportNotifications.filter(item =>
    (filter === "all" || (filter === "unread" ? !item.read_at : !!item.read_at)) &&
    (item.title + " " + item.message).toLowerCase().includes(query.toLowerCase())
  ), [supportNotifications, filter, query]);

  const openItem = async (item: AwardAdminNotification) => {
    setSelected(item);
    if (item.read_at) return;
    try {
      await markNotificationRead(item.id);
      const now = new Date().toISOString();
      setItems(current => current.map(row => row.id === item.id ? { ...row, read_at: now } : row));
      setSelected(current => current?.id === item.id ? { ...current, read_at: now } : current);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark notification as read.");
    }
  };
  const openAnnouncement = async (item: AnnouncementInboxItem) => {
    setSelectedAnnouncement(item);
    if (item.read_at) return;
    try {
      await markAnnouncementRead(item.recipient_id);
      const now = new Date().toISOString();
      setAnnouncements(current => current.map(row => row.recipient_id === item.recipient_id ? { ...row, read_at: now } : row));
      setSelectedAnnouncement(current => current?.recipient_id === item.recipient_id ? { ...current, read_at: now } : current);
      window.dispatchEvent(new CustomEvent("ntrack:announcements-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark announcement as read.");
    }
  };
  const openAttendanceNotification = async (item: InstitutionNotification) => {
    if (item.read_at) return;
    try {
      await markInstitutionNotificationRead(item.id);
      const now = new Date().toISOString();
      setAttendanceNotifications(current => current.map(row => row.id === item.id ? { ...row, read_at: now, popup_dismissed_at: now } : row));
      window.dispatchEvent(new CustomEvent("ntrack:notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark attendance notification as read.");
    }
  };

  const openAwardsNotification = async (item: InstitutionNotification) => {
    if (item.read_at) return;
    try {
      await markInstitutionNotificationRead(item.id);
      const now = new Date().toISOString();
      setAwardCertificateNotifications(current => current.map(row => row.id === item.id ? { ...row, read_at: now, popup_dismissed_at: now } : row));
      window.dispatchEvent(new CustomEvent("ntrack:notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark award notification as read.");
    }
  };

  const openSupportNotification = async (item: InstitutionNotification) => {
    if (item.read_at) return;
    try {
      await markInstitutionNotificationRead(item.id);
      const now = new Date().toISOString();
      setSupportNotifications(current => current.map(row => row.id === item.id ? { ...row, read_at: now, popup_dismissed_at: now } : row));
      window.dispatchEvent(new CustomEvent("ntrack:notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark support notification as read.");
    }
  };

  const markAllStudentInstructor = async () => {
    setSaving(true); setError("");
    try {
      await Promise.all([markAllAnnouncementsRead(), markAllInstitutionNotificationsRead()]);
      const now = new Date().toISOString();
      setAnnouncements(current => current.map(row => row.read_at ? row : { ...row, read_at: now }));
      setAttendanceNotifications(current => current.map(row => row.read_at ? row : { ...row, read_at: now, popup_dismissed_at: row.popup_dismissed_at ?? now }));
      setAwardCertificateNotifications(current => current.map(row => row.read_at ? row : { ...row, read_at: now, popup_dismissed_at: row.popup_dismissed_at ?? now }));
      setSupportNotifications(current => current.map(row => row.read_at ? row : { ...row, read_at: now, popup_dismissed_at: row.popup_dismissed_at ?? now }));
      window.dispatchEvent(new CustomEvent("ntrack:notifications-read"));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark notifications as read.");
    } finally { setSaving(false); }
  };

  const markAll = async () => {
    setSaving(true); setError("");
    try {
      await Promise.all([markAllNotificationsRead(), markAllInstitutionNotificationsRead()]);
      const now = new Date().toISOString();
      setItems(current => current.map(row => row.read_at ? row : { ...row, read_at: now }));
      setAwardCertificateNotifications(current => current.map(row => row.read_at ? row : { ...row, read_at: now, popup_dismissed_at: row.popup_dismissed_at ?? now }));
      setSupportNotifications(current => current.map(row => row.read_at ? row : { ...row, read_at: now, popup_dismissed_at: row.popup_dismissed_at ?? now }));
      window.dispatchEvent(new CustomEvent("ntrack:notifications-read"));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to mark notifications as read."); }
    finally { setSaving(false); }
  };

  if (!supportedRole) return <>
    <div className="hero-row"><div><span className="page-title">Notifications</span><span className="page-subtitle">Announcements and important attendance updates from your academy.</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Action variant="secondary" icon="clock" disabled={loading} onClick={()=>void load()}>{loading?"Refreshing…":"Refresh"}</Action><Action variant="secondary" disabled={saving||unread===0} onClick={()=>void markAllStudentInstructor()}>{saving?"Saving…":"Mark all as read"}</Action></div></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Your institution inbox</strong><span>Only announcements addressed to your account are shown here. Open a message to read it and clear its unread status.</span></div><Badge tone="success">Live inbox</Badge></div>
    <div className="staff-account-summary"><div><strong>{announcements.length+attendanceNotifications.length+awardCertificateNotifications.length}</strong><span>Total notifications</span></div><div><strong>{unread}</strong><span>Unread</span></div><div><strong>{announcements.length+attendanceNotifications.length+awardCertificateNotifications.length-unread}</strong><span>Read</span></div><div><strong>{filteredAnnouncements.length+filteredAttendance.length+filteredAwards.length}</strong><span>Showing</span></div></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search notifications" placeholder="Search announcements and attendance…" value={query} onChange={event=>setQuery(event.target.value)}/></div><select className="field__control" value={filter} onChange={event=>setFilter(event.target.value as typeof filter)} aria-label="Notification read status"><option value="all">All notifications</option><option value="unread">Unread</option><option value="read">Read</option></select></div>
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="card notification-list">
      {loading ? <StateBlock icon="bell" title="Loading announcements" detail="Checking your institution inbox."/> :
       filteredAnnouncements.length===0 ? <StateBlock icon="bell" title={announcements.length===0?"No announcements yet":"No matching announcements"} detail={announcements.length===0?"Messages from the Admin team will appear here.":"Try another search or read-status filter."}/> :
       filteredAnnouncements.map(item=><button type="button" className={`announcement-inbox-row ${item.read_at ? "is-read" : "is-unread"}`} key={item.recipient_id} onClick={()=>void openAnnouncement(item)}>
         <span className="announcement-inbox-icon"><Icon name="mail"/></span>
         <span className="announcement-inbox-copy"><strong>{item.subject}</strong><span>{item.body.replace(/\s+/g," ").slice(0,170)}{item.body.length>170?"…":""}</span><small>From {item.sender_name} · {formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    <div className="card notification-list" style={{marginTop:16}}>
      <div style={{padding:"16px 18px 8px"}}><strong>Attendance notifications</strong><p className="page-subtitle">Important updates about your shift attendance.</p></div>
      {loading ? <StateBlock icon="bell" title="Loading attendance updates" detail="Checking your attendance notifications."/> :
       filteredAttendance.length===0 ? <StateBlock icon="calendar" title={attendanceNotifications.length===0?"No attendance alerts":"No matching attendance alerts"} detail={attendanceNotifications.length===0?"Important shift attendance updates will appear here.":"Try another search or read-status filter."}/> :
       filteredAttendance.map(item=><button type="button" className={`announcement-inbox-row ${item.read_at ? "is-read" : "is-unread"}`} key={item.id} onClick={()=>void openAttendanceNotification(item)}>
         <span className="announcement-inbox-icon"><Icon name="calendar"/></span>
         <span className="announcement-inbox-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"warning"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    <div className="card notification-list" style={{marginTop:16}}>
      <div style={{padding:"16px 18px 8px"}}><strong>Awards &amp; Certificates</strong><p className="page-subtitle">Updates when an attendance award certificate is issued to you.</p></div>
      {loading ? <StateBlock icon="bell" title="Loading award updates" detail="Checking your certificate notifications."/> :
       filteredAwards.length===0 ? <StateBlock icon="award" title={awardCertificateNotifications.length===0?"No award updates":"No matching award updates"} detail={awardCertificateNotifications.length===0?"A notification will appear here when a certificate is issued to you.":"Try another search or read-status filter."}/> :
       filteredAwards.map(item=><button type="button" className={"announcement-inbox-row " + (item.read_at ? "is-read" : "is-unread")} key={item.id} onClick={()=>void openAwardsNotification(item)}>
         <span className="announcement-inbox-icon"><Icon name="award"/></span>
         <span className="announcement-inbox-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    <div className="card notification-list" style={{marginTop:16}}>
      <div style={{padding:"16px 18px 8px"}}><strong>Help &amp; Support updates</strong><p className="page-subtitle">Replies and status changes on your support requests.</p></div>
      {loading ? <StateBlock icon="bell" title="Loading support updates" detail="Checking your support notifications."/> :
       filteredSupport.length===0 ? <StateBlock icon="mail" title={supportNotifications.length===0?"No support updates":"No matching support updates"} detail={supportNotifications.length===0?"Replies and request status changes will appear here.":"Try another search or read-status filter."}/> :
       filteredSupport.map(item=><button type="button" className={"announcement-inbox-row " + (item.read_at ? "is-read" : "is-unread")} key={item.id} onClick={()=>void openSupportNotification(item)}>
         <span className="announcement-inbox-icon"><Icon name="mail"/></span>
         <span className="announcement-inbox-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    {selectedAnnouncement&&<div className="modal-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)setSelectedAnnouncement(null);}}>
      <div className="modal compact-modal announcement-detail-modal" role="dialog" aria-modal="true" aria-labelledby="announcement-detail-title">
        <div className="modal__head"><div><span className="section-title__main" id="announcement-detail-title">{selectedAnnouncement.subject}</span><span>From {selectedAnnouncement.sender_name} · {formatTime(selectedAnnouncement.created_at)}</span></div><button className="icon-action" type="button" onClick={()=>setSelectedAnnouncement(null)} aria-label="Close announcement"><Icon name="close"/></button></div>
        <div className="announcement-detail-body">{selectedAnnouncement.body}</div>
        <div className="announcement-detail-status"><Icon name="check" size={15}/>{selectedAnnouncement.read_at?"Marked as read":"This announcement is unread"}</div>
        <div className="modal__actions"><Action variant="secondary" onClick={()=>setSelectedAnnouncement(null)}>Close</Action></div>
      </div>
    </div>}
  </>;
  return <>
    <div className="hero-row"><div><span className="page-title">Notifications</span><span className="page-subtitle">Your institution notifications, retrieved from the secure in-app inbox.</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Action variant="secondary" icon="clock" disabled={loading} onClick={()=>void load()}>{loading?"Refreshing…":"Refresh"}</Action><Action variant="secondary" disabled={saving||unread===0} onClick={()=>void markAll()}>{saving?"Saving…":"Mark all as read"}</Action></div></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Personal inbox · Database-backed</strong><span>Only notifications addressed to your signed-in account are returned. Read status is saved in the database. Includes section award updates, shift award review alerts and support requests.</span></div><Badge tone="success">Live inbox</Badge></div>
    <div className="staff-account-summary"><div><strong>{items.length+awardCertificateNotifications.length+supportNotifications.length}</strong><span>Total notifications</span></div><div><strong>{unread}</strong><span>Unread</span></div><div><strong>{items.length+awardCertificateNotifications.length+supportNotifications.length-unread}</strong><span>Read</span></div><div><strong>{filtered.length+filteredAwards.length+filteredSupport.length}</strong><span>Showing</span></div></div>
    <div className="toolbar card"><div className="search editable"><Icon name="search" size={17}/><input aria-label="Search notifications" placeholder="Search notifications…" value={query} onChange={event=>setQuery(event.target.value)}/></div><select className="field__control" value={filter} onChange={event=>setFilter(event.target.value as typeof filter)} aria-label="Notification read status"><option value="all">All notifications</option><option value="unread">Unread</option><option value="read">Read</option></select></div>
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="card notification-list">{loading?<StateBlock icon="bell" title="Loading notifications" detail="Checking your secure in-app inbox."/>:filtered.length===0?<StateBlock icon="bell" title={items.length===0?"No notifications yet":"No matching notifications"} detail={items.length===0?"When a Section award calculation generates an administrator notification, it will appear here.":"Try another search or read-status filter."}/>:filtered.map(item=><div className="notification-row" key={item.id} role="button" tabIndex={0} style={{cursor:"pointer",opacity:item.read_at ? .7 : 1}} onClick={()=>void openItem(item)} onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();void openItem(item);}}}><div className="quick-row__icon"><Icon name="award"/></div><div style={{flex:1,minWidth:0}}><strong>{item.title}{!item.read_at&&<span style={{marginLeft:8,color:"#2563eb",fontSize:11}}>NEW</span>}</strong><span>{item.message}</span><small>Section awards · {formatTime(item.created_at)}</small></div><Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge><Icon name="arrow" size={16}/></div>)}</div>
    <div className="card notification-list" style={{marginTop:16}}>
      <div style={{padding:"16px 18px 8px"}}><strong>Shift Awards &amp; Certificates</strong><p className="page-subtitle">Automatic award-period results awaiting administrator review.</p></div>
      {loading ? <StateBlock icon="award" title="Loading shift award updates" detail="Checking award-period notifications."/> :
       filteredAwards.length===0 ? <StateBlock icon="award" title={awardCertificateNotifications.length===0?"No shift award updates":"No matching shift award updates"} detail={awardCertificateNotifications.length===0?"Notifications will appear here when an attendance award period is ready for review or a certificate is issued.":"Try another search or read-status filter."}/> :
       filteredAwards.map(item=><button type="button" className={"announcement-inbox-row " + (item.read_at ? "is-read" : "is-unread")} key={item.id} onClick={()=>void openAwardsNotification(item)}>
         <span className="announcement-inbox-icon"><Icon name="award"/></span>
         <span className="announcement-inbox-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    <div className="card notification-list" style={{marginTop:16}}>
      <div style={{padding:"16px 18px 8px"}}><strong>Help &amp; Support updates</strong><p className="page-subtitle">New student requests submitted to your institution.</p></div>
      {loading ? <StateBlock icon="bell" title="Loading support updates" detail="Checking your institution support notifications."/> :
       filteredSupport.length===0 ? <StateBlock icon="mail" title={supportNotifications.length===0?"No support updates":"No matching support updates"} detail={supportNotifications.length===0?"New student support requests will appear here.":"Try another search or read-status filter."}/> :
       filteredSupport.map(item=><button type="button" className={"announcement-inbox-row " + (item.read_at ? "is-read" : "is-unread")} key={item.id} onClick={()=>void openSupportNotification(item)}>
         <span className="announcement-inbox-icon"><Icon name="mail"/></span>
         <span className="announcement-inbox-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{formatTime(item.created_at)}</small></span>
         <Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>
         {!item.read_at&&<span className="announcement-inbox-dot"/>}
       </button>)}
    </div>
    <div className="security-note"><Icon name="shield"/><div><strong>What is connected</strong><span>This inbox includes award updates and Help &amp; Support activity for your institution. Open an item to save its read status.</span></div></div>
    {selected&&<div className="modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setSelected(null);}}><div className="modal compact-modal"><div className="modal__head"><div><span className="section-title__main">{selected.title}</span><span>{formatTime(selected.created_at)}</span></div><button className="icon-action" type="button" onClick={()=>setSelected(null)} aria-label="Close notification"><Icon name="close"/></button></div><div className="audit-detail-grid"><div><span>Category</span><strong>Section awards</strong></div><div><span>Read status</span><strong>{selected.read_at?"Read":"Unread"}</strong></div><div className="audit-detail-reason"><span>Message</span><strong>{selected.message}</strong></div></div><div className="modal__actions"><Action variant="secondary" onClick={()=>setSelected(null)}>Close</Action></div></div></div>}
  </>;
}
