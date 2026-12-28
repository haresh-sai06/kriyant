# Advisory analytics

Phase 11 evaluates trend-to-limit forecasts and robust deviation in `worker.advisory`. The excursion worker and the mock ERP path do not read these results. A statistical deviation does not open an incident or enqueue a ticket.

This is not an equipment-failure probability and not a remaining-life estimate. `fitR2` is the ordinary-least-squares coefficient of determination. It is not a confidence score.

## Demonstration window

Configuration version `advisory-demo-1` is a fixed demo, not validated plant behavior.

| Gate | Value |
| --- | --- |
| Prior baseline | 60 good points |
| Baseline coverage | at least 90% of the cadence slots in that span |
| Current window | the next 24 good points, separate from the baseline |
| Cadence | 5 seconds |
| Expected baseline elapsed | 295 seconds, `(60 - 1) × 5` |
| Expected current elapsed | 115 seconds, `(24 - 1) × 5` |
| Gap | a gap greater than 10 seconds starts a new window |
| Robust score | `0.6745 × (value - median) / MAD` |
| Demo advisory | 3 consecutive absolute scores above 3.5 |
| Hysteresis | clear when the absolute score drops below 2 |
| Cooldown | 60 seconds after clear |
| Fit gate | R² at least 0.7 |
| Horizon | no longer than the observed trend window |
| Minimum slope | `0.0001` per second in the signal unit |
| Event match tolerance | 15 seconds, synthetic walk-forward only |

Required points are counted only when they are confirmed, good, finite, in time order, in a compatible unit, and in one operating mode. Production and idle are never combined. Features at an as-of time ignore later samples. Replay rows (`sample_extensions.origin = replay`) are omitted from live statistics. Replay itself is stored on the revision and does not write samples.

A zero MAD returns `insufficient_variation`. No resolution is substituted to force a score. The baseline freezes while a deviation advisory is active so later anomalous points do not redefine the median. Changed mode, learning (`N of 60 baseline readings collected`), insufficient history, a flat line, stale samples, and invalid units are separate reason codes.

## Forecast

For an upward limit the worker emits a crossing only when the latest value is still below the approved limit, the slope is positive and above the minimum, coverage and R² pass, and `(limit - latest) / slope` falls inside the observed window. `Already above limit` is its own reason and has no estimate. Flat, noisy, downward, and out-of-horizon results abstain.

The stored row keeps the as-of time, validity, mode, connection, binding revision, profile revision, model revision `advisory-demo-1`, baseline bounds, slope, fit, estimate, and reason. The same watermark and reason do not insert a second row. Disconnect, a mapping revision change, or a profile revision change invalidates valid live rows. A sample older than `signals.stale_after_s` is `stale` and the crossing estimate is cleared, so it leaves the live list.

Cycle aggregation requires a confirmed cycle-marker signal. Without one the reason text is `Needs cycle signal`. Only cycles with both a start and an end are aggregated. Coverage is the share of measure samples inside those complete cycles.

## Approval

An advisory graph is compiled only when it has no sustained-above branch. `worker.advisory` runs after the same submit and independent-reviewer approval used for excursion revisions. The confirmation states that activation does not open an incident, enqueue a ticket, or write to a machine. The excursion worker does not gain a version from that approval.

`GET /v1/ops/predictions` and `GET /v1/ops/assets/{id}/predictions` return the caller's line. `latest` is the newest live row per asset, signal, and kind. `history` keeps abstentions and invalidated rows. `live` keeps a current valid crossing or an active robust advisory only.

## Walk-forward

`walk_forward` scores each prefix with no later observation. On synthetic fixtures it counts eligible windows (full baseline and current window), abstentions, false crossing alerts, missed crossings, and the mean absolute time error for estimates within 15 seconds of a labelled event. The report sets `synthetic` true and `realValidation` false. Those figures are not plant validation.
