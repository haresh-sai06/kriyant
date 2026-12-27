"use client";

import React, { useEffect, useState } from "react";
import {
  buildBriefingClaims,
  createInitialReplayState,
  exitReplayToLive,
  pauseReplayOnHiddenTab,
  seekReplay,
  stepReplay,
  type HandoverComparison,
  type ShiftTimeline,
} from "@/lib/spatial/shiftReplay";
import styles from "./spatial.module.css";

export function ShiftReplayView({
  timeline,
  comparison,
  scopeLabel,
  notice,
  onReviewNativeHandover,
  onBackToNow,
}: {
  timeline: ShiftTimeline;
  comparison: HandoverComparison;
  scopeLabel: string;
  notice?: string | null;
  onReviewNativeHandover: () => void;
  onBackToNow: () => void;
}) {
  const [player, setPlayer] = useState(() => createInitialReplayState(timeline, null));
  const [liveClock, setLiveClock] = useState(() => new Date().toLocaleTimeString());

  useEffect(() => {
    setPlayer(createInitialReplayState(timeline, null));
  }, [timeline]);

  useEffect(() => {
    const tick = window.setInterval(() => setLiveClock(new Date().toLocaleTimeString()), 10000);
    const onVis = () => {
      if (document.hidden) setPlayer((p) => pauseReplayOnHiddenTab(p));
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  const activeChapter = timeline.chapters[player.cursorIndex] ?? null;
  const claims = buildBriefingClaims(timeline);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setPlayer((p) => stepReplay(p, timeline, -1));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setPlayer((p) => stepReplay(p, timeline, 1));
    } else if (e.key === " ") {
      e.preventDefault();
      if (timeline.playbackAvailable) {
        setPlayer((p) => ({ ...p, playing: !p.playing, pauseReason: p.playing ? "user-interaction" : null }));
      }
    }
  };

  return (
    <section
      className={styles.automationWrap}
      aria-label="Shift replay reconstructed from recorded evidence"
      tabIndex={0}
      onKeyDown={handleKeyDown}
    >
      <header className={styles.automationHeader}>
        <div>
          <span className={styles.automationBadge}>
            REPLAY · RECONSTRUCTED FROM RECORDS · {timeline.boundary.siteTimezone} · {scopeLabel}
          </span>
          <h2 className={styles.automationTitle}>Shift Replay</h2>
          <p className={styles.automationSub}>
            Read-only reconstruction from recorded shift events (not CCTV). Listening or
            reviewing never accepts a handover. Live clock: <strong>{liveClock}</strong>
          </p>
        </div>
        <div className={styles.automationActions}>
          <button
            type="button"
            className={styles.automationSecondaryBtn}
            onClick={() => {
              setPlayer((p) => exitReplayToLive(p));
              onBackToNow();
            }}
          >
            ← Back to now
          </button>
          <button
            type="button"
            className={styles.automationSecondaryBtn}
            onClick={onReviewNativeHandover}
          >
            Review handover →
          </button>
        </div>
      </header>

      {notice && <div role="status" className={styles.automationNotice}>{notice}</div>}

      {timeline.mode === "frozen-snapshot-only" ? (
        <div className={styles.automationInspector}>
          <h3>Frozen Snapshot Recap (No Event Timeline)</h3>
          <p className={styles.automationSub}>{timeline.snapshotRecap}</p>
        </div>
      ) : (
        activeChapter && (
          <div className={styles.automationInspector}>
            <div className={styles.automationInspectorHead}>
              <div>
                <span className={styles.automationPill}>{activeChapter.reconstructionLabel}</span>
                <h3>{activeChapter.occurredAt} · {activeChapter.title}</h3>
                <p className={styles.automationSub}>{activeChapter.sentence}</p>
                <div className={styles.automationMeta}>
                  <span>Asset: {activeChapter.assetName ?? "Site-wide"}</span>
                  <span>Owner: {activeChapter.ownerLabel ?? "Unassigned"}</span>
                  <span>Offset: +{activeChapter.offsetMinutesFromShiftStart} min</span>
                  {activeChapter.delayed && <span>Delayed observation ({activeChapter.delaySeconds}s)</span>}
                </div>
              </div>
              <div className={styles.automationActions}>
                <button type="button" className={styles.automationSecondaryBtn} onClick={() => setPlayer((p) => stepReplay(p, timeline, -1))}>
                  Prev
                </button>
                <button
                  type="button"
                  className={styles.automationSecondaryBtn}
                  onClick={() => setPlayer((p) => ({ ...p, playing: !p.playing, pauseReason: p.playing ? "user-interaction" : null }))}
                >
                  {player.playing ? "Pause" : "Play"}
                </button>
                <button type="button" className={styles.automationSecondaryBtn} onClick={() => setPlayer((p) => stepReplay(p, timeline, 1))}>
                  Next
                </button>
              </div>
            </div>

            {activeChapter.missingWindowBefore && (
              <div role="status" className={styles.automationWarn}>
                Missing evidence window: {activeChapter.gapBeforeMinutes} min gap before this chapter.
              </div>
            )}

            <div className={styles.automationSection}>
              <h4>Evidence Visual</h4>
              {activeChapter.visualKind === "audio-waveform" && activeChapter.audioUrl ? (
                <audio controls src={activeChapter.audioUrl} style={{ width: "100%" }} />
              ) : activeChapter.visualKind === "telemetry-chart" ? (
                <p className={styles.automationSub}>
                  Sampled readings ({activeChapter.telemetryValues.length} points) recorded for this chapter.
                </p>
              ) : (
                <p className={styles.automationSub}>
                  No sampled telemetry chart or audio recording attached to this chapter.
                </p>
              )}
            </div>

            <div className={styles.automationSection}>
              <h4>Shift Chapters (Text Strip · Arrow keys to seek)</h4>
              <div className={styles.automationSteps} role="listbox" aria-label="Shift chapters">
                {timeline.chapters.map((ch, idx) => (
                  <button
                    key={ch.chapterId}
                    type="button"
                    role="option"
                    aria-selected={idx === player.cursorIndex}
                    className={idx === player.cursorIndex ? styles.automationStepCurrent : styles.automationStepDone}
                    onClick={() => setPlayer((p) => seekReplay(p, timeline, idx, true))}
                  >
                    <span>{ch.occurredAt}</span>
                    <small>{ch.title}</small>
                  </button>
                ))}
              </div>
            </div>

            {claims.length > 0 && (
              <div className={styles.automationSection}>
                <h4>Grounded Briefing Claims</h4>
                <ul className={styles.automationSub}>
                  {claims.map((c) => (
                    <li key={c.chapterId}>{c.text}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )
      )}

      <footer className={styles.automationSection}>
        <h4>Handover Status vs Frozen Snapshot</h4>
        <div className={styles.automationMeta}>
          <span>Outgoing snapshot: {comparison.outgoingSnapshotIds.length}</span>
          <span>Currently unresolved: {comparison.currentlyUnresolvedIds.length}</span>
          <span>Resolved since freeze: {comparison.resolvedSinceSnapshotIds.length}</span>
          <span>New since freeze: {comparison.newSinceSnapshotIds.length}</span>
          <span>{comparison.incomingOwnerNotice}</span>
        </div>
      </footer>
    </section>
  );
}
