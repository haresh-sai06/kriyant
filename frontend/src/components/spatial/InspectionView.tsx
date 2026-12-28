"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { EvidenceInspector } from "./EvidenceInspector";
import { composeEvidence, type PinCandidate } from "@/lib/spatial/focus";
import {
  acknowledgePrivacy,
  acceptLoad,
  applyCandidate,
  applyWindow,
  beginUpload,
  buildInspection,
  cancelUpload,
  changeMachine,
  chooseFile,
  createExplosion,
  displayedStep,
  emptySelection,
  goBack,
  idleGestures,
  localPoses,
  moveStep,
  noteGesture,
  resetExplosion,
  selectCursor,
  selectPart,
  selectSignal,
  selectionCrumbs,
  worldPosition,
  type InspectionModelInput,
  type PresentationMode,
  type UploadPhase,
} from "@/lib/spatial/inspect";
import { parseInstant } from "@/lib/spatial/model";
import type { SceneHandle, ScenePart } from "./inspectionScene";
import styles from "./spatial.module.css";

function sceneParts(
  input: InspectionModelInput,
  assembly: NonNullable<ReturnType<typeof buildInspection>["assembly"]>,
  step: number,
  mode: PresentationMode,
  selectedId: string | null,
): ScenePart[] {
  const shown = displayedStep(mode, step, true);
  return localPoses(assembly, shown).map((pose) => ({
    id: pose.partId,
    name: assembly.parts.find((part) => part.id === pose.partId)?.name ?? pose.partId,
    parentId: pose.parentId,
    position: pose.position,
    rotation: pose.rotation,
    transparent: mode === "transparent",
    selected: pose.partId === selectedId,
  }));
}

function frameSpan(assembly: NonNullable<ReturnType<typeof buildInspection>["assembly"]>): number {
  let span = 1;
  for (const part of assembly.parts) {
    const at = worldPosition(assembly, 10, part.id);
    if (!at) continue;
    span = Math.max(span, Math.abs(at[0]), Math.abs(at[1]), Math.abs(at[2]));
  }
  return span;
}

export function InspectionView({
  input,
  onClassic,
  onSynthesize,
  onSelectSignal,
}: {
  input: InspectionModelInput;
  onClassic: () => void;
  onSynthesize?: () => void;
  onSelectSignal?: (signalId: string | null) => void;
}) {
  const [webgl, setWebgl] = useState<"unknown" | "ready" | "absent">("unknown");
  const model = useMemo(
    () => buildInspection({ ...input, webgl: webgl === "ready" }),
    [input, webgl],
  );
  const [stored, setStored] = useState(() => createExplosion(input.equipmentId));
  const explosion = stored.machineId === input.equipmentId ? stored : changeMachine(stored, input.equipmentId);
  const [mode, setMode] = useState<PresentationMode>("assembled");
  const [selection, setSelection] = useState(() => emptySelection(input.window));
  const [uploadPhase, setUploadPhase] = useState<UploadPhase>("idle");
  const [fileName, setFileName] = useState<string | null>(null);
  const [ledger, setLedger] = useState(idleGestures);
  const [candidateNote, setCandidateNote] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const partsRef = useRef<ScenePart[]>([]);
  const generationRef = useRef(explosion.generation);
  generationRef.current = explosion.generation;
  const activeMode: PresentationMode = model.controls.exploded ? mode : mode === "exploded" ? "assembled" : mode;
  const step = displayedStep(activeMode, explosion.step, model.controls.exploded);
  const partName = model.assembly?.parts.find((part) => part.id === selection.partId)?.name ?? selection.partId;

  const pickPart = (partId: string) => {
    setSelection((current) => {
      const next = selectPart(current, partId, input.signals, model.bindings);
      if (input.controlledSignal) onSelectSignal?.(next.signalId);
      return next;
    });
  };

  const pickSignal = (signalId: string) => {
    setSelection((current) => selectSignal(current, signalId, input.signals, model.bindings));
    if (input.controlledSignal) onSelectSignal?.(signalId);
  };

  const pickCursor = (signalId: string, cursorT: number) => {
    setSelection((current) => selectCursor(current, signalId, cursorT, input.signals, model.bindings));
    if (input.controlledSignal) onSelectSignal?.(signalId);
  };

  const requestSynthesize = () => {
    const next = noteGesture(ledger, "synthesize", { authorized: input.canSynthesize, gesture: true });
    setLedger(next.ledger);
    setCandidateNote(next.reason);
    if (next.accepted) onSynthesize?.();
  };

  const acceptCandidate = () => {
    const result = applyCandidate(
      input.geometry == null ? null : { reviewed: input.geometryReviewed, geometry: input.geometry },
      input.candidate ?? null,
      true,
    );
    setCandidateNote(result.reason);
  };

  const pickRef = useRef(pickPart);
  pickRef.current = pickPart;
  const sceneList = useMemo(
    () => (model.assembly && model.stage.kind === "webgl"
      ? sceneParts(input, model.assembly, step, activeMode, selection.partId)
      : []),
    [model.assembly, model.stage.kind, input, step, activeMode, selection.partId],
  );
  partsRef.current = sceneList;
  const poseKey = sceneList.map((part) => `${part.id}:${part.position.join(",")}:${part.transparent}:${part.selected}`).join("|");
  const signalKey = input.signals.map((signal) => `${signal.id}:${signal.points.map((point) => point.t).join(",")}`).join("|");
  const bindingKey = model.bindings.map((binding) => `${binding.partId}:${binding.signalId}`).join("|");
  const assemblyKey = model.assembly ? `${model.assembly.id}:${model.assembly.revision}` : "";

  useEffect(() => {
    // spatial-effects-start
    if (stored.machineId !== input.equipmentId) setStored(changeMachine(stored, input.equipmentId));
    if (!model.controls.exploded && mode === "exploded") setMode("assembled");
    setSelection((current) => {
      const withWindow = applyWindow({ ...current, window: input.window }, input.window, input.signals);
      if (!input.controlledSignal) return withWindow;
      const wanted = input.selectedSignalId ?? null;
      if (current.signalId === wanted) return withWindow;
      return selectSignal(withWindow, wanted, input.signals, model.bindings);
    });
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl") || probe.getContext("experimental-webgl");
    setWebgl(gl ? "ready" : "absent");
  }, [
    input.equipmentId,
    input.window,
    input.controlledSignal,
    input.selectedSignalId,
    input.signals,
    signalKey,
    bindingKey,
    model.bindings,
    model.controls.exploded,
    mode,
    stored.machineId,
  ]);

  useEffect(() => {
    const host = hostRef.current;
    const assembly = model.assembly;
    if (!host || model.stage.kind !== "webgl" || !assembly || webgl !== "ready") return;
    let cancelled = false;
    const ticket = { generation: generationRef.current, machineId: input.equipmentId };
    void import("./inspectionScene").then((mod) => {
      if (cancelled || generationRef.current !== ticket.generation || !acceptLoad(
        { step: 0, machineId: input.equipmentId, generation: generationRef.current },
        ticket,
      )) return;
      const handle = mod.mountInspectionScene(host, partsRef.current, {
        span: frameSpan(assembly),
        onPick: (partId) => pickRef.current(partId),
        onLost: () => setWebgl("absent"),
      });
      sceneRef.current = handle;
    });
    return () => {
      cancelled = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
    // spatial-effects-end
  }, [input.equipmentId, model.stage.kind, assemblyKey, webgl, model.assembly]);

  useEffect(() => {
    sceneRef.current?.update(partsRef.current);
  }, [poseKey]);

  const crumbs = selectionCrumbs(
    model.vocabulary,
    input.lineLabel || input.lineId,
    input.equipmentName || input.equipmentCode,
    partName,
    selection.level,
  );
  const selected = input.signals.find((signal) => signal.id === selection.signalId) ?? null;
  const pins: PinCandidate[] = selection.partId && selected
    ? [{ signalId: selected.id, partName: partName ?? selection.partId, verified: true, label: partName ?? selection.partId }]
    : [];
  const panel = composeEvidence({
    assetId: input.equipmentId,
    code: input.equipmentCode,
    name: input.equipmentName,
    line: input.lineLabel || null,
    operating: { kind: "unknown" },
    connection: "unknown",
    fetchMode: input.fetchMode ?? "LIVE",
    assetLastSeen: null,
    samples: input.signals.map((signal) => ({
      signalId: signal.id,
      metricName: signal.metricKey,
      value: signal.value,
      unit: signal.unit,
      observedAt: parseInstant(signal.observedAt, "source-observed"),
      quality: "unspecified" as const,
      comparable: false,
      approvedLimit: null,
      history: signal.points.map((point) => ({ at: parseInstant(point.t, "source-observed"), value: point.value })),
    })),
    selectedSignalId: selection.signalId,
    incidents: [],
    detail: {
      kind: "unavailable",
      reason: "unsupported",
      detail: "This inspection is already on the record. It does not open another page.",
    },
    pins,
    nowMs: Date.now(),
    incidentFeed: "unavailable",
  });

  return (
    <section className={styles.inspect} aria-label="Machine inspection">
      <div className={styles.bar}>
        <p className={styles.kicker}>Inspection</p>
        <button type="button" className={styles.barButton} onClick={onClassic}>Classic view</button>
      </div>
      <p className={styles.priority}>{model.visualization}</p>
      <p className={styles.muted}>{model.vocabulary.sourceNote}</p>
      <nav aria-label="Selection" className={styles.crumbs}>
        <ol>
          {crumbs.map((crumb) => (
            <li key={crumb.level}>
              {crumb.current ? (
                <span aria-current="page">{crumb.label}</span>
              ) : (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => {
                    if (crumb.level === "line") {
                      setSelection((current) => goBack(goBack(current)));
                      if (input.controlledSignal) onSelectSignal?.(null);
                    } else {
                      setSelection((current) => goBack(current));
                    }
                  }}
                >
                  {crumb.label}
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <div className={styles.inspectGrid}>
        <div className={styles.inspectEvidence}>
          {model.emptySignals ? <p role="status">{model.emptySignals}</p> : null}
          {model.readings.length > 0 ? (
            <div role="radiogroup" aria-label={model.vocabulary.reading} className={styles.signalRow}>
              {model.readings.map((reading) => (
                <button
                  key={reading.id}
                  type="button"
                  role="radio"
                  aria-checked={reading.id === selection.signalId}
                  className={styles.barButton}
                  onClick={() => pickSignal(reading.id)}
                >
                  <span>{reading.label}</span>
                  <span className={styles.muted}> {reading.metricKey}</span>
                </button>
              ))}
            </div>
          ) : null}
          {selected ? (
            <p className={styles.reading}>
              {model.readings.find((reading) => reading.id === selected.id)?.label}: {model.readings.find((reading) => reading.id === selected.id)?.value}
              <span className={styles.muted}> · {model.readings.find((reading) => reading.id === selected.id)?.time}</span>
            </p>
          ) : null}
          <EvidenceInspector
            panel={panel}
            signals={input.signals.map((signal) => ({ id: signal.id, name: model.readings.find((reading) => reading.id === signal.id)?.label ?? "Reading" }))}
            onSelectSignal={pickSignal}
            impact={{ state: "idle" }}
            knownIds={[]}
            onSelectAsset={() => {}}
            onShowLine={() => {
              setSelection((current) => ({ ...goBack(goBack(current)), window: current.window }));
              if (input.controlledSignal) onSelectSignal?.(null);
            }}
            onRetry={() => {}}
            offline={false}
            identityHeading={model.vocabulary.equipment}
            subjectNoun={model.vocabulary.equipment.toLowerCase()}
            showImpact={false}
            cursorT={selection.cursorT}
            onPickPoint={(cursorT) => {
              if (selection.signalId) pickCursor(selection.signalId, cursorT);
            }}
          />
        </div>
        <div className={styles.inspectModel}>
          <div role="radiogroup" aria-label="Illustration" className={styles.bar}>
            {(["assembled", "transparent", "exploded"] as const).map((item) => (
              <button
                key={item}
                type="button"
                role="radio"
                aria-checked={activeMode === item}
                className={styles.barButton}
                disabled={item === "exploded" && !model.controls.exploded}
                onClick={() => {
                  if (item === "exploded" && !model.controls.exploded) return;
                  setMode(item);
                  if (item === "assembled") setStored((current) => resetStored(current, input.equipmentId));
                }}
              >
                {item === "assembled" ? "Assembled" : item === "transparent" ? "Transparent" : "Exploded"}
              </button>
            ))}
          </div>
          <p className={styles.muted}>{model.controls.explodedReason}</p>
          {model.controls.archetypeNote ? <p className={styles.muted}>{model.controls.archetypeNote}</p> : null}
          <p className={styles.muted}>{activeMode === "transparent" ? model.transparent : model.stage.reason}</p>
          <label className={styles.homeField}>
            Separation
            <input
              type="range"
              min={0}
              max={10}
              step={1}
              value={step}
              disabled={!model.controls.exploded || activeMode !== "exploded"}
              aria-valuetext={`${step} of 10`}
              onChange={(event) => {
                const next = Number(event.target.value);
                setStored((current) => ({ ...(current.machineId === input.equipmentId ? current : changeMachine(current, input.equipmentId)), step: next }));
              }}
              onKeyDown={(event) => {
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight" && event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                if (!model.controls.exploded || activeMode !== "exploded") return;
                event.preventDefault();
                const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
                setStored((current) => {
                  const session = current.machineId === input.equipmentId ? current : changeMachine(current, input.equipmentId);
                  return { ...session, step: moveStep(session.step, direction) };
                });
              }}
            />
          </label>
          <button
            type="button"
            className={styles.barButton}
            onClick={() => setStored((current) => resetStored(current, input.equipmentId))}
          >
            Reset pose
          </button>
          {model.stage.kind === "webgl" && model.assembly ? (
            <div ref={hostRef} className={styles.webglHost} role="img" aria-label={model.visualization} />
          ) : null}
          {model.stage.kind === "flat" && model.assembly ? (
            <div className={styles.flatStage}>
              {model.assembly.parts.map((part) => {
                const at = worldPosition(model.assembly as NonNullable<typeof model.assembly>, step, part.id) ?? part.restPosition;
                return (
                  <button
                    key={part.id}
                    type="button"
                    className={styles.partBox}
                    data-transparent={activeMode === "transparent" ? "true" : "false"}
                    data-selected={part.id === selection.partId ? "true" : "false"}
                    aria-pressed={part.id === selection.partId}
                    style={{ left: `calc(50% + ${at[0] * 48}px)`, bottom: `calc(16% + ${at[1] * 48}px)` }}
                    onClick={() => pickPart(part.id)}
                  >
                    {part.name}
                  </button>
                );
              })}
            </div>
          ) : null}
          {model.assembly ? (
            <ul className={styles.hotlist}>
              {model.assembly.parts.map((part) => (
                <li key={part.id}>
                  <button type="button" className={styles.textButton} aria-pressed={part.id === selection.partId} onClick={() => pickPart(part.id)}>
                    {part.name}
                  </button>
                  <span className={styles.muted}>
                    {" "}{part.provenance.source} revision {part.provenance.revision}
                    {part.provenance.reviewed ? ", reviewed" : ", not reviewed"}. Parent {part.parentId ?? "none"}.
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className={styles.hotlist}>
              {model.bindings.map((binding) => (
                <li key={binding.partId}>
                  <button type="button" className={styles.textButton} aria-pressed={binding.partId === selection.partId} onClick={() => pickPart(binding.partId)}>
                    {binding.partId}
                  </button>
                  <span className={styles.muted}> Stored binding for {binding.signalId}. Not a measured part.</span>
                </li>
              ))}
            </ul>
          )}
          {model.stage.kind === "groups" ? (
            <ul className={styles.hotlist}>
              {model.groups.map((group) => (
                <li key={group.id}>
                  {group.kind === "rack" ? "Rack" : "Host group"} {group.label}. Members {group.memberIds.join(", ")}.
                  {group.position ? ` Position ${group.position.join(", ")} is on the metadata.` : " No position is on this group."}
                </li>
              ))}
            </ul>
          ) : null}
          {model.vocabulary.industry === "it" ? (
            <ul className={styles.hotlist}>
              {model.hosts.map((host) => (
                <li key={host.id}>{model.vocabulary.equipment} {host.name}. No rack position is stored.</li>
              ))}
            </ul>
          ) : null}
          <p className={styles.muted}>{model.geometryNote}</p>
          {model.canUpload ? (
            <div className={styles.stack}>
              {uploadPhase === "idle" || uploadPhase === "cancelled" ? (
                <button type="button" className={styles.barButton} onClick={() => { setFileName(null); setUploadPhase(beginUpload(true)); }}>
                  Add an image
                </button>
              ) : null}
              {uploadPhase === "privacy" ? (
                <div>
                  <p>The image stays in this browser until you choose it. Opening this notice does not upload it. Cancel sends nothing.</p>
                  <button type="button" className={styles.barButton} onClick={() => setUploadPhase(acknowledgePrivacy(uploadPhase))}>Continue</button>
                  <button type="button" className={styles.barButton} onClick={() => { setFileName(null); if (fileRef.current) fileRef.current.value = ""; setUploadPhase(cancelUpload().phase); }}>Cancel</button>
                </div>
              ) : null}
              {uploadPhase === "choose" || uploadPhase === "review" ? (
                <div>
                  <label className={styles.homeField}>
                    Image
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/*"
                      onChange={(event) => {
                        const name = event.target.files?.[0]?.name ?? "";
                        const next = chooseFile("choose", name);
                        setUploadPhase(next.phase);
                        setFileName(name || null);
                      }}
                    />
                  </label>
                  {uploadPhase === "review" && fileName ? (
                    <p role="status">{fileName} has not been uploaded. Choosing the file did not generate a model.</p>
                  ) : null}
                  <button type="button" className={styles.barButton} onClick={() => { setFileName(null); if (fileRef.current) fileRef.current.value = ""; setUploadPhase(cancelUpload().phase); }}>Cancel</button>
                </div>
              ) : null}
            </div>
          ) : <p className={styles.muted}>Image upload is not offered for this session.</p>}
          {model.canSynthesize ? (
            <button type="button" className={styles.barButton} onClick={requestSynthesize}>Generate illustration</button>
          ) : <p className={styles.muted}>Generate illustration is not offered for this session.</p>}
          {input.candidate ? (
            <button type="button" className={styles.barButton} onClick={acceptCandidate}>Review returned shape</button>
          ) : <p className={styles.muted}>No generated shape has been returned. Nothing is replaced.</p>}
          {candidateNote ? <p role="status">{candidateNote}</p> : null}
        </div>
      </div>
    </section>
  );
}

function resetStored(current: ReturnType<typeof createExplosion>, equipmentId: string) {
  const session = current.machineId === equipmentId ? current : changeMachine(current, equipmentId);
  return resetExplosion(session);
}
