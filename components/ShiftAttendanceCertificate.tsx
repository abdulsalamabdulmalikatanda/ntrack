import React from "react";

type Props = {
  studentName: string;
  awardTitle: string;
  rank: 1 | 2;
  issuedDate: string;
  sample?: boolean;
};

export default function ShiftAttendanceCertificate({studentName,awardTitle,rank,issuedDate,sample=false}:Props) {
  const recognition = rank === 1
    ? "In recognition of exceptional attendance, outstanding punctuality and consistent dedication throughout the award period."
    : "In recognition of excellent attendance, commendable punctuality and commitment throughout the award period.";

  return <article className="shift-certificate">
    <div className="shift-certificate__accent shift-certificate__accent--top" aria-hidden="true"/>
    <header className="shift-certificate__brand">
      <img src="/ntells-logo.svg" alt="nTells" />
      <span>Presented by NTrack</span>
    </header>
    <div className="shift-certificate__rule"><i/></div>
    <p className="shift-certificate__eyebrow">CERTIFICATE OF RECOGNITION</p>
    <h1>{awardTitle}</h1>
    <div className="shift-certificate__name-block">
      <p className="shift-certificate__presented">This certificate is proudly presented to</p>
      <div className="shift-certificate__recipient">{sample ? <span aria-hidden="true">&nbsp;</span> : studentName}</div>
    </div>
    <p className="shift-certificate__recognition">{recognition}</p>
    <footer className="shift-certificate__footer">
      <div className="shift-certificate__signature"><span/><strong>Instructor</strong></div>
      <div className="shift-certificate__issue"><small>ISSUE DATE</small><strong>{issuedDate}</strong></div>
      <div className="shift-certificate__signature"><span/><strong>Director</strong></div>
    </footer>
    {sample && <span className="shift-certificate__sample">DESIGN PREVIEW · NOT AN ISSUED CERTIFICATE</span>}
    <div className="shift-certificate__accent shift-certificate__accent--bottom" aria-hidden="true"/>
  </article>;
}
