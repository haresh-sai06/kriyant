"use client";

import React, { Suspense, useRef, useState } from "react";
import type { OpsRuleContext, SimpleOpsGraph } from "@/lib/spatial/ruleSentence";
import { RuleSentencePreviewSync } from "@/lib/spatial/useRuleSentencePreview";
import { RuleSentenceEditor } from "./RuleSentenceEditor";

/**
 * Opt-in Phase 11 rule sentence slot.
 * Default OFF: renders classic advanced editor untouched.
 * Switching between sentence and advanced view preserves the canonical draft
 * without regenerating the graph, submitting, or activating.
 */
export function RuleSentenceSlot({
  graph,
  context,
  dirty,
  onApplyGraph,
  children,
}: {
  graph: SimpleOpsGraph | null;
  context: OpsRuleContext;
  dirty: boolean;
  onApplyGraph: (next: SimpleOpsGraph) => void;
  children: React.ReactNode;
}) {
  const [previewActive, setPreviewActive] = useState(false);
  const [advancedOverride, setAdvancedOverride] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const disableRef = useRef<(() => void) | null>(null);

  const showSentence = previewActive && !advancedOverride && graph !== null;

  return (
    <>
      <Suspense fallback={null}>
        <RuleSentencePreviewSync
          onActive={setPreviewActive}
          onNotice={setNotice}
          disableRef={disableRef}
        />
      </Suspense>
      {showSentence ? (
        <RuleSentenceEditor
          graph={graph}
          context={context}
          dirty={dirty}
          notice={notice}
          onApplyGraph={onApplyGraph}
          onSwitchAdvanced={() => setAdvancedOverride(true)}
          onClassic={() => {
            setAdvancedOverride(false);
            disableRef.current?.();
          }}
        />
      ) : (
        <>
          {previewActive && advancedOverride && graph !== null && (
            <div style={{ marginBottom: 10 }}>
              <button type="button" onClick={() => setAdvancedOverride(false)}>
                Return to sentence view
              </button>
            </div>
          )}
          {children}
        </>
      )}
    </>
  );
}
