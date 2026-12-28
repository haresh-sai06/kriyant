"use client";

import React, { Suspense, useRef, useState } from "react";
import type { ExperienceItem, KnowledgeActor } from "@/lib/spatial/knowledge";
import { KnowledgePreviewSync } from "@/lib/spatial/useKnowledgePreview";
import { KnowledgeOverview } from "./KnowledgeOverview";

export function KnowledgeSlot({
  records,
  actor,
  scopeLabel,
  children,
}: {
  records: ExperienceItem[];
  actor: KnowledgeActor;
  scopeLabel: string;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  return (
    <>
      <Suspense fallback={null}>
        <KnowledgePreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {previewActive ? (
        <KnowledgeOverview
          records={records}
          actor={actor}
          scopeLabel={scopeLabel}
          notice={notice}
          onClassic={() => disableRef.current?.()}
        />
      ) : (
        children
      )}
    </>
  );
}
