import { useState, type ReactNode } from "react";
import type { IconName } from "../types";

const iconPaths: Record<IconName, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
  person: <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V4H6.5A2.5 2.5 0 0 0 4 6.5z"/><path d="M4 6.5v13"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></>,
  scan: <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M7 12h10"/></>,
  chart: <><path d="M3 3v18h18"/><path d="m7 16 4-5 4 3 5-7"/></>,
  award: <><circle cx="12" cy="8" r="6"/><path d="M8.2 13 7 22l5-3 5 3-1.2-9"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19 15a2 2 0 0 0 .4 2l-2.5 2.5a2 2 0 0 0-2-.4 2 2 0 0 0-1.3 1.8H10A2 2 0 0 0 8.6 19a2 2 0 0 0-2 .4L4 17a2 2 0 0 0 .4-2A2 2 0 0 0 3 13.6V10a2 2 0 0 0 1.4-1.4 2 2 0 0 0-.4-2L6.6 4a2 2 0 0 0 2 .4A2 2 0 0 0 10 3h3.6A2 2 0 0 0 15 4.4a2 2 0 0 0 2-.4l2.5 2.5a2 2 0 0 0-.4 2 2 2 0 0 0 1.8 1.3v3.6A2 2 0 0 0 19 15Z"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>, arrow: <path d="m9 18 6-6-6-6"/>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  check: <path d="m5 12 4 4L19 6"/>, clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  alert: <><path d="M10.3 3.6 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></>,
  trend: <><path d="m3 17 6-6 4 4 8-9"/><path d="M15 6h6v6"/></>, menu: <path d="M4 7h16M4 12h16M4 17h16"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>, download: <><path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M5 21h14"/></>,
  shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></>,
  id: <><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8" cy="11" r="2"/><path d="M5 16c1-2 5-2 6 0M14 10h4M14 14h4"/></>,
  logout: <><path d="M10 17l5-5-5-5M15 12H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/></>,
  wifi: <><path d="M5 12.5a11 11 0 0 1 14 0M8.5 16a6 6 0 0 1 7 0M12 20h.01"/></>,
  mail: <><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></>,
  file: <><path d="M6 2h8l4 4v16H6z"/><path d="M14 2v5h5M9 13h6M9 17h6"/></>,
};

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{iconPaths[name]}</svg>;
}

export function Action({ children, variant = "primary", icon, onClick, compact = false, disabled = false }: { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; icon?: IconName; onClick?: () => void; compact?: boolean; disabled?: boolean }) {
  return <button type="button" disabled={disabled} className={`action action--${variant} ${compact ? "action--compact" : ""} ${disabled ? "is-disabled" : ""}`} onClick={onClick}>{icon && <Icon name={icon} size={17}/>}<span>{children}</span></button>;
}
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`badge badge--${tone}`}><span className="badge__dot"/>{children}</span>;
}
export function toneFor(value: string) {
  if (["Active", "Present", "Approved", "Delivered", "Finalised", "Issued", "Synced", "In progress"].includes(value)) return "success";
  if (["Late", "Pending", "Scheduled", "Invited", "Queued", "Draft"].includes(value)) return "warning";
  if (["Suspended", "Absent", "Failed", "Rejected", "Conflict"].includes(value)) return "danger";
  return "info";
}
export function SectionTitle({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="section-title"><div><span className="section-title__main">{title}</span>{subtitle && <span className="section-title__sub">{subtitle}</span>}</div>{action}</div>;
}
export function Field({ label, value, placeholder, onChange, secret = false, inputType = "text", autoComplete, required = false }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void; secret?: boolean; inputType?: "text" | "email" | "tel"; autoComplete?: string; required?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <label className="field"><span>{label}</span><span style={{ position: "relative", display: "block" }}><input className="field__control" style={secret ? { paddingRight: 76 } : undefined} type={secret && !visible ? "password" : inputType} value={value} placeholder={placeholder} autoComplete={autoComplete} required={required} onChange={(event) => onChange(event.target.value)} />{secret && <button type="button" aria-label={visible ? "Hide password" : "Show password"} aria-pressed={visible} onClick={() => setVisible((current: boolean) => !current)} style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", border: 0, background: "transparent", color: "var(--muted, #667085)", padding: "6px 4px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{visible ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A11.5 11.5 0 0 1 12 5c5 0 8.5 4.5 9.5 7-.4 1.1-1.3 2.4-2.6 3.5"/><path d="M6.2 6.2C4.1 7.5 2.8 9.5 2.5 12c1 2.5 4.5 7 9.5 7 1.3 0 2.5-.3 3.6-.8"/></svg> : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/><circle cx="12" cy="12" r="3"/></svg>}</button>}</span></label>;
}
export function SelectControl({ label, options, value, onChange }: { label?: string; options: string[]; value: string; onChange: (value: string) => void }) {
  return <label className="field">{label && <span>{label}</span>}<select className="select-control" value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>;
}

export function Kpi({ label, value, change, icon, tone }: { label: string; value: string; change: string; icon: IconName; tone: string }) {
  return <div className="card kpi"><div className={`kpi__icon kpi__icon--${tone}`}><Icon name={icon}/></div><div className="kpi__copy"><span className="eyebrow">{label}</span><span className="kpi__value">{value}</span><span className="kpi__change">{change}</span></div><Icon name="arrow" size={18}/></div>;
}

export function Quick({ icon, title, detail, action, onClick }: { icon: IconName; title: string; detail: string; action: string; onClick: () => void }) {
  return <div className="quick-row"><div className="quick-row__icon"><Icon name={icon}/></div><div><strong>{title}</strong><span>{detail}</span></div><Action variant="ghost" compact onClick={onClick}>{action}</Action></div>;
}
export function DataTable({ headers, rows, onRow }: { headers: string[]; rows: string[][]; onRow?: (row: string[]) => void }) {
  return <div className="data-table">
    <div className="data-table__head">{headers.map((h) => <span key={h}>{h}</span>)}</div>
    {rows.map((row,i) => <div className="data-table__row" key={`${row[0]}-${i}`} role={onRow ? "button" : undefined} tabIndex={onRow ? 0 : undefined} onClick={() => onRow?.(row)}>
      {row.map((cell,j) => <span key={j} className={`data-table__cell ${j === 0 ? "strong-cell" : ""}`} data-label={headers[j] || `Column ${j + 1}`}>
        {j === row.length-1 ? <Badge tone={toneFor(cell)}>{cell}</Badge> : cell}
      </span>)}
    </div>)}
  </div>;
}

export function StateBlock({icon,title,detail}:{icon:IconName;title:string;detail:string}) { return <div className="state-block"><Icon name={icon} size={28}/><strong>{title}</strong><span>{detail}</span></div>; }
