"use client";

import React, { useMemo, useState } from "react";
import {
  applySentenceToOpsGraph,
  buildRuleTimeline,
  formatLocalDecimal,
  parseLocalDecimal,
  parseOpsGraphToSentence,
  renderPlainSentence,
  reviewVoiceRuleDraft,
  type OpsRuleContext,
  type SimpleOpsGraph,
  type SupportedOperator,
} from "@/lib/spatial/ruleSentence";
import styles from "./spatial.module.css";

export function RuleSentenceEditor({
  graph,
  context,
  dirty,
  onApplyGraph,
  onSwitchAdvanced,
  onClassic,
  notice,
}: {
  graph: SimpleOpsGraph;
  context: OpsRuleContext;
  dirty: boolean;
  onApplyGraph: (next: SimpleOpsGraph) => void;
  onSwitchAdvanced: () => void;
  onClassic: () => void;
  notice?: string | null;
}) {
  const parsed = useMemo(() => parseOpsGraphToSentence(graph, context), [graph, context]);
  const [thresholdInput, setThresholdInput] = useState<string>(() =>
    parsed.supported ? formatLocalDecimal(parsed.thresholdValue) : "",
  );
  const [editError, setEditError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [transcriptReviewed, setTranscriptReviewed] = useState(false);

  const timeline = useMemo(
    () =>
      buildRuleTimeline({
        durationSeconds: parsed.supported ? parsed.durationSeconds : 300,
        continuityGapSeconds: parsed.supported ? parsed.continuityGapSeconds : 10,
        replay: null,
      }),
    [parsed],
  );

  const voiceReview = useMemo(
    () =>
      reviewVoiceRuleDraft({
        transcript,
        language: "en-IN",
        reviewed: transcriptReviewed,
        providerUsed: null,
        availableSignals: parsed.supported
          ? [{ id: parsed.signalId, label: parsed.signalLabel, unit: parsed.unit }]
          : [],
      }),
    [transcript, transcriptReviewed, parsed],
  );

  const commitPatch = (patch: { operator?: SupportedOperator; thresholdValue?: number; durationSeconds?: number }) => {
    if (!parsed.supported) return;
    const res = applySentenceToOpsGraph(graph, parsed, { ...patch, unit: parsed.unit }, context);
    if (!res.ok || !res.graph) {
      setEditError(res.error ?? "Edit rejected.");
      return;
    }
    setEditError(null);
    onApplyGraph(res.graph);
  };

  return (
    <section className={styles.rsRoot} aria-label="Editable rule sentence workspace">
      <div className={styles.rsTopBar}>
        <div>
          <span className={styles.fcSourceTag}>Rule sentence view (Draft — review & approval separate)</span>
          {dirty && <span className={styles.rsDirtyBadge}>Unsaved draft</span>}
          {context.readOnly && <span className={styles.rsReadOnlyBadge}>Read-only operator</span>}
        </div>
        <div className={styles.rsActions}>
          <button type="button" className={styles.fcToggleBtn} onClick={onSwitchAdvanced}>
            Advanced graph editor
          </button>
          <button type="button" className={styles.fcClassicBtn} onClick={onClassic}>
            Classic view
          </button>
        </div>
      </div>

      {notice && <p className={styles.fcNotice} role="status">{notice}</p>}

      <div className={styles.rsGrid}>
        {/* Left: selected machine and bound sensor */}
        <aside className={styles.rsLeft} aria-label="Selected machine and sensor">
          <h3 className={styles.rsHeading}>Machine & bound sensor</h3>
          <dl className={styles.fcQuantities}>
            <div>
              <dt>Machine</dt>
              <dd>{context.assetLabel}</dd>
            </div>
            <div>
              <dt>Signal</dt>
              <dd>{parsed.supported ? `${parsed.signalLabel} (${parsed.signalId})` : context.signalLabel}</dd>
            </div>
            <div>
              <dt>Bound unit</dt>
              <dd>{parsed.supported ? parsed.unit : context.boundUnit || "Unset"}</dd>
            </div>
            <div>
              <dt>Revision & approval</dt>
              <dd>
                Rev {context.revision ?? "draft"} · {context.approvalStatus ?? "draft"}
              </dd>
            </div>
          </dl>
        </aside>

        {/* Right: plain-language editable sentence */}
        <div className={styles.rsRight}>
          {!parsed.supported ? (
            <div className={styles.rsUnsupported}>
              <h3 className={styles.rsHeading}>Read-only summary ({parsed.summary})</h3>
              <p>{parsed.reason}</p>
              <button type="button" className={styles.fcToggleBtn} onClick={onSwitchAdvanced}>
                Open in advanced graph editor
              </button>
            </div>
          ) : (
            <div className={styles.rsSentenceStack}>
              <h3 className={styles.rsHeading}>Plain-language rule</h3>
              <p className={styles.rsPlainText}>{renderPlainSentence(parsed)}</p>

              <div className={styles.rsInlineControls}>
                <span>If <strong>{parsed.signalLabel}</strong></span>
                <label className={styles.rsInlineField}>
                  <span className={styles.rsSrLabel}>Operator</span>
                  <select
                    disabled={context.readOnly}
                    value={parsed.operator}
                    onChange={(e) => commitPatch({ operator: e.target.value as SupportedOperator })}
                  >
                    <option value=">">stays strictly above (&gt;)</option>
                    <option value=">=">stays at or above (&gt;=)</option>
                    <option value="<">stays strictly below (&lt;)</option>
                    <option value="<=">stays at or below (&lt;=)</option>
                  </select>
                </label>

                <label className={styles.rsInlineField}>
                  <span className={styles.rsSrLabel}>Threshold value</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    disabled={context.readOnly}
                    value={thresholdInput}
                    onChange={(e) => {
                      setThresholdInput(e.target.value);
                      const num = parseLocalDecimal(e.target.value);
                      if (num !== null) commitPatch({ thresholdValue: num });
                    }}
                  />
                </label>
                <span>{parsed.unit} for</span>

                <label className={styles.rsInlineField}>
                  <span className={styles.rsSrLabel}>Duration in seconds</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    disabled={context.readOnly}
                    value={parsed.durationSeconds}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isInteger(v) && v > 0) commitPatch({ durationSeconds: v });
                    }}
                  />
                </label>
                <span>seconds, {parsed.actions.join(" → ")}.</span>
              </div>

              {editError && <p className={styles.fcNotice} role="alert">{editError}</p>}

              <p className={styles.fcMuted}>
                Policy preserved: quality={parsed.qualityPolicy}, continuity gap reset &gt; {parsed.continuityGapSeconds}s
                {parsed.operatingMode ? `, mode=${parsed.operatingMode}` : ""}. Switching views does not submit or activate.
              </p>

              {/* Voice transcript review box */}
              <div className={styles.rsVoiceBox}>
                <h4 className={styles.rsSubHeading}>Spoken rule transcript review</h4>
                <textarea
                  rows={2}
                  disabled={context.readOnly}
                  placeholder="Paste or review spoken rule transcript (English, Tamil, or Tanglish)…"
                  value={transcript}
                  onChange={(e) => {
                    setTranscript(e.target.value);
                    setTranscriptReviewed(false);
                  }}
                />
                <label className={styles.rsCheckLabel}>
                  <input
                    type="checkbox"
                    disabled={context.readOnly || !transcript.trim()}
                    checked={transcriptReviewed}
                    onChange={(e) => setTranscriptReviewed(e.target.checked)}
                  />
                  I have reviewed this transcript ({voiceReview.providerLabel})
                </label>
                {transcript.trim() && voiceReview.reason && (
                  <p className={styles.fcMuted}>{voiceReview.reason}</p>
                )}
                {voiceReview.clarifyingQuestions.length > 0 && (
                  <ul className={styles.rsQuestions}>
                    {voiceReview.clarifyingQuestions.map((q) => (
                      <li key={q}>{q}</li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Pre-replay Illustration / Replay timeline */}
              <div className={styles.rsTimeline}>
                <div className={styles.fcChartHeader}>
                  <span className={styles.fcChartTitle}>{timeline.badge}</span>
                  <span className={styles.fcMuted}>{timeline.windowLabel}</span>
                </div>
                <p className={styles.fcMuted}>{timeline.evaluatorExplanation}</p>
                <ul className={styles.rsEventList}>
                  {timeline.events.map((ev) => (
                    <li key={ev.id} className={styles.rsEventRow}>
                      <strong>{ev.label}</strong> — {ev.triggered ? "Triggers rule" : "Does not trigger"}
                      {ev.resetReason ? ` (${ev.resetReason})` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
