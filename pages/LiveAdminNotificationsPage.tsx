import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, StateBlock } from "../components/ui";
import { listAdminNotifications, markAdminNotificationRead, type AwardInboxNotification, type AbsenceEmailDelivery } from "../src/services/adminNotificationsService";

type Props = { role: Role; notify: (message: string) => void };
type Tab = "Inbox" | "Email delivery";
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const deliveryTone = (status: string) => status === "sent" ? "success" : status === "failed" ? "danger" : status === "processing" ? "warning" : "neutral";

export default function LiveAdminNotificationsPage({ role, notify }: Props) {
  const [inbox, setInbox] = useState<AwardInboxNotification[]>([]);
  const [deliveries, setDeliveries] = useState<AbsenceEmailDelivery[]>([]);
  const [tab, setTab] = useState<Tab>("Inbox");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await listAdminNotifications();
      setInbox(data.inbox); setDeliveries(data.deliveries);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load notifications.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const unread = inbox.filter(item => !item.read_at).length;
  const failed = deliveries.filter(item => item.status === "failed").length;
  const filteredInbox = useMemo(() => inbox.filter(item =>
    (filter === "All" || (filter === "Unread" ? !item.read_at : !!item.read_at)) &&
    [item.title,item.message].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [inbox,filter,search]);
  const filteredDeliveries = useMemo(() => deliveries.filter(item =>
    (filter === "All" || item.status === filter.toLowerCase()) &&
    [item.status,item.id].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [deliveries,filter,search]);

  const markRead = async (item: AwardInboxNotification) => {
    if (item.read_at) return;
    setSavingId(item.id); setError("");
    try {
      await markAdminNotificationRead(item.id);
      setInbox(current => current.map(row => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row));
      notify("Notification marked as read.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to update notification."); }
    finally { setSavingId(""); }
  };
  const markAll = async () => {
    const unreadItems = inbox.filter(item => !item.read_at);
    for (const item of unreadItems) await markRead(item);
  };

  if (loading) return <div className="card"><StateBlock icon="bell" title="Loading notifications" detail="Retrieving your institution's live notification records."/></div>;

  return <>
    <div className="hero-row"><div><span className="page-title">Notifications</span><span className="page-subtitle">{role === "Super Admin" ? "Institution-level award alerts and absence email delivery monitoring." : "Your award review alerts and permitted absence email delivery records."}</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Action variant="secondary" icon="refresh" onClick={()=>void load()}>Refresh</Action><Action variant="secondary" disabled={unread===0} onClick={()=>void markAll()}>Mark all as read</Action></div></div>
    <div className="kpi-grid">
      <Kpi label="Inbox notifications" value={String(inbox.length)} change="Live award review alerts" icon="bell" tone="blue"/>
      <Kpi label="Unread" value={String(unread)} change="Requires your review" icon="mail" tone={unread?"amber":"green"}/>
      <Kpi label="Absence email records" value={String(deliveries.length)} change="Delivery queue history" icon="send" tone="blue"/>
      <Kpi label="Failed deliveries" value={String(failed)} change="Email status only; no resend action" icon="alert" tone={failed?"amber":"green"}/>
    </div>
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={()=>void load()}>Retry</Action></div>}
    <div className="card" style={{padding:16,marginBottom:14}}>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        <Action variant={tab==="Inbox"?"primary":"secondary"} onClick={()=>{setTab("Inbox");setFilter("All");}}>In-app inbox ({inbox.length})</Action>
        <Action variant={tab==="Email delivery"?"primary":"secondary"} onClick={()=>{setTab("Email delivery");setFilter("All");}}>Absence email delivery ({deliveries.length})</Action>
        <div style={{flex:1,minWidth:180}}><input className="field__control" aria-label="Search notifications" placeholder="Search notifications..." value={search} onChange={e=>setSearch(e.target.value)}/></div>
        <select className="field__control" style={{maxWidth:150}} aria-label="Filter notifications" value={filter} onChange={e=>setFilter(e.target.value)}>
          {(tab==="Inbox"?["All","Unread","Read"]:["All","queued","processing","sent","failed","cancelled"]).map(value=><option key={value} value={value}>{value==="All"?"All":value.charAt(0).toUpperCase()+value.slice(1)}</option>)}
        </select>
      </div>
    </div>
    {tab==="Inbox" ? <div className="card notification-list">
      <SectionTitle title="In-app notifications" subtitle="Only notifications addressed to your signed-in account are displayed. Read status is saved in the database."/>
      {filteredInbox.length===0?<StateBlock icon="bell" title="No award notifications" detail={inbox.length===0?"No award calculation alerts have been generated for your account yet. When a Section's top-three results are ready, they will appear here.":"No notifications match the current search or filter."}/>:filteredInbox.map(item=><div className="notification-row" key={item.id} style={{cursor:item.read_at?"default":"pointer",opacity:item.read_at ? .72 : 1}} onClick={()=>void markRead(item)} role="button" tabIndex={0} onKeyDown={e=>{if((e.key==="Enter"||e.key===" ")&&!item.read_at){e.preventDefault();void markRead(item);}}}>
        <div className="quick-row__icon"><Icon name="award"/></div><div style={{flex:1,minWidth:0}}><strong>{item.title}{!item.read_at&&<span style={{marginLeft:8,color:"#2563eb",fontSize:11}}>UNREAD</span>}</strong><span>{item.message}</span><small>{dateLabel(item.created_at)}</small></div><Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>{savingId===item.id&&<Icon name="loader" size={16}/>}
      </div>)}
    </div> : <div className="card">
      <SectionTitle title="Absence email delivery" subtitle="Operational delivery records only. This page does not send, retry or alter email jobs."/>
      {filteredDeliveries.length===0?<StateBlock icon="send" title="No delivery records match" detail={deliveries.length===0?"No absence email delivery records have been created yet.":"Try another search or delivery status."}/>:<div className="data-table" style={{marginTop:16}}>
        <div className="data-table__head" style={{gridTemplateColumns:"1.1fr 1fr .8fr 1.2fr"}}><span>Delivery reference</span><span>Status</span><span>Attempts</span><span>Last updated</span></div>
        {filteredDeliveries.map(item=><div className="data-table__row" key={item.id} style={{gridTemplateColumns:"1.1fr 1fr .8fr 1.2fr"}}><span className="strong-cell">{item.id.slice(0,8).toUpperCase()}</span><span><Badge tone={deliveryTone(item.status)}>{item.status}</Badge></span><span>{item.attempt_count}</span><span>{dateLabel(item.updated_at)}</span></div>)}
      </div>}
    </div>}
    <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Live records · Role-scoped access</strong><span>In-app read status is persisted for your account. Email delivery entries are read-only; no delivery is claimed as successful unless the database records it as sent. Notification preferences and manual retries are not enabled because no server-side controls currently exist for them.</span></div></div>
  </>;
}
