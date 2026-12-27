"use client";

import React from "react";
import Link from "next/link";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="ent-page">
      <div className="ent-card" role="alert">
        <div className="ent-kicker">RUNTIME RECOVERY</div>
        <h1 className="ent-h1 ent-mt-sm">This view encountered an unexpected error</h1>
        <p className="ent-muted ent-mt-sm">
          {error.message || "The interface could not complete rendering. Your plant data remains safe."}
        </p>
        {error.digest && (
          <div className="ent-xs ent-mono ent-muted ent-mt-sm">Reference: {error.digest}</div>
        )}
        <div className="ent-row ent-mt-md">
          <button type="button" className="ent-btn primary" onClick={reset}>
            Retry View
          </button>
          <Link href="/" className="ent-btn">
            Return to Command Center
          </Link>
        </div>
      </div>
    </div>
  );
}
