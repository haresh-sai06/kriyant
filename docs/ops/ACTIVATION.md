# Activation boundary

The native worker (`worker/excursion.py`) is the only runtime for this phase.

- A sample counts only when quality is `good` and the value is strictly above the approved limit.
- A gap greater than 15 seconds clears the clock. A gap of exactly 15 seconds does not.
- Equality, a lower value, `bad`, and `uncertain` clear the clock.
- The duration is the elapsed time from the first sample of the current stretch. 299 seconds does not open. 300 seconds does when the duration is 300.
- One open incident disarms the clock until that incident is closed and a later good reading is at or below the limit.
- Replay uses the same decisions on a virtual clock. It does not write samples, incidents, rule state, or the outbox.
- Activation sets `rule_state.last_event_at` to the later of the current UTC time and the newest stored sample. `high_since` is empty. Samples at or before that watermark are not evaluated, including history that would already have qualified.
- The first sample after the watermark starts a new clock. If it arrives more than 15 seconds later, the worker records a gap and then that sample may start the clock.
- An open incident on the same signal leaves the new rule disarmed. Existing incidents, owners, and outbox rows are not rewritten.
- Rollback adds a new deployment row and moves the watermark forward. It does not edit the pipeline revision body or the old deployment row's revision pointer.
- Disable pauses the agent and version. It does not close incidents.
- Advisory blocks are listed and not executed.
