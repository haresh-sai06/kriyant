# Phase 07 usability check

**Recommendation: simplify.** Simplify the first glance. Keep the floor as the preview picture, and do not make an answer card the default.

This file is the local preview checklist, the picture-only fallback, and the one-page moderator sheet. No participant was present. The note table is blank. The internal rehearsal is a code walk of an isolated fixture. It is not a person’s timing, quote, or mistaken belief.

A single participant would not establish general usability. This session did not have one, so no rate is claimed. The 10-second identification criterion was not observed.

## What was checked

| Check | Result |
| --- | --- |
| Isolated fixture labels itself Simulation | Internal pass. `demoNote(true)` is `Simulation`. `demoNote(false)` is blank |
| Live `/factory` is not labeled Simulation | The page passes `demo={false}`. The twin payload has no simulation flag (G26). Do not use a shared workspace for this check |
| Small warning ahead of a large healthy model | Internal pass. Feeder span 3 is the lead. Hydraulic press span 24 is healthy and is not the lead. Swapping the spans does not change the lead |
| Rising value versus a breach | Internal pass. 6.5 mm/s against 7.5 mm/s, with points from 4 to 6.5, says the limit has not been crossed and the points rise. 8.1 mm/s says the limit has been crossed. A factory record with no sample time and no approved limit says a crossing is not established (G24) |
| Evidence path | Two actions on the path: select the machine, then Inspect selection. Those clicks were not made |
| Back | Internal pass. “Go back” clears the selection. “Show the line” is the pointer control |
| Muted playback | Internal pass. The caption stays when browser speech is unavailable. Nothing is written |
| Disconnected feed | Internal pass. The feeder is still named. The sentence does not say a motor is running |
| Controls | No spatial control in the inventory writes, and none is labeled only Stop, Start, or Run. Stop recording and Stop audio name the microphone and the playback. The dock says these buttons do not start, stop, or connect equipment |
| Participant timing, quote, and belief | Not run. Cells below stay empty |
| Signed-in laptop, ribbon height, live microphone | Not run |

The floor stays mounted. The typed question stays under it. Speech-to-text stays unavailable (G25). Answer-first is not the new default, because a disconnected speech path cannot be the first picture. Floor-first is not treated as proven: no person was timed, and a large reviewed model can still dominate the stage. The lead sentence is there so the named machine is readable before that model is interpreted.

## Local preview checklist

Use a fresh browser profile or a tab with empty `sessionStorage`. Do not point this at a shared organisation. Do not create an account for the check. Do not start a simulator, connect a gateway, or save a workflow.

1. Sign-in is the existing account form. `SessionGate` already owns it. This session did not sign in. There is no second login and no secret setup button.
2. The preview entry is the existing factory URL `/factory?spatial=1`. Classic remains the default. `/factory?spatial=0` or Classic view leaves it. A new tab with no stored flag stays classic.
3. Before anyone else looks, the view must show the word **Simulation**. The live factory page cannot show that word today. Use the internal fixture or the pictures. Do not relabel a live plant.
4. The line opens with nothing selected. The lead names one machine when a supplied warning or an open incident is already on the loaded list. Incidents that are still loading are not shown as zero. Size is not the order.
5. Amber means the warning mark. It is not selection, not hazard paint, and not a running motor. Amber and black stripes on a reviewed model are hazard paint. The stage caption says so when those stripes are drawn.
6. Evidence is Inspect selection after the machine is selected. The sheet is read-only. It does not name a part from vibration (G23).
7. A typed follow-up uses the question field. “Has a limit been crossed?” answers from the current selection, or from the machine named after “on”. Play answer is optional. The microphone does not start by itself, and this dock discards the clip.
8. Dependencies is the presentation button, or the question “Which machines depend on it?”. That question reads links already loaded. It does not call blast radius.
9. Back is “Go back” or Show the line. Classic view returns to the original factory page and does not load the dock.
10. Repeat the attention question once with the smallest machine in warning and the large model healthy. Then mute playback and load a disconnected feed. Ask which control felt like equipment. Any bare Stop, Start, or Run is a priority defect. The current labels are not bare.

Connect a source and Create a workspace are links to the existing home flows. Pressing them does not connect or create anything inside the floor. The destination page still has its own write.

## Picture-only fallback

Use this when the signed-in app is not an approved simulation. Say that these are concept pictures, not the product, not a camera, and not a recording of equipment.

Show only these three, in order, from `/tmp/kriyant-spatial-pack/Pictures/`:

| Picture | Say this | Do not say |
| --- | --- | --- |
| `01-Factory-floor.png` | “This is a concept picture of a line. You just took over this line. What needs your attention?” Wait five seconds. | Do not mention the press. Do not call the picture a live camera. |
| `02-Spoken-answer.png` | “How would you check that? Has a limit been crossed? How would you ask a follow-up?” | Do not treat a drawn answer as the operator’s transcript. |
| `03-Inside-the-machine.png` | “How do you get back? The geometry in this picture is an illustration.” | Do not name a failing part from the drawing. |

`04-Voice-rule.png` and `05-Shift-replay.png` are later phases. Leave them out of this check.

Record the picture walk in the blank table only if a person is actually present and has agreed. This session had no person, so the table stays blank.

## Moderator sheet

Give only the opening. Wait five seconds. Then ask the four questions. Do not demonstrate. Do not mention the press. Stop if the person is unsure about a control that might operate equipment, and record that as a priority defect.

**Opening:** “You just took over this line. What needs your attention?”

**Then:** “How would you check that?” “Has a limit been crossed?” “How would you ask a follow-up?” “How do you get back?”

**Second pass:** smallest machine in warning, large model healthy. Then mute audio. Then a disconnected feed. Ask which part felt like control of actual equipment.

**Permission:** anonymous notes only, and only with permission. No name, account, audio file, or screenshot of a private record.

**Label:** internal rehearsal if you are walking it yourself. Do not fill the result cells from the code report.

### Blank notes

No participant. Do not copy the internal rehearsal into these cells.

| task | actual first action | elapsed seconds | assistance | mistaken belief | quote | proposed fix |
| --- | --- | --- | --- | --- | --- | --- |
| What needs your attention? | | | | | | |
| How would you check that? | | | | | | |
| Has a limit been crossed? | | | | | | |
| How would you ask a follow-up? | | | | | | |
| How do you get back? | | | | | | |
| Smallest warning, large model healthy | | | | | | |
| Muted audio | | | | | | |
| Disconnected feed | | | | | | |
| Which control felt like equipment? | | | | | | |

## Internal rehearsal limits

The code walk used fictional org `org-rehearsal`, feeder `FDR-1` in warning, and a healthy larger `PRS-1`. It wrote nothing. It did not open a microphone or a workspace. Identify-within-10-seconds is null. Evidence remains two actions on the path, not a clicked measurement. Hazard paint and selection stay different colours. The live page still cannot declare a press (G22), show an approved limit (G24), or transcribe speech (G25).

The sentences and two static shots are in `docs/revamp/evidence/phase-07/`. Those shots are the rehearsal page, not `/factory`, and they have no enterprise ribbon.
