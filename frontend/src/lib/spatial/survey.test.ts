import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { demoNote } from "./floor.ts";
import {
  NOTE_COLUMNS,
  OPENING,
  PARTICIPANT_PRESENT,
  RECOMMENDATION,
  REHEARSAL_KIND,
  TASKS,
  blankNotes,
  internalRehearsal,
} from "./survey.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../../../..");

test("the internal rehearsal names the small warning and does not invent a participant", () => {
  assert.equal(PARTICIPANT_PRESENT, false);
  assert.equal(REHEARSAL_KIND, "internal");
  const notes = blankNotes();
  assert.equal(notes.length, TASKS.length);
  for (const row of notes) {
    assert.equal(row["actual first action"], "");
    assert.equal(row["elapsed seconds"], "");
    assert.equal(row.assistance, "");
    assert.equal(row["mistaken belief"], "");
    assert.equal(row.quote, "");
    assert.equal(row["proposed fix"], "");
  }
  assert.deepEqual(Object.keys(notes[0] ?? {}), [...NOTE_COLUMNS]);

  const report = internalRehearsal();
  assert.equal(report.participantPresent, false);
  assert.equal(report.simulationLabel, "Simulation");
  assert.equal(report.simulationLabel, demoNote(true));
  assert.equal(demoNote(false), null);
  assert.equal(report.sharedWorkspaceMutated, false);
  assert.equal(report.opening, OPENING);
  assert.equal(report.waitSeconds, 5);
  assert.match(report.doNotMention, /press/);
  assert.equal(report.scene.attentionId, "fdr-1");
  assert.equal(report.scene.attentionName, "Feeder");
  assert.notEqual(report.scene.attentionId, report.scene.largerHealthyId);
  assert.equal(report.scene.priorityIgnoresSpan, true);
  assert.equal(report.scene.evidenceActions, 2);
  assert.equal(report.scene.riseIsNotBreach, true);
  assert.equal(report.scene.breachIsNamed, true);
  assert.match(report.scene.limitText, /has not been crossed/);
  assert.match(report.scene.limitText, /recorded points rise/);
  assert.match(report.scene.breachText, /has been crossed/);
  assert.doesNotMatch(report.scene.breachText, /has not been crossed/);
  assert.equal(report.scene.dependencyNamesOtherMachine, true);
  assert.equal(report.scene.backClears, true);
  assert.equal(report.scene.mutedCaptionKept, true);
  assert.equal(report.scene.disconnectedNamesAttention, true);
  assert.equal(report.scene.disconnectedDoesNotSayRunning, true);
  assert.deepEqual(report.scene.writes, []);
  assert.deepEqual(report.ambiguousControls, []);
  assert.equal(report.criteria.identifySecondsObserved, null);
  assert.equal(report.criteria.evidenceActionsOnPath, 2);
  assert.equal(report.recommendation.choice, "simplify");
  assert.match(report.scene.hazardCaption, /hazard paint, not a warning/);
  assert.equal(report.coldEntry.find((step) => step.id === "login")?.verified, "not-run");
  assert.equal(report.coldEntry.find((step) => step.id === "preview")?.verified, "internal");
  assert.equal(report.controls.every((item) => item.writes === false && item.operatesEquipment === false), true);
});

test("the live factory page is not labeled Simulation and the survey does not invent a person", () => {
  const page = readFileSync(join(here, "../../app/factory/page.tsx"), "utf8");
  const dock = readFileSync(join(here, "../../components/spatial/VoiceDock.tsx"), "utf8");
  const floor = readFileSync(join(here, "../../components/spatial/SpatialFloor.tsx"), "utf8");
  const survey = readFileSync(join(root, "docs/revamp/SURVEY.md"), "utf8");
  assert.match(page, /demo=\{false\}/);
  assert.match(page, /warning: false/);
  assert.match(page, /classSource: "unavailable"/);
  assert.match(dock, /do not start, stop, or connect equipment/);
  assert.match(dock, /Stop recording/);
  assert.match(dock, /Stop audio/);
  assert.doesNotMatch(dock, />\s*Stop\s*</);
  assert.match(floor, /styles\.priority/);
  assert.match(survey, /Simulation/);
  assert.match(survey, new RegExp(OPENING.replace(/[?]/g, "\\?")));
  assert.match(survey, /Do not mention the press/);
  assert.match(survey, /internal/);
  assert.match(survey, /No participant/);
  assert.match(survey, /simplify/i);
  assert.match(survey, /01-Factory-floor\.png/);
  assert.match(survey, /actual first action/);
  assert.match(survey, /elapsed seconds/);
  assert.match(survey, /mistaken belief/);
  for (const column of NOTE_COLUMNS) assert.match(survey, new RegExp(column.replace(/ /g, " ")));
  assert.doesNotMatch(survey, /elapsed seconds \| [1-9]/);
  assert.doesNotMatch(survey, /Participant said|The friend selected|quote: "/);
});
