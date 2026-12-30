import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "../types";
import { Action, Badge, Icon, SectionTitle, StateBlock } from "../components/ui";
import { getSupabaseClient } from "../src/lib/supabase";

type TicketStatus = "submitted" | "under_review" | "resolved" | "closed";
type Ticket = {
  id: string; ticket_number: string; category: string; subject: string; status: TicketStatus;
  priority: string; created_at: string; updated_at: string; last_message_at: string;
  student?: { full_name: string; email: string } | null;
};
type TicketMessage = {
  id: string; ticket_id: string; sender_profile_id: string; message: string; created_at: string;
  sender?: { full_name: string; role: string } | null;
};
const categories = ["Attendance", "Account", "Registered Device", "Training Shift", "Notifications", "Other"];
const statusLabel: Record<TicketStatus, string> = {
  submitted: "Submitted", under_review: "Under review", resolved: "Resolved", closed: "Closed",
};
const statusTone = (status: TicketStatus) => status === "resolved" || status === "closed" ? "success" : status === "under_review" ? "warning" : "info";
const dateLabel = (value: string) => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export default function SupportTicketsPage({ role, notify }: { role: Role; notify: (message: string) => void }) {
  const isStudent = role === "Student";
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [composeOpen, setComposeOpen] = useState(false);
  const [category, setCategory] = useState("Other");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");

  const loadTickets = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const supabase = getSupabaseClient();
      const { data, error: queryError } = await supabase
        .from("support_tickets")
        .select("id,ticket_number,category,subject,status,priority,created_at,updated_at,last_message_at,student:profiles!support_tickets_student_profile_id_fkey(full_name,email)")
        .order("last_message_at", { ascending: false });
      if (queryError) throw queryError;
      setTickets((data ?? []) as unknown as Ticket[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Support requests could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadTickets(); }, [loadTickets]);

  const openTicket = async (ticket: Ticket) => {
    setSelected(ticket); setDetailLoading(true); setError(""); setMessages([]);
    try {
      const { data, error: queryError } = await getSupabaseClient()
        .from("support_ticket_messages")
        .select("id,ticket_id,sender_profile_id,message,created_at,sender:profiles!support_ticket_messages_sender_profile_id_fkey(full_name,role)")
        .eq("ticket_id", ticket.id)
        .order("created_at", { ascending: true });
      if (queryError) throw queryError;
      setMessages((data ?? []) as unknown as TicketMessage[]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The conversation could not be loaded.");
    } finally { setDetailLoading(false); }
  };

  const createTicket = async () => {
    if (saving) return;
    if (subject.trim().length < 4 || !message.trim()) { setError("Enter a subject and describe the issue before submitting."); return; }
    setSaving(true); setError("");
    try {
      const supabase = getSupabaseClient();
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Your session has expired. Please sign in again.");
      const { data: profile, error: profileError } = await supabase.from("profiles").select("organisation_id").eq("id", user.id).single();
      if (profileError) throw profileError;
      if (!profile?.organisation_id) throw new Error("Your account is not linked to an institution.");
      const { data: ticket, error: insertError } = await supabase.from("support_tickets")
        .insert({ organisation_id: profile.organisation_id, student_profile_id: user.id, category, subject: subject.trim() })
        .select("id,ticket_number,category,subject,status,priority,created_at,updated_at,last_message_at")
        .single();
      if (insertError) throw insertError;
      const { error: messageError } = await supabase.from("support_ticket_messages")
        .insert({ ticket_id: ticket.id, sender_profile_id: user.id, message: message.trim() });
      if (messageError) throw messageError;
      setSubject(""); setMessage(""); setCategory("Other"); setComposeOpen(false);
      notify("Your support request has been submitted.");
      await loadTickets();
      await openTicket(ticket as Ticket);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your support request could not be submitted.");
    } finally { setSaving(false); }
  };

  const sendReply = async () => {
    if (!selected || !reply.trim() || saving) return;
    setSaving(true); setError("");
    try {
      const { data: { user }, error: authError } = await getSupabaseClient().auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Your session has expired. Please sign in again.");
      const { error: insertError } = await getSupabaseClient().from("support_ticket_messages")
        .insert({ ticket_id: selected.id, sender_profile_id: user.id, message: reply.trim() });
      if (insertError) throw insertError;
      setReply("");
      notify("Your reply has been added.");
      await openTicket(selected);
      await loadTickets();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your reply could not be sent.");
    } finally { setSaving(false); }
  };

  const updateStatus = async (status: TicketStatus) => {
    if (!selected || isStudent || saving) return;
    setSaving(true); setError("");
    try {
      const { error: updateError } = await getSupabaseClient().from("support_tickets")
        .update({ status, updated_at: new Date().toISOString() }).eq("id", selected.id);
      if (updateError) throw updateError;
      const updated = { ...selected, status };
      setSelected(updated);
      setTickets(current => current.map(ticket => ticket.id === selected.id ? updated : ticket));
      notify(`Request status changed to ${statusLabel[status]}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request status could not be updated.");
    } finally { setSaving(false); }
  };

  const visibleTickets = useMemo(() => tickets.filter(ticket =>
    (filter === "All" || statusLabel[ticket.status] === filter) &&
    [ticket.ticket_number, ticket.subject, ticket.category, ticket.student?.full_name ?? "", ticket.student?.email ?? ""].join(" ").toLowerCase().includes(search.toLowerCase())
  ), [tickets, filter, search]);
  const counts = { open: tickets.filter(t => t.status === "submitted" || t.status === "under_review").length, review: tickets.filter(t => t.status === "under_review").length, resolved: tickets.filter(t => t.status === "resolved" || t.status === "closed").length };

  return <div className="support-page">
    <div className="hero-row">
      <div><span className="page-title">{isStudent ? "My Support Requests" : "Support Inbox"}</span><span className="page-subtitle">{isStudent ? "Send a complaint or request help, then follow replies and progress here." : "Review student requests, reply to conversations and update their status."}</span></div>
      {isStudent && <Action icon="plus" onClick={() => { setComposeOpen(true); setError(""); }}>New request</Action>}
      {!isStudent && <Action variant="secondary" icon="clock" onClick={() => void loadTickets()}>Refresh</Action>}
    </div>
    {!isStudent && <div className="kpi-grid">
      <div className="card" style={{padding:16}}><span className="page-subtitle">Open requests</span><strong style={{display:"block",fontSize:28,marginTop:6}}>{counts.open}</strong></div>
      <div className="card" style={{padding:16}}><span className="page-subtitle">Under review</span><strong style={{display:"block",fontSize:28,marginTop:6}}>{counts.review}</strong></div>
      <div className="card" style={{padding:16}}><span className="page-subtitle">Resolved / closed</span><strong style={{display:"block",fontSize:28,marginTop:6}}>{counts.resolved}</strong></div>
    </div>}
    {error && <div className="form-message error" role="alert"><Icon name="alert" size={15}/>{error}</div>}
    <div className="support-layout" style={{display:"grid",gridTemplateColumns:"minmax(280px, .9fr) minmax(0,1.3fr)",gap:16,alignItems:"start"}}>
      <section className="card" style={{padding:16,minWidth:0}}>
        <SectionTitle title={isStudent ? "Your requests" : "Student requests"} subtitle={`${tickets.length} request(s) in this inbox`}/>
        <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 145px",gap:8,margin:"14px 0"}}>
          <input className="field__control" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search requests…"/>
          <select className="field__control" value={filter} onChange={e=>setFilter(e.target.value)}>
            {["All","Submitted","Under review","Resolved","Closed"].map(value=><option key={value}>{value}</option>)}
          </select>
        </div>
        {loading ? <StateBlock icon="clock" title="Loading requests" detail="Retrieving your institution support records."/> :
          visibleTickets.length === 0 ? <StateBlock icon="mail" title="No support requests" detail={isStudent ? "When you submit a request, its reference and replies will appear here." : "Student support requests will appear here when submitted."}/> :
          <div style={{display:"grid",gap:8}}>
            {visibleTickets.map(ticket=><button type="button" key={ticket.id} onClick={()=>void openTicket(ticket)} style={{textAlign:"left",padding:13,borderRadius:12,border:selected?.id===ticket.id?"1px solid var(--accent, #2563eb)":"1px solid var(--border, #e5e7eb)",background:selected?.id===ticket.id?"var(--surface-muted, rgba(37,99,235,.06))":"transparent",color:"inherit",cursor:"pointer",width:"100%"}}>
              <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><strong style={{fontSize:13}}>{ticket.ticket_number}</strong><Badge tone={statusTone(ticket.status)}>{statusLabel[ticket.status]}</Badge></div>
              <strong style={{display:"block",marginTop:7,fontSize:14}}>{ticket.subject}</strong>
              <span style={{display:"block",fontSize:12,opacity:.7,marginTop:4}}>{ticket.category}{!isStudent && ticket.student?.full_name ? ` · ${ticket.student.full_name}` : ""}</span>
              <span style={{display:"block",fontSize:11,opacity:.6,marginTop:6}}>{dateLabel(ticket.last_message_at)}</span>
            </button>)}
          </div>}
      </section>
      <section className="card" style={{padding:18,minWidth:0,minHeight:320}}>
        {!selected ? <StateBlock icon="message" title="Select a request" detail="Choose a request from the list to view its conversation and take action."/> :
          <>
            <div style={{display:"flex",justifyContent:"space-between",gap:12,flexWrap:"wrap",alignItems:"start"}}>
              <div><span style={{fontSize:12,opacity:.65}}>{selected.ticket_number} · {selected.category}</span><h2 style={{fontSize:20,margin:"6px 0"}}>{selected.subject}</h2>{!isStudent && selected.student && <span style={{fontSize:13,opacity:.7}}>{selected.student.full_name} · {selected.student.email}</span>}<div style={{marginTop:8}}><Badge tone={statusTone(selected.status)}>{statusLabel[selected.status]}</Badge></div></div>
              {!isStudent && <label className="field" style={{minWidth:150}}><span className="field__label">Request status</span><select className="field__control" value={selected.status} disabled={saving} onChange={e=>void updateStatus(e.target.value as TicketStatus)}>{(["submitted","under_review","resolved","closed"] as TicketStatus[]).map(value=><option key={value} value={value}>{statusLabel[value]}</option>)}</select></label>}
            </div>
            <div style={{borderTop:"1px solid var(--border, #e5e7eb)",margin:"16px 0"}}/>
            <div style={{display:"grid",gap:12,maxHeight:420,overflowY:"auto",paddingRight:3}}>
              {detailLoading ? <StateBlock icon="clock" title="Loading conversation" detail="Retrieving messages for this request."/> :
                messages.map(item=>{const own = item.sender_profile_id === selected.student?.id; return <div key={item.id} style={{padding:12,borderRadius:12,background:own?"var(--surface-muted, rgba(100,116,139,.08))":"var(--surface, rgba(37,99,235,.07))",border:"1px solid var(--border, #e5e7eb)"}}>
                  <div style={{display:"flex",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><strong style={{fontSize:12}}>{item.sender?.full_name || (own ? "Student" : "Institution support")}</strong><span style={{fontSize:11,opacity:.65}}>{dateLabel(item.created_at)}</span></div>
                  <p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",margin:"8px 0 0",fontSize:14,lineHeight:1.55}}>{item.message}</p>
                </div>;})}
              {!detailLoading && messages.length===0 && <StateBlock icon="message" title="No messages yet" detail="The conversation will appear here."/>}
            </div>
            {selected.status !== "closed" && <div style={{marginTop:16,borderTop:"1px solid var(--border, #e5e7eb)",paddingTop:14}}>
              <label className="field"><span className="field__label">{isStudent ? "Add a message" : "Reply to student"}</span><textarea className="field__control" rows={3} maxLength={10000} value={reply} onChange={e=>setReply(e.target.value)} placeholder={isStudent?"Add more information or respond to the support team…":"Write a helpful response to the student…"} style={{resize:"vertical",minHeight:90}}/></label>
              <div style={{display:"flex",justifyContent:"flex-end",marginTop:10}}><Action icon="send" disabled={saving||!reply.trim()} onClick={()=>void sendReply()}>{saving?"Sending…":"Send reply"}</Action></div>
            </div>}
            {selected.status === "closed" && <p style={{fontSize:13,opacity:.7}}>This request is closed. Replies are no longer accepted.</p>}
          </>}
      </section>
    </div>
    {composeOpen && <div className="modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setComposeOpen(false);}}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="support-new-title">
        <div className="modal__head"><div><span className="section-title__main" id="support-new-title">Submit a support request</span><span>Our institution team will review your message.</span></div><button className="icon-action" type="button" onClick={()=>setComposeOpen(false)} aria-label="Close"><Icon name="close"/></button></div>
        <div style={{display:"grid",gap:14,padding:"16px 0"}}>
          <label className="field"><span className="field__label">Category</span><select className="field__control" value={category} onChange={e=>setCategory(e.target.value)}>{categories.map(value=><option key={value}>{value}</option>)}</select></label>
          <label className="field"><span className="field__label">Subject</span><input className="field__control" maxLength={160} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="Briefly describe what you need help with"/></label>
          <label className="field"><span className="field__label">Description</span><textarea className="field__control" rows={6} maxLength={10000} value={message} onChange={e=>setMessage(e.target.value)} placeholder="Explain the issue and include any details that can help us resolve it." style={{resize:"vertical",minHeight:130}}/></label>
        </div>
        <div className="modal__actions"><Action variant="secondary" onClick={()=>setComposeOpen(false)}>Cancel</Action><Action icon="send" disabled={saving||subject.trim().length<4||!message.trim()} onClick={()=>void createTicket()}>{saving?"Submitting…":"Submit request"}</Action></div>
      </div>
    </div>}
    <div className="security-note" style={{marginTop:16}}><Icon name="shield"/><div><strong>Private institution support</strong><span>{isStudent ? "Only you and authorised Admin/Super Admin staff at your institution can view this conversation." : "This inbox is restricted to authorised Admin and Super Admin staff in your institution."}</span></div></div>
    <style>{`@media(max-width:760px){.support-layout{grid-template-columns:minmax(0,1fr)!important}.support-page .kpi-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.support-page .kpi-grid .card{padding:10px!important}.support-page .kpi-grid strong{font-size:22px!important}}@media(max-width:420px){.support-page .kpi-grid{grid-template-columns:1fr}}`}</style>
  </div>;
}
