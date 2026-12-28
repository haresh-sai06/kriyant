"use client";

import { Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import type { InspectionModelInput } from "@/lib/spatial/inspect";
import { InspectionPreviewSync } from "@/lib/spatial/useInspectionPreview";

type ViewProps = {
  input: InspectionModelInput;
  onClassic: () => void;
  onSynthesize?: () => void;
  onSelectSignal?: (signalId: string | null) => void;
};

/**
 * Loads the inspection view only after the preview flag is on.
 * While classic, children stay mounted and this file does not import the view.
 * When the view is ready, children unmount so the classic schematic is not a second scene.
 */
export function InspectionSlot({
  enabled,
  input,
  onClassic,
  onSynthesize,
  onSelectSignal,
  children,
}: {
  enabled: boolean;
  input: InspectionModelInput | null;
  onClassic: () => void;
  onSynthesize?: () => void;
  onSelectSignal?: (signalId: string | null) => void;
  children: ReactNode;
}) {
  const [View, setView] = useState<ComponentType<ViewProps> | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setView(null);
      setFailed(false);
      return;
    }
    let cancelled = false;
    void import("./InspectionView")
      .then((mod) => {
        if (cancelled) return;
        setFailed(false);
        setView(() => mod.InspectionView);
      })
      .catch(() => {
        if (cancelled) return;
        setView(null);
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled || failed || !View) return children;
  if (!input) return <p role="status">Loading the inspection record.</p>;
  return (
    <View
      input={input}
      onClassic={onClassic}
      onSynthesize={onSynthesize}
      onSelectSignal={onSelectSignal}
    />
  );
}

/** Opt-in inspection around one classic region. The flag stays off until this tab asks for it. */
export function InspectionRegion({
  input,
  onSynthesize,
  onSelectSignal,
  children,
}: {
  input: InspectionModelInput | null;
  onSynthesize?: () => void;
  onSelectSignal?: (signalId: string | null) => void;
  children: ReactNode;
}) {
  const [enabled, setEnabled] = useState(false);
  const disableRef = useRef<(() => void) | null>(null);
  return (
    <>
      <Suspense fallback={null}>
        <InspectionPreviewSync onActive={setEnabled} disableRef={disableRef} />
      </Suspense>
      <InspectionSlot
        enabled={enabled}
        input={input}
        onClassic={() => disableRef.current?.()}
        onSynthesize={onSynthesize}
        onSelectSignal={onSelectSignal}
      >
        {children}
      </InspectionSlot>
    </>
  );
}
