# Monitor precedence

Live values stay on `GET /v1/ops/snapshot`. Equipment edges and manual positions stay on `GET /v1/ops/topology` and `topology_heads` / `topology_placements`. A quiet incident list is not treated as healthy.

First match wins:

1. An open incident stays the primary label during bad quality, a stale sample, a missing sample, or a transport outage. The stale badge is separate and is on only when the sample class is `stale`.
2. No signals means the feed is unconfigured. The label is Observing.
3. A configured feed with a missing, bad, or stale sample, or with transport `offline`, is Unknown. Transport is not rewritten as sample age.
4. A fresh sample with transport up and a valid advisory, or a pending excursion passed into the pure function, is Warning.
5. Normal requires a configured feed, no open incident, a fresh good sample, transport up, and no advisory.

`uncertain` quality on a fresh reading is the advisory flag stored on the snapshot. A pending excursion is covered by the same pure function (`pending_excursion`). The snapshot does not join `rule_state`, because that would be a ninth read past the fixed snapshot query budget. Callers that already know an armed excursion pass the flag in.

Suggested discovery edges are not copied onto the plant graph. Correlated readings do not create edges.
