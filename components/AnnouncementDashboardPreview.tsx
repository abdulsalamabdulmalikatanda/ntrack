import { useEffect, useState } from "react";
import { Icon } from "./ui";
import { listMyAnnouncementInbox, type AnnouncementInboxItem } from "../src/services/announcementService";

export default function AnnouncementDashboardPreview({ navigate }: { navigate: (page: string) => void }) {
  const [items, setItems] = useState<AnnouncementInboxItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void listMyAnnouncementInbox().then(records => {
      if (active) setItems(records.slice(0, 2));
    }).catch(() => {
      if (active) setItems([]);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const unread = items.filter(item => !item.read_at).length;
  return <section className="card announcement-preview-card">
    <div className="announcement-preview-heading">
      <div><span className="announcement-preview-icon"><Icon name="mail" size={17}/></span><div><strong>Announcements</strong><span>Important messages from your academy</span></div></div>
      <button type="button" onClick={() => navigate("Notifications")}>View all <Icon name="arrow" size={13}/></button>
    </div>
    {loading ? <div className="announcement-preview-empty">Checking your inbox…</div> :
      items.length === 0 ? <div className="announcement-preview-empty">No announcements yet. New institutional messages will appear here.</div> :
      <div className="announcement-preview-list">{items.map(item => <button type="button" className="announcement-preview-item" key={item.recipient_id} onClick={() => navigate("Notifications")}>
        <span className={`announcement-preview-status ${item.read_at ? "is-read" : "is-unread"}`}/>
        <span className="announcement-preview-copy"><strong>{item.subject}</strong><span>{item.body.replace(/\s+/g, " ").slice(0, 150)}{item.body.length > 150 ? "…" : ""}</span><small>{item.read_at ? "Read" : "Unread"} · {new Date(item.created_at).toLocaleDateString("en-NG", { dateStyle: "medium" })}</small></span>
        <Icon name="chevron-right" size={16}/>
      </button>)}</div>}
    {unread > 0 && <div className="announcement-preview-unread">{unread} unread announcement{unread === 1 ? "" : "s"}</div>}
  </section>;
}
