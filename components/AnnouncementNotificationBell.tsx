import { useEffect, useMemo, useState } from "react";
import { Icon } from "./ui";
import { listMyAnnouncementInbox, type AnnouncementInboxItem } from "../src/services/announcementService";

type Props = { navigate: (page: string) => void };

function formatTime(value: string) {
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export default function AnnouncementNotificationBell({ navigate }: Props) {
  const [items, setItems] = useState<AnnouncementInboxItem[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const unreadCount = useMemo(() => items.filter(item => !item.read_at).length, [items]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        const records = await listMyAnnouncementInbox();
        if (active) { setItems(records); setError(""); }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Announcements could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const refreshAfterRead = () => { void load(); };
    window.addEventListener("ntrack:announcements-read", refreshAfterRead);
    const interval = window.setInterval(() => { void load(); }, 30000);
    return () => { active = false; window.clearInterval(interval); window.removeEventListener("ntrack:announcements-read", refreshAfterRead); };
  }, []);

  return <div className="notification-center">
    <button className={`icon-action notification-bell ${open ? "is-open" : ""}`} type="button"
      onClick={() => setOpen(value => !value)}
      aria-label={unreadCount ? `${unreadCount} unread announcements` : "Open announcements"}
      aria-expanded={open}>
      <Icon name="bell"/>
      {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
    </button>
    {open && <div className="notification-popover" role="dialog" aria-label="Your announcements">
      <div className="notification-popover-head">
        <div><strong>Announcements</strong><span>{unreadCount ? `${unreadCount} unread messages` : "You're all caught up"}</span></div>
        <button type="button" onClick={() => { setOpen(false); navigate("Notifications"); }}>View all</button>
      </div>
      {error && <div className="notification-inline-error">{error}</div>}
      <div className="notification-popover-list">
        {loading && items.length === 0 ? <div className="notification-empty">Loading announcements…</div> :
          items.length === 0 ? <div className="notification-empty"><Icon name="mail" size={22}/><strong>No announcements yet</strong><span>Messages from your academy will appear here.</span></div> :
          items.slice(0, 8).map(item => <button type="button" className={`notification-popover-item ${item.read_at ? "is-read" : "is-unread"}`} key={item.recipient_id}
            onClick={() => { setOpen(false); navigate("Notifications"); }}>
            <span className="notification-priority-dot priority-info"/>
            <span className="notification-popover-copy"><strong>{item.subject}</strong><span>{item.body.replace(/\s+/g, " ").slice(0, 115)}{item.body.length > 115 ? "…" : ""}</span><small>From {item.sender_name} · {formatTime(item.created_at)}</small></span>
            {!item.read_at && <span className="notification-unread-dot"/>}
          </button>)}
      </div>
      <div className="notification-popover-foot"><button type="button" onClick={() => { setOpen(false); navigate("Notifications"); }}>Open notification centre <Icon name="arrow" size={13}/></button></div>
    </div>}
  </div>;
}
