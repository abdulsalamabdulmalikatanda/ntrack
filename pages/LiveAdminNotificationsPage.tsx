import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, Kpi, SectionTitle, StateBlock } from "../components/ui";
import { listAdminNotifications, markAdminNotificationRead, type AwardInboxNotification, type AbsenceEmailDelivery } from "../src/services/adminNotificationsService";
import {
  listAnnouncementAudience, listSentAnnouncements, sendInstitutionAnnouncement,
  type AnnouncementAudience, type AnnouncementChannel, type AnnouncementRecipient, type SentAnnouncement,
} from "../src/services/announcementService";

type Props = { role: Role; notify: (message: string) => void };
type Tab = "Compose" | "Sent" | "Inbox" | "Email delivery";
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const deliveryTone = (status: string) => status === "sent" ? "success" : status === "failed" ? "danger" : status === "processing" ? "warning" : "neutral";
const audienceLabel = (value: string) => ({all_students:"All students",all_instructors:"All instructors",all_learners:"All students and instructors",selected:"Selected recipients"} as Record<string,string>)[value] || value;
const channelLabel = (value: string) => ({in_app:"In-app",email:"Email",both:"In-app + email"} as Record<string,string>)[value] || value;

export default function LiveAdminNotificationsPage({ role, notify }: Props) {
  const [inbox, setInbox] = useState<AwardInboxNotification[]>([]);
  const [deliveries, setDeliveries] = useState<AbsenceEmailDelivery[]>([]);
  const [sent, setSent] = useState<SentAnnouncement[]>([]);
  const [tab, setTab] = useState<Tab>("Compose");
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<AnnouncementAudience>("all_learners");
  const [channel, setChannel] = useState<AnnouncementChannel>("both");
  const [recipients, setRecipients] = useState<AnnouncementRecipient[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [loadingRecipients, setLoadingRecipients] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [data, sentRows] = await Promise.all([listAdminNotifications(), listSentAnnouncements()]);
      setInbox(data.inbox); setDeliveries(data.deliveries); setSent(sentRows);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load communication records.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const loadRecipients = useCallback(async (roleFilter: "all" | "student" | "instructor") => {
    setLoadingRecipients(true); setError("");
    try { setRecipients(await listAnnouncementAudience(roleFilter)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to load recipients."); }
    finally { setLoadingRecipients(false); }
  }, []);
  useEffect(() => { void loadRecipients("all"); }, [loadRecipients]);

  const unread = inbox.filter(item => !item.read_at).length;
  const failed = deliveries.filter(item => item.status === "failed").length + sent.reduce((sum,item)=>sum+Number(item.email_failed||0),0);
  const filteredInbox = useMemo(() => inbox.filter(item =>
    (filter === "All" || (filter === "Unread" ? !item.read_at : !!item.read_at)) &&
    [item.title,item.message].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [inbox,filter,search]);
  const filteredDeliveries = useMemo(() => deliveries.filter(item =>
    (filter === "All" || item.status === filter.toLowerCase()) &&
    [item.status,item.id].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [deliveries,filter,search]);
  const visibleRecipients = recipients.filter(item =>
    (item.full_name+" "+item.email+" "+item.role).toLowerCase().includes(recipientSearch.toLowerCase())
  );

  const changeAudience = (value: AnnouncementAudience) => {
    setAudience(value); setSelectedIds([]);
    if (value === "all_students") void loadRecipients("student");
    else if (value === "all_instructors") void loadRecipients("instructor");
    else void loadRecipients("all");
  };
  const toggleRecipient = (id: string) => setSelectedIds(current => current.includes(id) ? current.filter(value=>value!==id) : [...current,id]);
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
    for (const item of inbox.filter(row=>!row.read_at)) await markRead(item);
  };
  const submitAnnouncement = async () => {
    if (sending) return;
    setSending(true); setError("");
    try {
      const result = await sendInstitutionAnnouncement({subject,body,audience,recipientIds:audience==="selected"?selectedIds:[],channel});
      notify(`Announcement created for ${result.recipientCount} recipient(s). Email delivery is queued where selected.`);
      setSubject(""); setBody(""); setSelectedIds([]); setTab("Sent");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to send announcement."); }
    finally { setSending(false); }
  };

  if (loading) return <div className="card"><StateBlock icon="bell" title="Loading communication centre" detail="Retrieving your institution's live notification and announcement records."/></div>;

  return <>
    <div className="hero-row"><div><span className="page-title">Communication Centre</span><span className="page-subtitle">Send institution announcements, monitor email delivery and review notification history.</span></div><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Action variant="secondary" icon="clock" onClick={()=>void load()}>Refresh</Action></div></div>
    <div className="kpi-grid">
      <Kpi label="Announcements sent" value={String(sent.length)} change="Created by your account" icon="send" tone="blue"/>
      <Kpi label="In-app unread" value={String(unread)} change="Award review alerts" icon="mail" tone={unread?"amber":"green"}/>
      <Kpi label="Email recipients" value={String(sent.reduce((sum,item)=>sum+Number(item.recipient_count||0)*(item.channel==="email"||item.channel==="both"?1:0),0))} change="Across sent announcements" icon="users" tone="blue"/>
      <Kpi label="Failed email records" value={String(failed)} change="Includes absence and announcement delivery" icon="alert" tone={failed?"amber":"green"}/>
    </div>
    {error&&<div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}<Action compact variant="secondary" onClick={()=>void load()}>Retry</Action></div>}
    <div className="card" style={{padding:16,marginBottom:14}}>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
        {(["Compose","Sent","Inbox","Email delivery"] as Tab[]).map(value=><Action key={value} variant={tab===value?"primary":"secondary"} onClick={()=>{setTab(value);setFilter("All");setSearch("");}}>{value==="Compose"?"Compose announcement":value==="Sent"?`Sent (${sent.length})`:value==="Inbox"?`In-app inbox (${inbox.length})`:`Email delivery (${deliveries.length})`}</Action>)}
      </div>
    </div>

    {tab==="Compose" && <div className="card" style={{padding:20}}>
      <SectionTitle title="New institution announcement" subtitle="Send an official message to active, approved students and/or instructors. Admin accounts are excluded from the recipient list."/>
      <div className="form-grid" style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(230px,1fr))",gap:16,marginTop:18}}>
        <label className="field"><span className="field__label">Audience</span><select className="field__control" value={audience} onChange={e=>changeAudience(e.target.value as AnnouncementAudience)}>
          <option value="all_learners">All students and instructors</option><option value="all_students">All students</option><option value="all_instructors">All instructors</option><option value="selected">Select individuals</option>
        </select></label>
        <label className="field"><span className="field__label">Delivery method</span><select className="field__control" value={channel} onChange={e=>setChannel(e.target.value as AnnouncementChannel)}>
          <option value="both">In-app message + email</option><option value="in_app">In-app message only</option><option value="email">Email only</option>
        </select></label>
      </div>
      {audience==="selected" && <div style={{marginTop:16,padding:14,border:"1px solid var(--border, #e5e7eb)",borderRadius:12}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><strong>Select recipients</strong><Badge tone="info">{selectedIds.length} selected</Badge></div>
        <input className="field__control" style={{marginTop:12}} placeholder="Search name, email or role" value={recipientSearch} onChange={e=>setRecipientSearch(e.target.value)}/>
        {loadingRecipients?<p>Loading eligible recipients…</p>:<div style={{maxHeight:250,overflowY:"auto",marginTop:10,display:"grid",gap:8}}>
          {visibleRecipients.map(person=><label key={person.profile_id} style={{display:"flex",gap:10,alignItems:"center",padding:"8px 4px",borderBottom:"1px solid var(--border, #eee)"}}>
            <input type="checkbox" checked={selectedIds.includes(person.profile_id)} onChange={()=>toggleRecipient(person.profile_id)}/>
            <span style={{flex:1,minWidth:0}}><strong>{person.full_name}</strong><small style={{display:"block",opacity:.7}}>{person.email}</small></span><Badge>{person.role}</Badge>
          </label>)}
          {visibleRecipients.length===0&&<StateBlock icon="users" title="No matching recipients" detail="Only active, approved students and instructors with registered email addresses can be selected."/>}
        </div>}
      </div>}
      <label className="field" style={{display:"block",marginTop:16}}><span className="field__label">Subject</span><input className="field__control" maxLength={180} placeholder="e.g. Important examination timetable update" value={subject} onChange={e=>setSubject(e.target.value)}/><small>{subject.length}/180 characters</small></label>
      <label className="field" style={{display:"block",marginTop:14}}><span className="field__label">Message</span><textarea className="field__control" rows={7} maxLength={10000} placeholder="Write your official announcement…" value={body} onChange={e=>setBody(e.target.value)} style={{resize:"vertical",minHeight:150}}/><small>{body.length}/10,000 characters</small></label>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:16}}>
        <span style={{fontSize:13,opacity:.75}}>{audienceLabel(audience)} · {channelLabel(channel)}{audience==="selected"?` · ${selectedIds.length} selected`:""}</span>
        <Action icon="send" disabled={sending||!subject.trim()||!body.trim()||(audience==="selected"&&selectedIds.length===0)||loadingRecipients} onClick={()=>void submitAnnouncement()}>{sending?"Sending…":"Send announcement"}</Action>
      </div>
      <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Secure recipient handling</strong><span>The server rechecks your Admin role, institution, recipient roles and account status before creating a message. Email delivery is queued; this screen does not claim an email has arrived.</span></div></div>
    </div>}

    {tab==="Sent" && <div className="card">
      <SectionTitle title="Sent announcements" subtitle="Messages created by your account, with recipient totals and current email queue outcomes."/>
      {sent.length===0?<StateBlock icon="send" title="No announcements sent yet" detail="Your institution announcements will appear here after the first message is created."/>:<div className="data-table" style={{marginTop:16}}>
        <div className="data-table__head" style={{gridTemplateColumns:"1.5fr .8fr .8fr .8fr 1fr"}}><span>Announcement</span><span>Audience</span><span>Recipients</span><span>Email sent / failed</span><span>Created</span></div>
        {sent.map(item=><div className="data-table__row" key={item.announcement_id} style={{gridTemplateColumns:"1.5fr .8fr .8fr .8fr 1fr",alignItems:"start"}}>
          <span><strong>{item.subject}</strong><small style={{display:"block",opacity:.7,whiteSpace:"normal",marginTop:4}}>{channelLabel(item.channel)}</small></span><span>{audienceLabel(item.audience)}</span><span>{item.recipient_count}</span><span>{item.email_sent} sent · {item.email_failed} failed{item.email_queued>0?` · ${item.email_queued} queued`:""}</span><span>{dateLabel(item.created_at)}</span>
        </div>)}
      </div>}
    </div>}

    {tab==="Inbox" && <div className="card notification-list">
      <SectionTitle title="In-app notifications" subtitle="Existing Section award-calculation alerts addressed to your signed-in account."/>
      <div style={{display:"flex",gap:8,margin:"12px 0",flexWrap:"wrap"}}><Action variant="secondary" disabled={unread===0} onClick={()=>void markAll()}>Mark all as read</Action><select className="field__control" style={{maxWidth:150}} value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option><option>Unread</option><option>Read</option></select><input className="field__control" style={{maxWidth:240}} placeholder="Search inbox" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {filteredInbox.length===0?<StateBlock icon="bell" title="No award notifications" detail="No award calculation alerts match this filter."/>:filteredInbox.map(item=><div className="notification-row" key={item.id} style={{cursor:item.read_at?"default":"pointer",opacity:item.read_at?.72:1}} onClick={()=>void markRead(item)} role="button" tabIndex={0} onKeyDown={e=>{if((e.key==="Enter"||e.key===" ")&&!item.read_at){e.preventDefault();void markRead(item);}}}>
        <div className="quick-row__icon"><Icon name="award"/></div><div style={{flex:1,minWidth:0}}><strong>{item.title}{!item.read_at&&<span style={{marginLeft:8,color:"#2563eb",fontSize:11}}>UNREAD</span>}</strong><span>{item.message}</span><small>{dateLabel(item.created_at)}</small></div><Badge tone={item.read_at?"neutral":"info"}>{item.read_at?"Read":"Unread"}</Badge>{savingId===item.id&&<Icon name="clock" size={16}/>}
      </div>)}
    </div>}

    {tab==="Email delivery" && <div className="card">
      <SectionTitle title="Absence email delivery" subtitle="Existing transactional absence email queue records. Announcement email outcomes are shown in Sent announcements."/>
      {filteredDeliveries.length===0?<StateBlock icon="mail" title="No delivery records match" detail="No absence email records match the current search or status filter."/>:<div className="data-table" style={{marginTop:16}}>
        <div className="data-table__head" style={{gridTemplateColumns:"1.1fr 1fr .8fr 1.2fr"}}><span>Delivery reference</span><span>Status</span><span>Attempts</span><span>Last updated</span></div>
        {filteredDeliveries.map(item=><div className="data-table__row" key={item.id} style={{gridTemplateColumns:"1.1fr 1fr .8fr 1.2fr"}}><span className="strong-cell">{item.id.slice(0,8).toUpperCase()}</span><span><Badge tone={deliveryTone(item.status)}>{item.status}</Badge></span><span>{item.attempt_count}</span><span>{dateLabel(item.updated_at)}</span></div>)}
      </div>}
    </div>}
    <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Live records · Institution-scoped</strong><span>Announcements are recorded in the database. In-app messages appear in recipient inboxes; email messages are sent by the existing scheduled worker. A queued or failed email is never presented as delivered.</span></div></div>
  </>;
}
