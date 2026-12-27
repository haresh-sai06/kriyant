"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { PreviewAssetRef, TwinFetchMode } from "@/lib/spatial/preview";

type FrameProps = {
  orgId: string;
  asset: PreviewAssetRef | null;
  fetchMode: TwinFetchMode;
  onClassic: () => void;
  children: ReactNode;
};

export function SpatialPreviewSlot({
  enabled,
  orgId,
  asset,
  fetchMode,
  onClassic,
  loadAttempt,
  onUnavailable,
  onReady,
  children,
}: FrameProps & {
  enabled: boolean;
  loadAttempt: number;
  onUnavailable: () => void;
  onReady: () => void;
}) {
  const [Frame, setFrame] = useState<ComponentType<FrameProps> | null>(null);

  useEffect(() => {
    if (!enabled) {
      setFrame(null);
      return;
    }
    let cancelled = false;
    void import("./FactoryPreview")
      .then((mod) => {
        if (cancelled) return;
        setFrame(() => mod.FactoryPreview);
        onReady();
      })
      .catch(() => {
        if (cancelled) return;
        setFrame(null);
        onUnavailable();
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, loadAttempt, onReady, onUnavailable]);

  if (!enabled || !Frame) return children;
  return (
    <Frame orgId={orgId} asset={asset} fetchMode={fetchMode} onClassic={onClassic}>
      {children}
    </Frame>
  );
}
