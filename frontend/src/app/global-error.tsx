"use client";

import React from "react";
import { browserSessionStorage } from "@/lib/spatial/preview";
import {
  buildSafeClassicRecoveryUrl,
  clearSpatialPreviewKeys,
  sanitizeNativeError,
} from "@/lib/spatial/workspaceSurfaces";

export default function GlobalError({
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
    <html lang="en">
      <body
        style={{
          margin: 0,
          padding: 32,
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "var(--canvas, #f4f6f7)",
          color: "var(--ink, #191d20)",
        }}
      >
        <main
          role="alert"
          style={{
            maxWidth: 560,
            margin: "48px auto",
            padding: 24,
            background: "var(--tile, #ffffff)",
            border: "1px solid var(--line, #d4d8dc)",
            borderRadius: 6,
          }}
        >
          <div style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted, #535e65)" }}>
            Kriyant Enterprise OS
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: "8px 0" }}>Application Shell Fault</h1>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted, #535e65)", margin: 0 }}>
            {safeErr.message}
          </p>
          {safeErr.traceId && (
            <div style={{ fontSize: 11, marginTop: 8, color: "var(--muted, #535e65)" }}>
              Reference: {safeErr.traceId}
            </div>
          )}
          <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                padding: "8px 14px",
                borderRadius: 4,
                border: "1px solid var(--ink, #191d20)",
                background: "var(--ink, #191d20)",
                color: "var(--tile, #ffffff)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Reload Kriyant
            </button>
            <button
              type="button"
              onClick={handleReturnClassic}
              style={{
                padding: "8px 14px",
                borderRadius: 4,
                border: "1px solid var(--line, #cbd5e1)",
                background: "transparent",
                color: "var(--ink, #191d20)",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Return to Classic View
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
