"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import { useSearchParams } from "next/navigation";
import {
  PREVIEW_STORAGE_FAILURE,
  browserSessionStorage,
  forceClassicNavigation,
  hrefWithSearch,
  resolvePreviewNavigation,
  shouldMountFactoryPreview,
} from "./preview";

/**
 * Reads the factory query after hydration.
 * `spatial=1` stores the session flag and strips that parameter with history.replaceState.
 * `spatial=0` clears the flag and strips it the same way.
 * replaceState keeps the factory page mounted, so its existing fetch state stays.
 */
export function PreviewSearchSync({
  onActive,
  onNotice,
  disableRef,
}: {
  onActive: (active: boolean) => void;
  onNotice: (notice: string | null) => void;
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
    onActiveRef.current(shouldMountFactoryPreview(window.location.pathname, decision.preference));
    onNoticeRef.current(decision.reason === "storage-failed" ? PREVIEW_STORAGE_FAILURE : null);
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
      onNoticeRef.current(decision.reason === "storage-failed" ? PREVIEW_STORAGE_FAILURE : null);
    };
    return () => {
      disableRef.current = null;
    };
  }, [disableRef]);

  return null;
}
