"use client";

import { Suspense, useRef, useState, type ReactNode } from "react";
import type { HomeSurface } from "@/lib/spatial/home";
import { HomePreviewSync } from "@/lib/spatial/useHomePreview";
import { SpatialSurfaceSlot } from "./SpatialSurfaceSlot";

/** Opt-in frame around an existing connection page. Classic children stay mounted once. */
export function SpatialSurfaceGate({
  surface,
  children,
}: {
  surface: Exclude<HomeSurface, "home">;
  children: ReactNode;
}) {
  const [enabled, setEnabled] = useState(false);
  const disableRef = useRef<(() => void) | null>(null);
  return (
    <>
      <Suspense fallback={null}>
        <HomePreviewSync onActive={setEnabled} disableRef={disableRef} />
      </Suspense>
      <SpatialSurfaceSlot surface={surface} enabled={enabled} onClassic={() => disableRef.current?.()}>
        {children}
      </SpatialSurfaceSlot>
    </>
  );
}
