import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, SelectControl, StateBlock } from "../components/ui";
import {
  generateMissingDigitalIdRequests,
  getMyDigitalIdCard,
  listDigitalIdCards,
  requestMyDigitalIdCard,
  reviewDigitalIdCard,
  type DigitalIdCard,
  type DigitalIdStatus,
} from "../src/services/digitalIdService";

type Props = { mode: "management" | "self"; role?: "Student" | "Instructor" };

const statusLabel: Record<DigitalIdStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

function displayDate(value: string) {
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export default function DigitalIdManagementPage({ mode, role }: Props) {
  const [cards, setCards] = useState<DigitalIdCard[]>([]);
  const [myCard, setMyCard] = useState<DigitalIdCard | null>(null);
  const [filter, setFilter] = useState("Pending");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (mode === "management") {
        setCards(await listDigitalIdCards());
      } else {
        setMyCard(await getMyDigitalIdCard());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load digital ID records.");
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => { void refresh(); }, [refresh]);

  const visible = useMemo(
    () => cards.filter((card) => filter === "All" || card.status === filter.toLowerCase()),
    [cards, filter],
  );

  const generateExistingRequests = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const created = await generateMissingDigitalIdRequests();
      setMessage(created > 0
        ? `Created ${created} pending ID request${created === 1 ? "" : "s"} for eligible existing students and instructors.`
        : "No eligible existing students or instructors are missing ID requests.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to generate existing ID requests.");
    } finally {
      setBusy(false);
    }
  };

  const requestCard = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setMyCard(await requestMyDigitalIdCard());
      setMessage("Your digital ID request has been submitted for review.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit your ID request.");
    } finally {
      setBusy(false);
    }
  };

  const decide = async (card: DigitalIdCard, decision: "approved" | "rejected") => {
    let reason: string | undefined;
    if (decision === "rejected") {
      const entered = window.prompt("Enter a clear reason for rejecting this ID request (10–500 characters):");
      if (!entered?.trim()) return;
      if (entered.trim().length < 10 || entered.trim().length > 500) {
        setError("The rejection reason must be between 10 and 500 characters.");
        return;
      }
      reason = entered.trim();
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await reviewDigitalIdCard(card.id, decision, reason);
      setMessage(decision === "approved" ? "ID card approved." : "ID request rejected. The applicant can correct the details and resubmit.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to review this ID request.");
    } finally {
      setBusy(false);
    }
  };

  if (mode === "self") {
    return <div className="id-approvals-page">
      <div className="hero-row"><div><span className="page-title">My Digital ID</span><span className="page-subtitle">Your official N-Tels identity card and request status.</span></div></div>
      {loading ? <div className="card"><StateBlock icon="clock" title="Loading your ID" detail="Retrieving your secure identity record."/></div>
        : error ? <div className="card"><StateBlock icon="alert" title="Could not load your ID" detail={error}/><Action variant="secondary" onClick={() => void refresh()}>Try again</Action></div>
        : !myCard ? <div className="card"><StateBlock icon="id" title="No digital ID request yet" detail="Submit a request to have your identity card prepared and reviewed by your institution."/><Action icon="id" disabled={busy} onClick={() => void requestCard()}>{busy ? "Submitting…" : "Request digital ID"}</Action></div>
        : <section className="card id-review-panel">
          <div className="id-review-panel__heading"><div><span className="page-title">N-Tels identity card</span><span className="page-subtitle">NTrack is the platform; N-Tels is the issuing institution.</span></div><Badge tone={myCard.status === "approved" ? "success" : myCard.status === "rejected" ? "danger" : "warning"}>{statusLabel[myCard.status]}</Badge></div>
          <div className="id-review-card id-review-card--front">
            <div className="id-review-card__brand"><span>N-Tels</span><span>OFFICIAL IDENTITY CARD</span></div>
            <div className="id-review-card__person">
              {myCard.profile?.avatar_url ? <img className="id-review-card__photo" src={myCard.profile.avatar_url} alt="Profile"/> : <div className="id-review-card__photo id-review-card__initials">{(myCard.profile?.full_name ?? "User").split(/\\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</div>}
              <div className="id-review-card__details"><strong>{myCard.profile?.full_name ?? "Your name"}</strong><span>{role ?? myCard.person_role}</span><small>{myCard.id_number}</small><small>{myCard.profile?.department ?? "OnTels Academy"}</small></div>
            </div>
            <div className="id-review-card__footer">ISSUED BY <b>N-Tels</b></div>
          </div>
          <div className="id-review-details"><div><span>Request submitted</span><strong>{displayDate(myCard.requested_at)}</strong></div><div><span>Card status</span><strong>{statusLabel[myCard.status]}</strong></div></div>
          {myCard.rejection_reason && <div className="id-approval-reason"><strong>Review feedback</strong><span>{myCard.rejection_reason}</span><Action disabled={busy} onClick={() => void requestCard()}>Resubmit request</Action></div>}
          {myCard.status === "approved" && <p className="poster-demo-note">Your ID is approved. The official download and secure QR presentation will be enabled in the next card-rendering step.</p>}
        </section>}
      {message && <div className="form-message success"><Icon name="check" size={17}/>{message}</div>}
      {error && <div className="form-message error">{error}</div>}
    </div>;
  }

  return <div className="id-approvals-page">
    <div className="hero-row"><div><span className="page-title">Digital ID management</span><span className="page-subtitle">Review student and instructor identity card requests for your authorised institution scope.</span></div><div className="hero-row__actions"><Badge tone="warning">{cards.filter(card => card.status === "pending").length} pending</Badge><Action icon="users" disabled={busy || loading} onClick={() => void generateExistingRequests()}>Generate existing ID requests</Action><Action variant="secondary" icon="wifi" disabled={busy} onClick={() => void refresh()}>Refresh</Action></div></div>
    <div className="status-banner"><Icon name="shield"/><div><strong>Institutional ID approval</strong><span>Admin reviews requests within their organisation. Super Admin has institution-wide oversight. Decisions are recorded in the review history.</span></div></div>
    {error && <div className="form-message error">{error}</div>}
    {message && <div className="form-message success"><Icon name="check" size={17}/>{message}</div>}
    <div className="toolbar card"><SelectControl label="Request status" options={["Pending","Approved","Rejected","All"]} value={filter} onChange={setFilter}/></div>
    {loading ? <div className="card"><StateBlock icon="clock" title="Loading ID requests" detail="Retrieving records from the institution database."/></div>
      : visible.length === 0 ? <div className="card"><StateBlock icon="id" title="No ID requests found" detail={filter === "Pending" ? "There are no pending ID requests in your authorised scope." : "Try another status filter or refresh the list."}/></div>
      : <div className="approval-list">{visible.map(card => <section className="card approval-card" key={card.id}>
        <div className="approval-card__main">
          {card.profile?.avatar_url ? <img className="avatar" src={card.profile.avatar_url} alt=""/> : <div className="avatar avatar--blue">{(card.profile?.full_name ?? "U").split(/\\s+/).slice(0,2).map(part => part[0]).join("").toUpperCase()}</div>}
          <div className="approval-card__identity"><strong>{card.profile?.full_name ?? "Profile name unavailable"}</strong><span>{card.person_role === "student" ? "Student" : "Instructor"} · {card.profile?.department ?? "Department not set"}</span><small>{card.id_number} · Submitted {displayDate(card.requested_at)}</small><small>{card.profile?.email ?? ""}</small></div>
          <Badge tone={card.status === "approved" ? "success" : card.status === "rejected" ? "danger" : "warning"}>{statusLabel[card.status]}</Badge>
        </div>
        {card.rejection_reason && <div className="id-approval-reason"><strong>Previous review feedback</strong><span>{card.rejection_reason}</span></div>}
        {card.status === "pending" && <div className="approval-card__actions"><Action variant="secondary" disabled={busy} onClick={() => void decide(card, "rejected")}>Reject request</Action><Action icon="check" disabled={busy} onClick={() => void decide(card, "approved")}>Approve ID</Action></div>}
      </section>)}</div>}
    <p className="poster-demo-note">Only approved ID cards will be eligible for official download. Admin and Super Admin accounts are not issued digital ID cards.</p>
  </div>;
}
