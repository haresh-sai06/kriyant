"use client";

import React from "react";
import Link from "next/link";
import { browserSessionStorage } from "@/lib/spatial/preview";
import {
  buildSafeClassicRecoveryUrl,
  clearSpatialPreviewKeys,
  sanitizeNativeError,
} from "@/lib/spatial/workspaceSurfaces";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const safeErr = sanitizeNativeError(error.message, error.digest);

  function handleReturnClassic() {
    clearSpatialPreviewKeys(browserSessionStorage());
    if (typeof window !== "undefined") {
      window.location.assign(buildSafeClassicRecoveryUrl("/"));
    }
  }

  return (
    <div className="ent-page">
      <div className="ent-card" role="alert">
        <div className="ent-kicker">RUNTIME RECOVERY</div>
        <h1 className="ent-h1 ent-mt-sm">This view encountered an unexpected error</h1>
        <p className="ent-muted ent-mt-sm">{safeErr.message}</p>
        {safeErr.traceId && (
          <div className="ent-xs ent-mono ent-muted ent-mt-sm">Reference: {safeErr.traceId}</div>
        )}
        <div className="ent-row ent-mt-md">
          <button type="button" className="ent-btn primary" onClick={reset}>
            Retry View
          </button>
          <button type="button" className="ent-btn" onClick={handleReturnClassic}>
            Return to Classic View
          </button>
          <Link href="/" className="ent-btn">
            Return to Command Center
          </Link>
        </div>
      </div>
    </div>
  );
}
