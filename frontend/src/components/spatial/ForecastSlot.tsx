"use client";

import React, { Suspense, useRef, useState } from "react";
import type { ForecastPriorityBoard } from "@/lib/spatial/forecast";
import { ForecastPreviewSync } from "@/lib/spatial/useForecastPreview";
import { ForecastInspector } from "./ForecastInspector";

/**
 * Opt-in Phase 10 forecast presentation slot.
 * Default OFF: renders classic children unchanged with zero extra fetches or ingestion calls.
 */
export function ForecastSlot({
  board,
  children,
}: {
  board: ForecastPriorityBoard;
  children: React.ReactNode;
}) {
  const [active, setActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  return (
    <>
      <Suspense fallback={null}>
        <ForecastPreviewSync
          onActive={setActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {active ? (
        <ForecastInspector
          board={board}
          notice={notice}
          onClassic={() => disableRef.current?.()}
        />
      ) : (
        children
      )}
    </>
  );
}
