"use client";

import { useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";

type FrameProps = {
  onClassic: () => void;
};

/**
 * Replaces the classic home tree once the preview chunk loads.
 * Until then, and whenever preview is off, only `children` is mounted,
 * so the workspace poller is never started twice.
 */
export function SpatialHomeSlot({
  enabled,
  onClassic,
  onUnavailable,
  children,
}: FrameProps & {
  enabled: boolean;
  onUnavailable: () => void;
  children: ReactNode;
}) {
  const [Frame, setFrame] = useState<ComponentType<FrameProps> | null>(null);
  const onUnavailableRef = useRef(onUnavailable);
  onUnavailableRef.current = onUnavailable;

  useEffect(() => {
    if (!enabled) {
      setFrame(null);
      return;
    }
    let cancelled = false;
    void import("./HomePreview")
      .then((mod) => {
        if (cancelled) return;
        setFrame(() => mod.HomePreview);
      })
      .catch(() => {
        if (cancelled) return;
        setFrame(null);
        onUnavailableRef.current();
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled || !Frame) return children;
  return <Frame onClassic={onClassic} />;
}
