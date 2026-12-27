"use client";

import React, { Suspense, useRef, useState } from "react";
import type { HandoverComparison, ShiftTimeline } from "@/lib/spatial/shiftReplay";
import { ShiftReplayPreviewSync } from "@/lib/spatial/useShiftReplayPreview";
import { ShiftReplayView } from "./ShiftReplayView";

export function ShiftReplaySlot({
  timeline,
  comparison,
  scopeLabel,
  children,
}: {
  timeline: ShiftTimeline;
  comparison: HandoverComparison;
  scopeLabel: string;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [nativeOverride, setNativeOverride] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  const showReplay = previewActive && !nativeOverride;

  return (
    <>
      <Suspense fallback={null}>
        <ShiftReplayPreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {showReplay ? (
        <ShiftReplayView
          timeline={timeline}
          comparison={comparison}
          scopeLabel={scopeLabel}
          notice={notice}
          onReviewNativeHandover={() => setNativeOverride(true)}
          onBackToNow={() => {
            setNativeOverride(false);
            disableRef.current?.();
          }}
        />
      ) : (
        <>
          {previewActive && nativeOverride && (
            <div style={{ marginBottom: 10 }}>
              <button type="button" onClick={() => setNativeOverride(false)}>
                Return to shift replay
              </button>
            </div>
          )}
          {children}
        </>
      )}
    </>
  );
}
