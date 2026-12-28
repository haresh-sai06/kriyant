"use client";

import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import type { HomeSurface } from "@/lib/spatial/home";

type FrameProps = {
  surface: Exclude<HomeSurface, "home">;
  onClassic: () => void;
  children: ReactNode;
};

/**
 * Loads the connection frame only after the preview flag is on.
 * While classic, children render and the frame chunk is not imported.
 */
export function SpatialSurfaceSlot({
  surface,
  enabled,
  onClassic,
  children,
}: FrameProps & { enabled: boolean }) {
  const [Frame, setFrame] = useState<ComponentType<FrameProps> | null>(null);

  useEffect(() => {
    if (!enabled) {
      setFrame(null);
      return;
    }
    let cancelled = false;
    void import("./ConnectionFrame")
      .then((mod) => {
        if (cancelled) return;
        setFrame(() => mod.ConnectionFrame);
      })
      .catch(() => {
        if (cancelled) return;
        setFrame(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled || !Frame) return children;
  return (
    <Frame surface={surface} onClassic={onClassic}>
      {children}
    </Frame>
  );
}
