"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { useSearchParams } from "next/navigation";
import { shouldMountInspection } from "./inspect";
import {
  browserSessionStorage,
  forceClassicNavigation,
  hrefWithSearch,
  resolvePreviewNavigation,
} from "./preview";

const STORAGE_FAILURE =
  "Spatial preview stayed off because this browser did not keep the session preference. The classic machine view is unchanged.";

/**
 * Reads `spatial` on the machine inspection routes after hydration.
 * Renders nothing. Does not fetch, poll, upload, or register a shortcut.
 */
export function InspectionPreviewSync({
  onActive,
  onNotice,
  disableRef,
}: {
  onActive: (active: boolean) => void;
  onNotice?: (notice: string | null) => void;
  disableRef: MutableRefObject<(() => void) | null>;
}) {
  const params = useSearchParams();
  const searchKey = params.toString();
  const onActiveRef = useRef(onActive);
  const onNoticeRef = useRef(onNotice);
  onActiveRef.current = onActive;
  onNoticeRef.current = onNotice;

  useEffect(() => {
    const storage = browserSessionStorage();
    const decision = resolvePreviewNavigation(window.location.search, storage);
    if (decision.searchChanged) {
      window.history.replaceState(
        window.history.state,
        "",
        hrefWithSearch(window.location.pathname, decision.search, window.location.hash),
      );
    }
    onActiveRef.current(shouldMountInspection(window.location.pathname, decision.preference));
    onNoticeRef.current?.(decision.reason === "storage-failed" ? STORAGE_FAILURE : null);
  }, [searchKey]);

  useEffect(() => {
    disableRef.current = () => {
      const storage = browserSessionStorage();
      const decision = forceClassicNavigation(window.location.search, storage);
      if (decision.searchChanged) {
        window.history.replaceState(
          window.history.state,
          "",
          hrefWithSearch(window.location.pathname, decision.search, window.location.hash),
        );
      }
      onActiveRef.current(false);
      onNoticeRef.current?.(decision.reason === "storage-failed" ? STORAGE_FAILURE : null);
    };
    return () => {
      disableRef.current = null;
    };
  }, [disableRef]);

  return null;
}
