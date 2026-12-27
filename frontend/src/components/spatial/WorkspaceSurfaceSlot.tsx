"use client";

import React, { Suspense, useRef, useState } from "react";
import type {
  AdministrationSummary,
  InventoryOverviewModel,
  WorkspaceSurfaceKind,
} from "@/lib/spatial/workspaceSurfaces";
import { WorkspaceSurfacePreviewSync } from "@/lib/spatial/useWorkspaceSurfacePreview";
import { WorkspaceSurfaceOverview } from "./WorkspaceSurfaceOverview";

export function WorkspaceSurfaceSlot({
  surface,
  title,
  subtitle,
  adminSummary,
  inventoryModel,
  children,
}: {
  surface: WorkspaceSurfaceKind;
  title: string;
  subtitle: string;
  adminSummary?: AdministrationSummary | null;
  inventoryModel?: InventoryOverviewModel | null;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  return (
    <>
      <Suspense fallback={null}>
        <WorkspaceSurfacePreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {previewActive && (
        <WorkspaceSurfaceOverview
          surface={surface}
          title={title}
          subtitle={subtitle}
          notice={notice}
          adminSummary={adminSummary}
          inventoryModel={inventoryModel}
          onClassic={() => disableRef.current?.()}
        />
      )}
      {children}
    </>
  );
}
