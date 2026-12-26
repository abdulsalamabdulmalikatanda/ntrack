import { useCallback, useEffect, useMemo, useState } from "react";
import { Action, Badge, Icon, SelectControl, StateBlock } from "../components/ui";
import {
  generateMissingDigitalIdRequests,
  getMyDigitalIdCard,
  getMyStudentIdQrSvg,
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
  const [side, setSide] = useState<"front" | "back">("front");
  const [qrSvg, setQrSvg] = useState("");
  const [qrError, setQrError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      if (mode === "management") {
        setCards(await listDigitalIdCards());
      } else {
        const card = await getMyDigitalIdCard();
        setMyCard(card);
        setQrSvg("");
        setQrError("");
        if (card?.status === "approved" && card.person_role === "student") {
          try {
            setQrSvg(await getMyStudentIdQrSvg());
          } catch (cause) {
            setQrError(cause instanceof Error ? cause.message : "Secure QR is temporarily unavailable.");
          }
        }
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
    const initials = (myCard?.profile?.full_name ?? "User").split(/\\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
    const cardName = myCard?.profile?.full_name ?? "Your name";
    const cardRole = role ?? (myCard?.person_role === "instructor" ? "Instructor" : "Student");
    const cardDepartment = myCard?.profile?.department ?? "nTells";
    const qrCode = qrSvg ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qrSvg) : "";
    const printBothSides = () => {
      if (!myCard || myCard.status !== "approved") return;
      document.body.classList.add("id-print-mode");
      const cleanup = () => document.body.classList.remove("id-print-mode");
      window.addEventListener("afterprint", cleanup, { once: true });
      window.setTimeout(() => window.print(), 250);
      window.setTimeout(cleanup, 120000);
    };
    return <div className="id-approvals-page">
      <div className="hero-row">
        <div><span className="page-title">My Digital ID</span><span className="page-subtitle">Your NTrack digital identity card.</span></div>
        {myCard?.status === "approved" && <div className="hero-actions"><Action icon="download" onClick={printBothSides}>Download ID card</Action></div>}
      </div>
      {loading ? <div className="card"><StateBlock icon="clock" title="Loading your ID" detail="Retrieving your secure identity record."/></div>
        : error ? <div className="card"><StateBlock icon="alert" title="Could not load your ID" detail={error}/><Action variant="secondary" onClick={() => void refresh()}>Try again</Action></div>
        : !myCard ? <div className="card"><StateBlock icon="id" title="No digital ID request yet" detail="Your approved account will be able to request an identity card here."/><Action icon="id" disabled={busy} onClick={() => void requestCard()}>{busy ? "Submitting…" : "Request digital ID"}</Action></div>
        : <section className="card id-review-panel">
          <div className="id-review-panel__heading"><div><span className="page-title">NTrack identity card</span><span className="page-subtitle">Issued by nTells · NTrack identity record</span></div><Badge tone={myCard.status === "approved" ? "success" : myCard.status === "rejected" ? "danger" : "warning"}>{statusLabel[myCard.status]}</Badge></div>
          <div className="id-layout id-layout--two-sided">
            <div className="id-card-preview">
              {myCard.person_role === "student" && <div className="id-side-switch" role="tablist" aria-label="ID card side">
                <button type="button" className={side === "front" ? "active" : ""} onClick={() => setSide("front")}>Front</button>
                <button type="button" className={side === "back" ? "active" : ""} onClick={() => setSide("back")}>Back</button>
              </div>}
              <div className="id-faces">
                <div className={"student-id student-id--light id-face " + (side === "front" ? "id-face--selected" : "id-face--hidden")}>
                  <div className="student-id__top"><img className="id-brand-logo" src="/ntells-logo-id.svg" alt="nTells logo"/><span>OFFICIAL IDENTITY CARD</span></div>
                  <div className="id-front-content">
                    <div className="id-photo">{myCard.profile?.avatar_url ? <img src={myCard.profile.avatar_url} alt={cardName + " profile"}/> : initials}</div>
                    <div className="id-front-name"><small>{cardRole === "Student" ? "STUDENT IDENTITY" : "STAFF IDENTITY"}</small><strong>{cardName}</strong><span>{cardRole}</span></div>
                  </div>
                  <div className="id-front-details"><div><span>{cardRole === "Student" ? "STUDENT ID" : "STAFF ID"}</span><strong>{myCard.id_number}</strong></div><div><span>DEPARTMENT</span><strong>{cardDepartment}</strong></div></div>
                  <div className="student-id__foot"><Icon name="shield" size={16}/><span>Issued by nTells</span></div>
                </div>
                {myCard.person_role === "student" && <div className={"student-id student-id--light id-face " + (side === "back" ? "id-face--selected" : "id-face--hidden")}>
                  <div className="student-id__top"><img className="id-brand-logo" src="/ntells-logo-id.svg" alt="nTells logo"/><span>IDENTITY VERIFICATION</span></div>
                  <div className="id-back-content">{myCard.person_role === "student" ? qrCode ? <img src={qrCode} alt={"Secure student identity QR for " + myCard.id_number}/> : <div className="id-qr-placeholder">{qrError || "Preparing secure identity QR…"}</div> : <div className="id-qr-placeholder">Staff QR verification will be enabled in a later phase.</div>}<div><strong>{myCard.person_role === "student" ? "SCAN TO VERIFY IDENTITY" : "IDENTITY VERIFICATION"}</strong><span>Present this card and its photograph to an authorised nTells staff member.</span><b>{myCard.id_number}</b></div></div>
                  <div className="id-back-footer"><span>Do not share a photograph of this QR code publicly.</span><strong>NTrack</strong></div>
                </div>}
              </div>
              {myCard.person_role === "student" && <div className="id-side-dots"><button type="button" aria-label="Show front of ID" className={side === "front" ? "active" : ""} onClick={() => setSide("front")}/><button type="button" aria-label="Show back of ID" className={side === "back" ? "active" : ""} onClick={() => setSide("back")}/></div>}
            </div>
            <div className="card id-help">
              <div className="id-detail-list">
                <div><span>Full name</span><strong>{cardName}</strong></div>
                <div><span>Role</span><strong>{cardRole}</strong></div>
                <div><span>{cardRole === "Student" ? "Student ID" : "Staff ID"}</span><strong>{myCard.id_number}</strong></div>
                <div><span>Department</span><strong>{cardDepartment}</strong></div>
                <div><span>Request submitted</span><strong>{displayDate(myCard.requested_at)}</strong></div>
                <div><span>Approval status</span><strong>{statusLabel[myCard.status]}</strong></div>
              </div>
              {myCard.status === "pending" && <div className="security-note"><Icon name="clock"/><div><strong>Awaiting approval</strong><span>Your ID card will become downloadable after an authorised administrator approves it.</span></div></div>}
              {myCard.status === "rejected" && <div className="id-approval-reason"><strong>Review feedback</strong><span>{myCard.rejection_reason}</span><Action disabled={busy} onClick={() => void requestCard()}>Resubmit request</Action></div>}
              {myCard.status === "approved" && <div className="security-note"><Icon name="shield"/><div><strong>Approved ID</strong><span>{myCard.person_role === "instructor" ? "Your staff ID is front-only. Staff attendance is recorded separately through location-verified self check-in." : "Use the Front and Back controls to view both sides. Download ID card opens the print dialog; choose Save as PDF if you want a PDF copy."}</span></div></div>}
              {myCard.status === "approved" && myCard.person_role === "student" && <div className="security-note"><Icon name="shield"/><div><strong>Secure QR credential</strong><span>This QR uses a revocable server-issued credential. Staff scanning is being connected to the existing attendance verification workflow. Keep your photo visible so staff can compare it with the person presenting the card.</span></div></div>}
            </div>
          </div>
        </section>}
      {message && <div className="form-message success"><Icon name="check" size={17}/>{message}</div>}
      {error && <div className="form-message error">{error}</div>}
    </div>;
  }

  return <div className="id-approvals-page">
    <div className="hero-row digital-id-management__header"><div><span className="page-title">Digital ID management</span><span className="page-subtitle">Review student and instructor identity card requests for your authorised institution scope.</span></div><div className="digital-id-management__actions"><Badge tone="warning">{cards.filter(card => card.status === "pending").length} pending</Badge><div className="digital-id-management__buttons"><Action icon="users" disabled={busy || loading} onClick={() => void generateExistingRequests()}>Generate existing ID requests</Action><Action variant="secondary" icon="wifi" disabled={busy} onClick={() => void refresh()}>Refresh</Action></div></div></div>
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
