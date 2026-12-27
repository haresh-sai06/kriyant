"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type {
  FloorAssetInput,
  FloorEdgeInput,
  FloorGraphView,
  FloorIncidentRow,
  FloorNodeInput,
} from "@/lib/spatial/floor";
import type { FactoryEvidenceMachine, ImpactView } from "@/lib/spatial/focus";
import type { PreviewAssetRef, TwinFetchMode } from "@/lib/spatial/preview";

type FrameProps = {
  orgId: string;
  orgName: string;
  asset: PreviewAssetRef | null;
  fetchMode: TwinFetchMode;
  onClassic: () => void;
  onSelect: (id: string) => void;
  onShowLine: () => void;
  onRetry: () => void;
  demo: boolean;
  assets: readonly FloorAssetInput[];
  edges: readonly FloorEdgeInput[];
  nodes: readonly FloorNodeInput[];
  graph: FloorGraphView;
  selectedId: string | null;
  incidents: "loading" | "unavailable" | readonly FloorIncidentRow[];
  updatedRaw: string | null;
  errorDetail: string | null;
  machines: readonly FactoryEvidenceMachine[];
  impact: ImpactView;
  onRequestImpact: (assetId: string | null) => void;
  knownIds: readonly string[];
  children: ReactNode;
};

export function SpatialPreviewSlot({
  enabled,
  loadAttempt,
  onUnavailable,
  onReady,
  children,
  ...frameProps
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
  return <Frame {...frameProps}>{children}</Frame>;
}
