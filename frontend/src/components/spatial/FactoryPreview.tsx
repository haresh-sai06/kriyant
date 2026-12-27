"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppWindow } from "lucide-react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import {
  CLASSIC_BUTTON_ID,
  INSPECTOR_ID,
  INSPECT_BUTTON_ID,
  WITHHELD_REASON,
  escapeOwner,
  scopedPreviewAsset,
  type PreviewAssetRef,
  type TwinFetchMode,
} from "@/lib/spatial/preview";
import { EvidenceTime } from "./EvidenceTime";
import { InlineRecovery } from "./InlineRecovery";
import { InspectorSheet } from "./InspectorSheet";
import { SourceLabel } from "./SourceLabel";
import { StageFrame } from "./StageFrame";
import { StateMarker } from "./StateMarker";
import { StatusMessage } from "./StatusMessage";
import styles from "./spatial.module.css";

export function FactoryPreview({
  orgId,
  asset,
  fetchMode,
  onClassic,
  children,
}: {
  orgId: string;
  asset: PreviewAssetRef | null;
  fetchMode: TwinFetchMode;
  onClassic: () => void;
  children: ReactNode;
}) {
  const { commandOpen, terminalOpen } = useEnterprise();
  const [bound, setBound] = useState<{ orgId: string; droppedId: string | null }>({ orgId, droppedId: null });
  const [open, setOpen] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLElement>(null);

  if (bound.orgId !== orgId) {
    setBound({ orgId, droppedId: asset?.id ?? null });
    setOpen(false);
  }

  const scoped = scopedPreviewAsset({
    orgId,
    boundOrg: bound.orgId,
    droppedId: bound.orgId === orgId ? bound.droppedId : asset?.id ?? null,
    asset,
  });
  const sheetOpen = bound.orgId === orgId && open;
  const priority = scoped ? scoped.name : "No asset selected";

  useEffect(() => {
    if (!sheetOpen) return;
    sheetRef.current?.focus();
  }, [sheetOpen]);

  useEffect(() => {
    if (!sheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat) return;
      const owner = escapeOwner({
        accountDialog: document.querySelector("dialog[open]") !== null,
        commandPalette: commandOpen,
        terminal: terminalOpen,
        inspector: true,
      });
      if (owner !== "spatial-inspector") return;
      event.preventDefault();
      setOpen(false);
      openerRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen, commandOpen, terminalOpen]);

  function closeInspector() {
    setOpen(false);
    openerRef.current?.focus();
  }

  return (
    <StageFrame
      toolbar={
        <>
          <p className={styles.priority}>{priority}</p>
          <button
            type="button"
            id={CLASSIC_BUTTON_ID}
            className={`${styles.barButton} ${styles.classic}`}
            onClick={onClassic}
          >
            <AppWindow size={16} aria-hidden="true" />
            Classic view
          </button>
          <SourceLabel mode={fetchMode} />
          <StateMarker asset={scoped} />
          <EvidenceTime raw={scoped ? scoped.lastSeen : null} />
          <button
            type="button"
            id={INSPECT_BUTTON_ID}
            className={styles.barButton}
            ref={openerRef}
            aria-expanded={sheetOpen}
            aria-controls={INSPECTOR_ID}
            onClick={() => {
              if (sheetOpen) closeInspector();
              else setOpen(true);
            }}
          >
            Inspect selection
          </button>
        </>
      }
    >
      <div className={sheetOpen ? styles.layoutOpen : styles.layout}>
        <div className={styles.child}>{children}</div>
        <InspectorSheet
          id={INSPECTOR_ID}
          open={sheetOpen}
          title={scoped ? scoped.name : "No asset selected"}
          subtitle={scoped ? `${scoped.code} · ${scoped.id}` : null}
          onClose={closeInspector}
          sheetRef={sheetRef}
        >
          <SourceLabel mode={fetchMode} />
          <EvidenceTime raw={scoped ? scoped.lastSeen : null} />
          <StateMarker asset={scoped} />
          {scoped ? (
            <StatusMessage tone="unavailable">{WITHHELD_REASON}</StatusMessage>
          ) : (
            <StatusMessage tone="empty">Nothing is selected in this organisation.</StatusMessage>
          )}
          {fetchMode === "OFFLINE" ? (
            <InlineRecovery
              title="Factory fetch is offline"
              detail="This preview did not start another request. The factory message in the page is the source of the failure."
              actionLabel="Classic view"
              onAction={onClassic}
            />
          ) : null}
          {!scoped ? (
            <InlineRecovery
              title="Nothing is selected"
              detail="Choose an asset in the factory view. Switching organisation closes this inspector."
              actionLabel="Close"
              onAction={closeInspector}
            />
          ) : null}
        </InspectorSheet>
      </div>
    </StageFrame>
  );
}
