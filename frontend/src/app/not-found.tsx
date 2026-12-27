import React from "react";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="ent-page">
      <div className="ent-card ent-empty-pad">
        <div className="ent-kicker">404 · ROUTE NOT FOUND</div>
        <h1 className="ent-h1 ent-mt-sm">This workspace view does not exist</h1>
        <p className="ent-muted ent-mt-sm">
          The link may be outdated or point to an asset outside your active organisation.
        </p>
        <div className="ent-row ent-center ent-mt-md">
          <Link href="/?spatial=0" className="ent-btn primary">
            Return to Classic Command Center
          </Link>
          <Link href="/organisation" className="ent-btn">
            Open Organisation & Setup
          </Link>
        </div>
      </div>
    </div>
  );
}
