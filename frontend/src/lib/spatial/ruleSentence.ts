/**
 * Phase 11 — Make a spoken rule editable as a sentence.
 *
 * Pure, deterministic lossless parser/serializer, voice transcript reviewer,
 * timeline explainer, and view-switch guard for:
 *  - Operations pipelines (/ops/pipelines/[id])
 *  - Enterprise Agent Studio workflows (/agent-studio, /agent)
 *
 * No fetch, no submit, no activation, and no graph regeneration on view switch.
 */

import type { PreviewPreference } from "./preview.ts";

export type SupportedOperator = ">" | ">=" | "<" | "<=";

export type SupportedActionKind = "incident" | "mock_erp" | "notify";

export interface SimpleOpsNode {
  id: string;
  kind: string;
  signalId?: string;
  limitValue?: number | string;
  unit?: string;
  operator?: string;
  durationS?: number;
  gapS?: number;
  qualityPolicy?: string;
  operatingMode?: string;
  [key: string]: unknown;
}

export interface SimpleOpsEdge {
  from: string;
  to: string;
  [key: string]: unknown;
}

export interface SimpleOpsGraph {
  nodes: SimpleOpsNode[];
  edges: SimpleOpsEdge[];
}

export interface OpsRuleContext {
  assetLabel: string;
  signalLabel: string;
  boundUnit: string;
  source?: string;
  approvalStatus?: string;
  revision?: number | null;
  readOnly?: boolean;
}

export interface ParsedOpsSentenceSupported {
  readonly supported: true;
  readonly source: string;
  readonly assetLabel: string;
  readonly signalId: string;
  readonly signalLabel: string;
  readonly unit: string;
  readonly operator: SupportedOperator;
  readonly thresholdValue: number;
  readonly durationSeconds: number;
  readonly actions: readonly SupportedActionKind[];
  readonly qualityPolicy: string;
  readonly continuityGapSeconds: number;
  readonly operatingMode: string | null;
  readonly approvalStatus: string;
  readonly revision: number | null;
  readonly sustainedNodeId: string;
  readonly sourceNodeId: string;
  readonly actionNodeIds: readonly string[];
}

export interface ParsedOpsSentenceUnsupported {
  readonly supported: false;
  readonly reason: string;
  readonly summary: string;
  readonly nodeCount: number;
  readonly edgeCount: number;
}

export type ParsedOpsSentence = ParsedOpsSentenceSupported | ParsedOpsSentenceUnsupported;

export interface SentenceEditPatch {
  readonly operator?: SupportedOperator;
  readonly thresholdValue?: number | null;
  readonly unit?: string;
  readonly durationSeconds?: number;
  readonly actions?: readonly SupportedActionKind[];
}

export interface ApplySentenceResult {
  readonly ok: boolean;
  readonly graph?: SimpleOpsGraph;
  readonly error?: string;
}

export interface EnterpriseSimpleWorkflow {
  id: string;
  name: string;
  description: string;
  instruction: string;
  language: string;
  assetId: string;
  signal: string;
  durationSeconds: number;
  thresholdRef: string;
  status: string;
  version: string;
  requiresApproval: boolean;
  requiresEngineerLimitApproval: boolean;
  nodes: Array<{ id: string; type?: string; label?: string; [key: string]: unknown }>;
  edges: Array<{ id?: string; source?: string; target?: string; [key: string]: unknown }>;
  [key: string]: unknown;
}

export interface VoiceRuleDraftInput {
  readonly transcript: string;
  readonly language: string;
  readonly reviewed: boolean;
  readonly providerUsed: string | null;
  readonly availableSignals: readonly { id: string; label: string; unit: string }[];
}

export interface VoiceRuleDraftReview {
  readonly canApplyDraft: boolean;
  readonly isQuestionOnly: boolean;
  readonly providerLabel: string;
  readonly preservedTranscript: string;
  readonly resolvedSignalId: string | null;
  readonly unresolvedReferences: readonly string[];
  readonly clarifyingQuestions: readonly string[];
  readonly reason: string | null;
}

export interface TimelineEvent {
  readonly id: string;
  readonly label: string;
  readonly durationSeconds: number;
  readonly triggered: boolean;
  readonly resetReason: string | null;
  readonly category: "short-spike" | "sustained-excursion" | "dropped-sample" | "recorded-window";
}

export interface RuleTimelineModel {
  readonly kind: "illustration" | "recorded-replay";
  readonly badge: "Illustration" | "Recorded replay";
  readonly evaluatorExplanation: string;
  readonly windowLabel: string;
  readonly events: readonly TimelineEvent[];
}

export interface RuleViewSession {
  readonly viewMode: "sentence" | "advanced";
  readonly dirty: boolean;
  readonly abandonWarning: boolean;
  readonly submitted: false;
  readonly activated: false;
}

export interface RevisionDiffEntry {
  readonly field: string;
  readonly before: string;
  readonly after: string;
}

const VALID_OPERATORS = new Set<SupportedOperator>([">", ">=", "<", "<="]);
const NATIVE_ACTION_KINDS = new Set<SupportedActionKind>(["incident", "mock_erp", "notify"]);
const ALLOWED_SIMPLE_KINDS = new Set<string>([
  "signal_source",
  "quality_gate",
  "sustained_above",
  "incident",
  "mock_erp",
  "notify",
]);

export const NATIVE_CONTINUITY_GAP_SECONDS = 10;

export function shouldMountRuleSentence(pathname: string, preference: PreviewPreference): boolean {
  if (preference !== "preview") return false;
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/agent-studio" || normalized === "/agent") return true;
  if (normalized.startsWith("/ops/pipelines/") && normalized.length > "/ops/pipelines/".length) {
    return true;
  }
  return false;
}

/**
 * Formats a canonical numeric wire value for local display without mutating the wire value.
 */
export function formatLocalDecimal(value: number, locale = "en-IN"): string {
  if (!Number.isFinite(value)) return "";
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits: 4, useGrouping: false }).format(value);
  } catch {
    return String(value);
  }
}

/**
 * Parses a localized decimal string (supports comma or dot decimal separator) into a canonical finite number.
 */
export function parseLocalDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  // If only one comma and no dot, treat comma as decimal separator (e.g., "7,5" -> 7.5)
  const normalized =
    cleaned.includes(",") && !cleaned.includes(".")
      ? cleaned.replace(",", ".")
      : cleaned.replace(/,/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

export function operatorToPhrase(op: SupportedOperator): string {
  switch (op) {
    case ">":
      return "stays strictly above";
    case ">=":
      return "stays at or above";
    case "<":
      return "stays strictly below";
    case "<=":
      return "stays at or below";
  }
}

export function actionToPhrase(action: SupportedActionKind): string {
  switch (action) {
    case "incident":
      return "open an incident";
    case "mock_erp":
      return "create a draft ERP notification";
    case "notify":
      return "notify the shift lead";
  }
}

export function renderPlainSentence(parsed: ParsedOpsSentenceSupported, locale = "en-IN"): string {
  const val = formatLocalDecimal(parsed.thresholdValue, locale);
  const mins = parsed.durationSeconds % 60 === 0
    ? `${parsed.durationSeconds / 60} ${parsed.durationSeconds === 60 ? "minute" : "minutes"}`
    : `${parsed.durationSeconds} seconds`;
  const actionsText = parsed.actions.map(actionToPhrase).join(" and ");
  return `If ${parsed.signalLabel} ${operatorToPhrase(parsed.operator)} ${val} ${parsed.unit} for ${mins}, ${actionsText}.`;
}

/**
 * Lossless parser from a supported simple Operations pipeline graph to an editable sentence.
 * Any unrecognized node, multiple branches, compound condition, or missing limit/operator
 * returns supported: false so the complex graph is never flattened.
 */
export function parseOpsGraphToSentence(
  graph: SimpleOpsGraph,
  context: OpsRuleContext,
): ParsedOpsSentence {
  const nodes = graph.nodes ?? [];
  const edges = graph.edges ?? [];

  const summary = `${nodes.length} steps, ${edges.length} links`;

  for (const node of nodes) {
    if (!ALLOWED_SIMPLE_KINDS.has(node.kind)) {
      return {
        supported: false,
        reason: `Step "${node.kind}" is outside the simple sentence model. Open in the advanced graph editor.`,
        summary,
        nodeCount: nodes.length,
        edgeCount: edges.length,
      };
    }
  }

  const sources = nodes.filter((n) => n.kind === "signal_source");
  const gates = nodes.filter((n) => n.kind === "quality_gate");
  const sustained = nodes.filter((n) => n.kind === "sustained_above");
  const actionNodes = nodes.filter((n) => NATIVE_ACTION_KINDS.has(n.kind as SupportedActionKind));

  if (sources.length !== 1 || gates.length !== 1 || sustained.length !== 1 || actionNodes.length === 0) {
    return {
      supported: false,
      reason: "Multiple branches or compound conditions detected. Sentence view stays read-only to avoid flattening the graph.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  const src = sources[0];
  const gate = gates[0];
  const sus = sustained[0];

  // Verify linear spine: signal_source -> quality_gate -> sustained_above -> actions
  const hasSrcToGate = edges.some((e) => e.from === src.id && e.to === gate.id);
  const hasGateToSus = edges.some((e) => e.from === gate.id && e.to === sus.id);
  if (!hasSrcToGate || !hasGateToSus) {
    return {
      supported: false,
      reason: "Graph order does not match signal_source -> quality_gate -> sustained_above. Use advanced editor.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  // Order actions by outgoing edge order from sustained_above (or node order if chained)
  const orderedActionNodes: SimpleOpsNode[] = [];
  const seen = new Set<string>();
  for (const edge of edges) {
    if (edge.from === sus.id) {
      const target = actionNodes.find((a) => a.id === edge.to);
      if (target && !seen.has(target.id)) {
        seen.add(target.id);
        orderedActionNodes.push(target);
      }
    }
  }
  // Support chained actions (e.g. incident -> mock_erp)
  let added = true;
  while (added) {
    added = false;
    for (const prev of [...orderedActionNodes]) {
      for (const edge of edges) {
        if (edge.from === prev.id) {
          const target = actionNodes.find((a) => a.id === edge.to);
          if (target && !seen.has(target.id)) {
            seen.add(target.id);
            orderedActionNodes.push(target);
            added = true;
          }
        }
      }
    }
  }

  if (orderedActionNodes.length !== actionNodes.length) {
    return {
      supported: false,
      reason: "Disconnected or branched action nodes cannot be flattened into one sentence.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  // Never silently assume operator or invent missing limit
  const rawOp = sus.operator ?? (sus.kind === "sustained_above" && sus.explicitStrictAbove === true ? ">" : null);
  if (!rawOp || !VALID_OPERATORS.has(rawOp as SupportedOperator)) {
    return {
      supported: false,
      reason: "Comparison operator is missing or unsupported. Never silently assume greater-than.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  const rawLimit = sus.limitValue;
  const parsedLimit =
    typeof rawLimit === "number"
      ? rawLimit
      : typeof rawLimit === "string" && rawLimit.trim() !== ""
        ? Number(rawLimit)
        : Number.NaN;
  if (!Number.isFinite(parsedLimit)) {
    return {
      supported: false,
      reason: "Threshold value is missing. Never invent a limit.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  const durationS = typeof sus.durationS === "number" && Number.isInteger(sus.durationS) && sus.durationS > 0
    ? sus.durationS
    : null;
  if (durationS === null) {
    return {
      supported: false,
      reason: "Exact sustained duration in seconds is missing or invalid.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  const signalId = String(src.signalId ?? "").trim();
  if (!signalId) {
    return {
      supported: false,
      reason: "Signal ID is missing on signal_source.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  const unit = String(sus.unit ?? context.boundUnit ?? "").trim();
  if (!unit) {
    return {
      supported: false,
      reason: "Bound signal unit is missing.",
      summary,
      nodeCount: nodes.length,
      edgeCount: edges.length,
    };
  }

  return {
    supported: true,
    source: context.source ?? "ops-pipeline",
    assetLabel: context.assetLabel,
    signalId,
    signalLabel: context.signalLabel || signalId,
    unit,
    operator: rawOp as SupportedOperator,
    thresholdValue: parsedLimit,
    durationSeconds: durationS,
    actions: orderedActionNodes.map((n) => n.kind as SupportedActionKind),
    qualityPolicy: String(gate.qualityPolicy ?? "good_only"),
    continuityGapSeconds: typeof sus.gapS === "number" ? sus.gapS : NATIVE_CONTINUITY_GAP_SECONDS,
    operatingMode: typeof sus.operatingMode === "string" ? sus.operatingMode : null,
    approvalStatus: context.approvalStatus ?? "draft",
    revision: context.revision ?? null,
    sustainedNodeId: sus.id,
    sourceNodeId: src.id,
    actionNodeIds: orderedActionNodes.map((n) => n.id),
  };
}

/**
 * Applies a sentence edit back to the canonical Ops graph in-place without losing
 * untouched node metadata, edges, quality/continuity policy, mode, or action order.
 */
export function applySentenceToOpsGraph(
  graph: SimpleOpsGraph,
  parsed: ParsedOpsSentenceSupported,
  patch: SentenceEditPatch,
  context: OpsRuleContext,
): ApplySentenceResult {
  if (context.readOnly) {
    return { ok: false, error: "Read-only operator permissions: rule edits are not permitted." };
  }

  if (patch.unit !== undefined && patch.unit.trim() !== context.boundUnit.trim()) {
    return {
      ok: false,
      error: `Unit mismatch: rule edit used "${patch.unit}" but bound signal requires "${context.boundUnit}".`,
    };
  }

  if (patch.operator !== undefined && !VALID_OPERATORS.has(patch.operator)) {
    return { ok: false, error: `Unsupported comparison operator: ${patch.operator}` };
  }

  if (patch.thresholdValue !== undefined) {
    if (patch.thresholdValue === null || !Number.isFinite(patch.thresholdValue)) {
      return { ok: false, error: "Threshold value must be a finite number; missing limits are never invented." };
    }
  }

  if (patch.durationSeconds !== undefined) {
    if (!Number.isInteger(patch.durationSeconds) || patch.durationSeconds <= 0) {
      return { ok: false, error: "Duration must be a positive integer number of seconds." };
    }
  }

  const nextNodes = graph.nodes.map((node) => {
    if (node.id === parsed.sustainedNodeId) {
      return {
        ...node,
        operator: patch.operator ?? parsed.operator,
        limitValue: patch.thresholdValue ?? parsed.thresholdValue,
        durationS: patch.durationSeconds ?? parsed.durationSeconds,
        unit: context.boundUnit,
      };
    }
    return { ...node };
  });

  const nextEdges = graph.edges.map((edge) => ({ ...edge }));

  return {
    ok: true,
    graph: {
      nodes: nextNodes,
      edges: nextEdges,
    },
  };
}

/**
 * Lossless round-trip helper for simple Enterprise workflows on /agent-studio.
 * Retains untouched metadata, versions, and governance approval flags.
 */
export function applySentenceToEnterpriseWorkflow(
  workflow: EnterpriseSimpleWorkflow,
  patch: { durationSeconds?: number; thresholdRef?: string; readOnly?: boolean },
): { ok: boolean; workflow?: EnterpriseSimpleWorkflow; error?: string } {
  if (patch.readOnly) {
    return { ok: false, error: "Read-only permissions: cannot edit workflow." };
  }
  if (patch.durationSeconds !== undefined && (!Number.isInteger(patch.durationSeconds) || patch.durationSeconds <= 0)) {
    return { ok: false, error: "Duration must be a positive integer in seconds." };
  }
  return {
    ok: true,
    workflow: {
      ...workflow,
      durationSeconds: patch.durationSeconds ?? workflow.durationSeconds,
      thresholdRef: patch.thresholdRef ?? workflow.thresholdRef,
      nodes: workflow.nodes.map((n) => ({ ...n })),
      edges: workflow.edges.map((e) => ({ ...e })),
    },
  };
}

const QUESTION_PREFIXES = /^(what|why|how|when|which|is|are|show|tell|explain|enna|epdi|ethu|என்ன|ஏன்|எப்படி)\b/i;

/**
 * Reviews a spoken/typed rule transcript before any draft creation.
 * - Requires explicit reviewed === true.
 * - Never invokes rule creation merely to answer a question.
 * - Preserves Tamil / Tanglish / native script verbatim.
 * - Highlights unresolved signal references and asks targeted questions.
 */
export function reviewVoiceRuleDraft(input: VoiceRuleDraftInput): VoiceRuleDraftReview {
  const preservedTranscript = input.transcript.trim();
  const providerLabel = input.providerUsed ? `Speech provider: ${input.providerUsed}` : "No external speech provider used";

  if (!preservedTranscript) {
    return {
      canApplyDraft: false,
      isQuestionOnly: false,
      providerLabel,
      preservedTranscript,
      resolvedSignalId: null,
      unresolvedReferences: [],
      clarifyingQuestions: ["Speak or type a rule statement to review."],
      reason: "Transcript is empty.",
    };
  }

  const isQuestionOnly =
    preservedTranscript.endsWith("?") ||
    (QUESTION_PREFIXES.test(preservedTranscript) && !/\b(if|when|alert|incident|notify|rule|trigger|என்றால்|அலர்ட்)\b/i.test(preservedTranscript));

  if (isQuestionOnly) {
    return {
      canApplyDraft: false,
      isQuestionOnly: true,
      providerLabel,
      preservedTranscript,
      resolvedSignalId: null,
      unresolvedReferences: [],
      clarifyingQuestions: [],
      reason: "This looks like a question, not a rule. No rule-creation endpoint will be called.",
    };
  }

  const lower = preservedTranscript.toLowerCase();
  const matchedSignal = input.availableSignals.find(
    (sig) =>
      lower.includes(sig.id.toLowerCase()) ||
      lower.includes(sig.label.toLowerCase()),
  );

  const unresolvedReferences: string[] = [];
  const clarifyingQuestions: string[] = [];

  if (!matchedSignal) {
    unresolvedReferences.push("signal");
    const choices = input.availableSignals.map((s) => `${s.label} (${s.unit})`).join(", ");
    clarifyingQuestions.push(
      choices
        ? `Which bound signal should this rule watch? Available: ${choices}.`
        : "Which bound signal should this rule watch?",
    );
  }

  const hasNumber = /\d+([.,]\d+)?/.test(preservedTranscript);
  if (!hasNumber) {
    unresolvedReferences.push("threshold");
    clarifyingQuestions.push("What exact threshold value should trigger this rule?");
  }

  if (!input.reviewed) {
    return {
      canApplyDraft: false,
      isQuestionOnly: false,
      providerLabel,
      preservedTranscript,
      resolvedSignalId: matchedSignal?.id ?? null,
      unresolvedReferences,
      clarifyingQuestions,
      reason: "Explicit transcript review is required before applying a voice rule draft.",
    };
  }

  return {
    canApplyDraft: unresolvedReferences.length === 0,
    isQuestionOnly: false,
    providerLabel,
    preservedTranscript,
    resolvedSignalId: matchedSignal?.id ?? null,
    unresolvedReferences,
    clarifyingQuestions,
    reason: unresolvedReferences.length > 0 ? "Resolve highlighted references before applying draft." : null,
  };
}

/**
 * Builds the pre-replay "Illustration" timeline or post-replay "Recorded replay" timeline.
 * Distinguishes a 4-minute spike, 5-minute sustained excursion, and a dropped sample (> gapS).
 */
export function buildRuleTimeline(params: {
  durationSeconds: number;
  continuityGapSeconds: number;
  replay?: {
    windowLabel: string;
    events: readonly TimelineEvent[];
  } | null;
}): RuleTimelineModel {
  const { durationSeconds, continuityGapSeconds, replay } = params;
  const explanation = `The native evaluator requires good-quality samples continuously for ${durationSeconds}s. A drop below limit or a gap greater than ${continuityGapSeconds}s resets the sustained timer to 0.`;

  if (replay) {
    return {
      kind: "recorded-replay",
      badge: "Recorded replay",
      evaluatorExplanation: explanation,
      windowLabel: replay.windowLabel,
      events: replay.events,
    };
  }

  const shortSpikeSec = Math.max(60, durationSeconds - 60);
  return {
    kind: "illustration",
    badge: "Illustration",
    evaluatorExplanation: explanation,
    windowLabel: "Example illustration (run replay for recorded plant data)",
    events: [
      {
        id: "ill-short-spike",
        label: `${Math.round(shortSpikeSec / 60)}-minute spike (${shortSpikeSec}s)`,
        durationSeconds: shortSpikeSec,
        triggered: false,
        resetReason: `Returned below limit before ${durationSeconds}s — timer reset.`,
        category: "short-spike",
      },
      {
        id: "ill-sustained",
        label: `${Math.round(durationSeconds / 60)}-minute sustained excursion (${durationSeconds}s)`,
        durationSeconds,
        triggered: true,
        resetReason: null,
        category: "sustained-excursion",
      },
      {
        id: "ill-dropped-sample",
        label: `Dropped sample (gap > ${continuityGapSeconds}s)`,
        durationSeconds: Math.round(durationSeconds * 0.8),
        triggered: false,
        resetReason: `Sample gap exceeded ${continuityGapSeconds}s — continuity policy reset the timer.`,
        category: "dropped-sample",
      },
    ],
  };
}

/**
 * Safe view switch between sentence and advanced editors.
 * Preserves dirty state, never regenerates the graph, never submits, and never activates.
 */
export function switchRuleView(
  session: RuleViewSession,
  target: "sentence" | "advanced",
): RuleViewSession {
  return {
    viewMode: target,
    dirty: session.dirty,
    abandonWarning: false,
    submitted: false,
    activated: false,
  };
}

export function requestAbandonDraft(session: RuleViewSession): RuleViewSession {
  return {
    ...session,
    abandonWarning: session.dirty,
    submitted: false,
    activated: false,
  };
}

export function compareRuleRevisions(
  before: ParsedOpsSentenceSupported,
  after: ParsedOpsSentenceSupported,
): RevisionDiffEntry[] {
  const diffs: RevisionDiffEntry[] = [];
  if (before.signalId !== after.signalId) {
    diffs.push({ field: "signalId", before: before.signalId, after: after.signalId });
  }
  if (before.operator !== after.operator) {
    diffs.push({ field: "operator", before: before.operator, after: after.operator });
  }
  if (before.thresholdValue !== after.thresholdValue) {
    diffs.push({
      field: "thresholdValue",
      before: `${before.thresholdValue} ${before.unit}`,
      after: `${after.thresholdValue} ${after.unit}`,
    });
  }
  if (before.durationSeconds !== after.durationSeconds) {
    diffs.push({
      field: "durationSeconds",
      before: `${before.durationSeconds}s`,
      after: `${after.durationSeconds}s`,
    });
  }
  const beforeAct = before.actions.join(" -> ");
  const afterAct = after.actions.join(" -> ");
  if (beforeAct !== afterAct) {
    diffs.push({ field: "actions", before: beforeAct, after: afterAct });
  }
  return diffs;
}
