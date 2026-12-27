"use client";

import React, { Suspense, useRef, useState } from "react";
import type { UnifiedIncidentRecord } from "@/lib/spatial/incidents";
import { IncidentPreviewSync } from "@/lib/spatial/useIncidentPreview";
import { IncidentOverview } from "./IncidentOverview";

export function IncidentSlot({
  records,
  scopeLabel,
  sourceHeading,
  readOnlySnapshot,
  snapshotCapturedAt,
  children,
}: {
  records: UnifiedIncidentRecord[];
  scopeLabel: string;
  sourceHeading: string;
  readOnlySnapshot?: boolean;
  snapshotCapturedAt?: string | null;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  return (
    <>
      <Suspense fallback={null}>
        <IncidentPreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {previewActive ? (
        <IncidentOverview
          records={records}
          scopeLabel={scopeLabel}
          sourceHeading={sourceHeading}
          readOnlySnapshot={readOnlySnapshot}
          snapshotCapturedAt={snapshotCapturedAt}
          notice={notice}
          onClassic={() => disableRef.current?.()}
        />
      ) : (
        children
      )}
    </>
  );
}
