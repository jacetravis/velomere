# Solace voice latency ledger

No transcript, journal, or card text is stored with these timings.

## Stage A — measurement

- Opaque turn ids and monotonic stage marks live in `src/lib/solace/latency.ts`.
- The developer workbench shows median, p90, and p95 for the recorded sitting.
- Server durations come back as numbers: auth, quota, journal, library, resonance, reference, prompt, provider, secondary, validate.
- These are not a claim that the spoken reply is faster until a sitting records them.

## Stage B — buffered path

- A reliable speech-end with a settled final transcript waits 22% of the silence setting, clamped to 800–1800ms, and never longer than the setting. A 6s setting waits 1.32s. Speech that is still active, an interim result, or a recognizer without speech events still uses the full setting.
- The account library is not pushed again before a turn when that revision was already saved. A dirty library still flushes, and the 1.2s cap is unchanged. Previous-timing mode forces the flush.
- Journal retrieval and the installed-library read start together. Reference evidence still waits for the journal.
- The muted phone primer can run while the reply is forming. It is not removed, and a cold speaker still uses it before the first words.
- Hands-free no longer treats the screen sleeping as a manual pause, and it does not cancel speech already started. The mic closes while the page is hidden and can resume when the page is visible again. Lock-screen listening is not claimed where the browser suspends it.

## Not in this stage

- Validated incremental speech is not on. Reference checks, disrespect regeneration, and open-the-configuration still require the whole reply before anything is spoken.
- Model, history, journal context, and voice rate are unchanged. Structured replies for a spread use a higher ceiling so a ten-card or nineteen-card reading is not cut off to fit the envelope. Short replies still stop when they are finished.

## Reply packaging

- A `solace-reply/1` envelope is transport. Chat, speech, copy, and the journal show only the recovered prose.
- A cut-off envelope keeps the text that was already written, says the reading stopped, and may continue once in ordinary prose. It does not invent the missing positions or a reference chip.
- Incremental speech holds a chunk until the text field is closed, and it never speaks the schema or the reference metadata.
