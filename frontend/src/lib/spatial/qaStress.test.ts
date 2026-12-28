import test from "node:test";
import assert from "node:assert/strict";
import { SUPPORTED_LANGUAGES, TOTAL_LANGUAGE_COUNT } from "../languages.ts";
import {
  KEYBOARD_JOURNEY_STOPS,
  PERF_TARGETS,
  QA_MATRIX_ENTRIES,
  auditLanguageRegistry,
  formatNumericTelemetry,
  isRtlLanguage,
  resolveVoiceProviderState,
  runFaultInjectionScenarios,
  simulateMountCycles,
  verifyAccessibilityInvariants,
} from "./qaStress.ts";

test("QA matrix covers classic/preview, light/dark, desktop/phone, mfg/IT, roles, freshness, linkage, Studio & Ops", () => {
  const modes = new Set(QA_MATRIX_ENTRIES.map((r) => r.mode));
  const themes = new Set(QA_MATRIX_ENTRIES.map((r) => r.theme));
  const viewports = new Set(QA_MATRIX_ENTRIES.map((r) => r.viewport));
  const industries = new Set(QA_MATRIX_ENTRIES.map((r) => r.industry));
  const roles = new Set(QA_MATRIX_ENTRIES.map((r) => r.role));
  const freshness = new Set(QA_MATRIX_ENTRIES.map((r) => r.freshness));
  const linkage = new Set(QA_MATRIX_ENTRIES.map((r) => r.linkage));
  const groups = new Set(QA_MATRIX_ENTRIES.map((r) => r.surfaceGroup));

  assert.deepEqual([...modes].sort(), ["classic", "preview"]);
  assert.deepEqual([...themes].sort(), ["dark", "light"]);
  assert.deepEqual([...viewports].sort(), ["desktop", "phone"]);
  assert.deepEqual([...industries].sort(), ["it", "manufacturing"]);
  assert.deepEqual([...roles].sort(), ["operator", "reviewer", "technician"]);
  assert.deepEqual([...freshness].sort(), ["fresh", "offline", "stale"]);
  assert.deepEqual([...linkage].sort(), ["linked", "unlinked"]);
  assert.deepEqual([...groups].sort(), ["enterprise", "operations", "studio"]);
});

test("Keyboard-only journey and accessibility invariants hold without WebGL, audio, or mouse", () => {
  assert.equal(KEYBOARD_JOURNEY_STOPS[0], "enterprise-ribbon");
  assert.equal(KEYBOARD_JOURNEY_STOPS[KEYBOARD_JOURNEY_STOPS.length - 1], "shift-handover-replay");

  const noHw = verifyAccessibilityInvariants({
    webglAvailable: false,
    audioAvailable: false,
    pointerAvailable: false,
    reducedMotion: true,
    zoomPercent: 200,
    dialogOpen: true,
    focusTrappedInDialog: true,
    returnFocusTargetId: "spatial-inspect-selection",
  });
  assert.equal(noHw.allCoreActionsAvailable, true);
  assert.equal(noHw.uses2dTextFallback, true);
  assert.equal(noHw.suppressesMotion, true);
  assert.equal(noHw.zoomLayoutSafe, true);
  assert.equal(noHw.dialogFocusValid, true);
  assert.equal(noHw.announcesMeaningfulEventsOnly, true);

  const brokenDialog = verifyAccessibilityInvariants({
    webglAvailable: true,
    audioAvailable: true,
    pointerAvailable: true,
    reducedMotion: false,
    zoomPercent: 100,
    dialogOpen: true,
    focusTrappedInDialog: false,
    returnFocusTargetId: null,
  });
  assert.equal(brokenDialog.dialogFocusValid, false);
});

test("All 23 languages load cleanly, RTL Perso-Arabic detected, fallback voices valid, and UI selection separated from provider verification", () => {
  const audit = auditLanguageRegistry(SUPPORTED_LANGUAGES);
  assert.equal(audit.totalLoaded, TOTAL_LANGUAGE_COUNT);
  assert.equal(audit.totalLoaded, 23);
  assert.equal(audit.nativeTtsCount, 11);
  assert.equal(audit.fallbackTtsCount, 12);
  assert.equal(audit.allFallbacksValid, true);
  assert.equal(audit.hasEnglish, true);
  assert.equal(audit.hasTamil, true);
  assert.deepEqual(audit.rtlCodes.sort(), ["ks-IN", "sd-IN", "ur-IN"]);

  const urdu = SUPPORTED_LANGUAGES.find((l) => l.code === "ur-IN")!;
  assert.equal(isRtlLanguage(urdu), true);
  const urduFallback = resolveVoiceProviderState(urdu, true, false);
  assert.equal(urduFallback.direction, "rtl");
  assert.equal(urduFallback.usedFallbackVoice, true);
  assert.equal(urduFallback.effectiveTtsCode, "hi-IN");
  assert.equal(urduFallback.uiSelectedOnly, true);
  assert.equal(urduFallback.providerVerified, false);

  const tamil = SUPPORTED_LANGUAGES.find((l) => l.code === "ta-IN")!;
  const missingProvider = resolveVoiceProviderState(tamil, false, false);
  assert.equal(missingProvider.textFallbackOnly, true);
  assert.equal(missingProvider.effectiveTtsCode, null);

  // Numeric precision, sign, and ASCII chart digits stay exact
  const neg = formatNumericTelemetry(-12.345, "°C", 2);
  assert.equal(neg.formatted, "-12.35 °C");
  assert.equal(neg.sign, "-");
  assert.equal(neg.asciiDigitsOnly, true);

  const pos = formatNumericTelemetry(4.5, "mm/s", 1);
  assert.equal(pos.formatted, "4.5 mm/s");
  assert.equal(pos.sign, "+");
});

test("10-cycle mount/unmount lifecycle stays within performance and cleanup targets", () => {
  assert.equal(PERF_TARGETS.usableTextBeforeModel, true);
  assert.equal(PERF_TARGETS.maxActiveRenderersPerStage, 1);

  const sim = simulateMountCycles(10);
  assert.equal(sim.cyclesRun, 10);
  assert.equal(sim.activeCanvasesAfterCleanup, 0);
  assert.equal(sim.activeListenersAfterCleanup, 0);
  assert.equal(sim.openAudioTracksAfterCleanup, 0);
  assert.equal(sim.animationLoopsWhileHidden, 0);
  assert.equal(sim.requestsPerMinuteHidden, 0);
  assert.equal(sim.leakedAfterCycles, false);
});

test("All 12 fault-injection scenarios pass with zero server-side activity when preview is disabled", () => {
  const outcomes = runFaultInjectionScenarios();
  assert.equal(outcomes.length, 12);
  for (const o of outcomes) {
    assert.equal(o.passed, true, `Fault scenario failed: ${o.id}`);
    assert.equal(o.serverActivityCount, 0, `Unexpected server activity in ${o.id}`);
  }
});
