"use client";

import React from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          padding: 24,
          background: "var(--paper, #f6f6f3)",
          color: "var(--ink, #191d20)",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            maxWidth: 520,
            width: "100%",
            border: "1px solid var(--rule, #ccd0ce)",
            background: "var(--tile, #ffffff)",
            padding: 24,
            borderRadius: 6,
          }}
        >
          <div style={{ fontSize: 11, letterSpacing: "0.1em", textTransform: "uppercase", color: "var(--muted, #535e65)" }}>
            Kriyant Enterprise OS
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 600, margin: "8px 0" }}>Application Shell Fault</h1>
          <p style={{ fontSize: 13, lineHeight: 1.5, color: "var(--muted, #535e65)", margin: 0 }}>
            {error.message || "A fatal rendering fault occurred. Reload to restore the workspace."}
          </p>
          <div style={{ marginTop: 16 }}>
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
          </div>
        </main>
      </body>
    </html>
  );
}
