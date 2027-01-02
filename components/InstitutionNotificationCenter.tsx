import { useEffect, useMemo, useState } from "react";
import { Icon } from "./ui";
import {
  dismissInstitutionNotificationPopup,
  listMyInstitutionNotifications,
  markAllInstitutionNotificationsRead,
  markInstitutionNotificationRead,
  type InstitutionNotification,
} from "../src/services/notificationService";

type Props = { enabled: boolean; navigate: (page: string) => void };

function destinationFor(item: InstitutionNotification): string {
  if (item.category === "Applications") return "Student Approvals";
  if (item.category === "Security") return "Device Management";
  if (item.category === "Academic operations") return "Class Sessions";
  if (item.category === "Awards") return "Awards & Certificates";
  if (item.category === "Accounts") {
    if (item.title.toLowerCase().includes("student")) return "Students";
    if (item.title.toLowerCase().includes("instructor")) return "Instructors";
    return "Admin Management";
  }
  return "Audit Logs";
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" });
}

export default function InstitutionNotificationCenter({ enabled, navigate }: Props) {
  const [items, setItems] = useState<InstitutionNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [popup, setPopup] = useState<InstitutionNotification | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const unreadCount = useMemo(() => items.filter(item => !item.read_at).length, [items]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setPopup(null);
      setOpen(false);
      return;
    }
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        const records = await listMyInstitutionNotifications();
        if (!active) return;
        setItems(records);
        setError("");
        setPopup(current => current ?? records.find(item =>
          !item.read_at && !item.popup_dismissed_at && item.priority !== "info"
        ) ?? null);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Notifications could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    const interval = window.setInterval(() => { void load(); }, 20000);
    return () => { active = false; window.clearInterval(interval); };
  }, [enabled]);

  const openNotification = async (item: InstitutionNotification) => {
    try {
      if (!item.read_at) await markInstitutionNotificationRead(item.id);
      setItems(current => current.map(record => record.id === item.id
        ? { ...record, read_at: record.read_at ?? new Date().toISOString(), popup_dismissed_at: record.popup_dismissed_at ?? new Date().toISOString() }
        : record));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to update notification status.");
      return;
    }
    setPopup(null);
    setOpen(false);
    navigate(destinationFor(item));
  };

  const dismissPopup = async () => {
    if (!popup) return;
    const id = popup.id;
    setPopup(null);
    setItems(current => current.map(item => item.id === id ? { ...item, popup_dismissed_at: new Date().toISOString() } : item));
    try { await dismissInstitutionNotificationPopup(id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to dismiss this alert."); }
  };

  const markAllRead = async () => {
    try {
      await markAllInstitutionNotificationsRead();
      const now = new Date().toISOString();
      setItems(current => current.map(item => ({ ...item, read_at: item.read_at ?? now, popup_dismissed_at: item.popup_dismissed_at ?? now })));
      setPopup(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to mark notifications as read.");
    }
  };

  if (!enabled) return <button className="icon-action" type="button" onClick={() => navigate("Notifications")} aria-label="Open notifications"><Icon name="bell"/></button>;

  return <>
    <div className="notification-center">
      <button className={`icon-action notification-bell ${open ? "is-open" : ""}`} type="button"
        onClick={() => setOpen(value => !value)} aria-label={unreadCount ? `${unreadCount} unread notifications` : "Open notifications"}
        aria-expanded={open}>
        <Icon name="bell"/>
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && <div className="notification-popover" role="dialog" aria-label="Institution notifications">
        <div className="notification-popover-head">
          <div><strong>Notifications</strong><span>{unreadCount ? `${unreadCount} unread updates` : "You're all caught up"}</span></div>
          {unreadCount > 0 && <button type="button" onClick={() => void markAllRead()}>Mark all read</button>}
        </div>
        {error && <div className="notification-inline-error">{error}</div>}
        <div className="notification-popover-list">
          {loading && items.length === 0 ? <div className="notification-empty">Loading updates…</div> :
            items.length === 0 ? <div className="notification-empty"><Icon name="bell" size={22}/><strong>No notifications yet</strong><span>Important institutional updates will appear here.</span></div> :
            items.map(item => <button type="button" className={`notification-popover-item ${item.read_at ? "is-read" : "is-unread"}`} key={item.id} onClick={() => void openNotification(item)}>
              <span className={`notification-priority-dot priority-${item.priority}`}/>
              <span className="notification-popover-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{item.category} · {formatTime(item.created_at)}</small></span>
              {!item.read_at && <span className="notification-unread-dot"/>}
            </button>)}
        </div>
        <div className="notification-popover-foot"><button type="button" onClick={() => { setOpen(false); navigate("Audit Logs"); }}>View full audit history <Icon name="arrow" size={13}/></button></div>
      </div>}
    </div>
    {popup && <section className={`institution-notification-banner priority-${popup.priority}`} role="status" aria-live="polite" aria-labelledby="institution-alert-title">
      <span className="institution-notification-banner-icon"><Icon name="bell" size={19}/></span>
      <div className="institution-notification-banner-copy">
        <span className="institution-notification-banner-eyebrow">{popup.category} · {popup.priority === "critical" ? "Critical alert" : popup.priority === "warning" ? "Attention required" : "Institutional update"}</span>
        <strong id="institution-alert-title">{popup.title}</strong>
        <span>{popup.message}</span>
        <small>{formatTime(popup.created_at)}</small>
      </div>
      <div className="institution-notification-banner-actions">
        <button type="button" className="notification-alert-secondary" onClick={() => void dismissPopup()}>Dismiss</button>
        <button type="button" className="notification-alert-primary" onClick={() => void openNotification(popup)}>View details <Icon name="arrow" size={14}/></button>
      </div>
    </section>}
  </>;
}
