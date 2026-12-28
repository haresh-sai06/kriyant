"use client";

import React, { Suspense, useRef, useState } from "react";
import type { AutomationRecord } from "@/lib/spatial/automation";
import { AutomationPreviewSync } from "@/lib/spatial/useAutomationPreview";
import { AutomationOverview } from "./AutomationOverview";

export function AutomationSlot({
  records,
  scopeLabel,
  sourceHeading,
  onOpenClassicGraph,
  children,
}: {
  records: AutomationRecord[];
  scopeLabel: string;
  sourceHeading: string;
  onOpenClassicGraph?: (recordId: string) => void;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [classicOverride, setClassicOverride] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  const showSpatial = previewActive && !classicOverride;

  return (
    <>
      <Suspense fallback={null}>
        <AutomationPreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {showSpatial ? (
        <AutomationOverview
          records={records}
          scopeLabel={scopeLabel}
          sourceHeading={sourceHeading}
          notice={notice}
          onOpenClassicGraph={(id) => {
            onOpenClassicGraph?.(id);
            setClassicOverride(true);
          }}
          onClassic={() => {
            setClassicOverride(false);
            disableRef.current?.();
          }}
        />
      ) : (
        <>
          {previewActive && classicOverride && (
            <div style={{ marginBottom: 10 }}>
              <button type="button" onClick={() => setClassicOverride(false)}>
                Return to spatial automation preview
              </button>
            </div>
          )}
          {children}
        </>
      )}
    </>
  );
}
