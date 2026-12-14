# Draft: deterministic simulation and reproducible testing

Status: design proposal; no new CLI or guest-runtime support is claimed. The language specification and backend conformance suite remain authoritative.

## Scope and ownership

- atto-test.rs owns discovery, campaign orchestration, budgets, outcome classification and evidence collection. Reuse the existing Rust logical host model, seed/fuzz machinery, native launcher and receipt gate; do not create another CLI.
- atto-replay.rs owns the versioned replay artifact and first-divergence semantics. Coordinate with replay PR #5 (incremental cursor) and #4 (bounded first difference).
- Compiler/runtime adapters own legal scheduling choices, actor state, explicit suspension, generation/lifecycle checks and actual guest execution. The test harness cannot authorize a runtime action.
- Volucro is an optional environment provider for reproducible machines, virtual time, storage and network scenarios once capabilities are verified. Antithesis is an optional independent whole-system provider, not a dependency of the language or a substitute for backend tests.

## Proposed CLI (not implemented)

```sh
atto test --deterministic --seed 424242
atto test --deterministic --explore --runs 1000
atto test --deterministic --backend llvm --seed 7
atto replay failure.atto-replay
```

Reserve syntax pending CLI-spec review; do not silently accept unsupported flags. Seed is not a replay artifact. A run must report seed algorithm/version, exact build and adapter identities, declared capabilities, scenario and explicit budgets.

## Runtime adapter contract

A test step receives a canonical ordered set of stable logical choice IDs from the runtime (no address, host thread ID or hash iteration order). It selects a legal choice, executes one runtime-defined transition, and records resulting semantic observations. Eligibility and effect rules remain enforced by the runtime. Explicit suspension remains visible; deterministic mode must not change ownership, actor/supervisor multithreading semantics or hide suspension.

Adapter controls only declared sources of nondeterminism: logical dispatch, timer expiry, mailbox admission/delivery, cancellation, supervised failure, test-scoped random streams and modeled external completions. Unknown or uncontrolled inputs yield INCONCLUSIVE, not PASS. Virtual time advances monotonically; a timer may fire only when eligible. Real I/O is not silently substituted for virtual I/O.

Replay consumes the recorded choices and checks the enabled set and observations at each transition. Missing, extra or illegal choices or divergent outputs fail closed. Do not continue with a fresh random choice when replay diverges.

## Campaign, exploration and evidence

1. Establish identity of the exact guest build, backend, runtime, fixture, configuration and adapter.
2. Run a bounded seeded baseline and retain actual outcome/trace.
3. Explore legal alternate schedules with bounded transitions, runs, time, trace bytes and memory; report exhaustion as incomplete, not proof. Initial branching replays prefixes rather than assuming VM snapshot support.
4. When a property fails, persist the artifact via the replay contract, rerun exact compatible build, and optionally minimize by removing choices only if the same property witness reproduces.
5. Compare canonical semantic events across supported backends with the same scenario/choice schedule. Classify unsupported choices/features explicitly; raw native addresses, instructions and wall time are not semantic parity.
6. Retain existing receipts with distinct host-model, guest-run, external-system evidence and NOT_EXECUTED classifications. No source-free canary proves guest behavior.

Outcome vocabulary: PASS (scoped executed assertions), FAIL (observed assertion or divergence), UNSUPPORTED (declared capability missing), INCONCLUSIVE (timeout, budget, uncontrolled input or invalid evidence), NOT_EXECUTED (no guest ran). All except PASS block a required case. A failure must not be erased by a successful rerun.

## Initial acceptance matrix

| Case | Required witness |
| --- | --- |
| Two runnable actors, same seed | same enabled sets, choices and semantic trace on same compatible build |
| Alternative legal choices | both reachable orderings explored; no illegal dispatch |
| Actor completion vs cancellation | exactly one terminal outcome under each modeled legal ordering |
| Mailbox close vs admission | no admission after close linearization; accepted messages accounted for |
| Supervisor notice | panic/control notification obeys spec; actor cannot intercept own panic |
| Equal-time timers | documented stable logical choice IDs; no backwards virtual time |
| Truncated/mismatched replay | first divergence; non-pass |
| Missing adapter, skipped guest, exhausted budget | explicit non-pass classification |
| Two backends with declared common capabilities | comparable trace or precise divergence/unsupported |
| Real multicore stress | independent from serialized simulation; no race-freedom claim |

## Formal work and staged delivery

P0: review shared event/choice vocabulary; define a finite model of mailbox close/admission and cancellation/completion; enumerate bounded states with mutation witnesses. Translate counterexamples into replayable test scenarios.
P1: implement one actual compiler/runtime adapter; require a real compiled guest and negative fixtures. Integrate with existing logical-model and receipt APIs without claiming the host model drives guest execution.
P2: add additional backends and differential conformance. Evaluate Volucro provider capability negotiation and isolated test environments; no hypervisor implementation prerequisite.
P3: evaluate Antithesis externally, compare bug yield and replay reliability, and keep real multicore and weak-memory tests.

Formal model results must state bounds and assumptions and never be reported as production proofs without a refinement argument.

## Overlap and readiness

Existing atto-test #17 covers migration runner/measurement, #11 native CLI migration, #9 race and fuzz foundations; legacy oreslang-test.cli #30 covers seed replay starvation and blocked-task events. This draft adds a separate campaign/runtime-adapter contract, not duplicate implementations. Coordinate with those branches before code integration. Existing input limits, permission gates, and evidence rules are not relaxed. No private-source transfer, guest tests or runtime changes in this draft.

## Property-based testing profile

Generate values, initial states, legal runtime actions and schedules independently, following Proptest and Hypothesis state-machine testing. Record generator version, stable property ID, seed, generated inputs and actual choice stream. Persist original and minimized witnesses. Accept a shrink only if fresh compatible execution reproduces the same property ID and failure class; rejected preconditions, timeout and unrelated failures do not count. Bound generation, shrinking and retained evidence separately. Track property encounters and required reachability witnesses; an assertion never reached cannot certify a required property. Add metamorphic and differential properties with independent oracles.

References: https://proptest-rs.github.io/proptest/proptest/state-machine.html ; https://hypothesis.readthedocs.io/en/latest/stateful.html ; https://antithesis.com/docs/resources/property_based_testing/

### Executable host reference model

Run `node formal/property-mailbox-timer-model.mjs`. The model bounds the mailbox to two unique messages and virtual time to 0..2, with one terminal timer outcome. It enumerates 154 reachable states, 379 legal transitions and 699 denied transitions; 4,096 deterministic generated cases check repeatability and invariants. Four deliberate mutants produce minimized counterexamples: close/send, duplicate delivery, early fire, cancel/cancel. This is a serialized abstract model, not Rust or guest-runtime evidence, and not proof of memory-order correctness.

### Backend admission matrix

Adapter inventory: java, llvm, wasm, forge, net, cranelift, rs, js, hdl, realtime and atto. Initial status for each is NOT_EXECUTED for this contract. Capability discovery must distinguish unsupported operations from not-executed tests. Cross-backend parity needs independent execution, not identical host models. Keep real multicore tests and target-specific constraints separate. Select the first backend based on verified adapter readiness; no new backend support is claimed.

### Expanded backend inventory

Repository identity lookup confirms 14 distinct repositories, not aliases:
java, llvm, wasm, forge, net, cranelift, rs, js, hdl, realtime, atto, rust, wasmtime and mini. In particular rs and rust have different repository IDs; wasm and wasmtime also differ. Do not silently inherit one adapter's qualification for another. All fourteen remain NOT_EXECUTED for the deterministic guest profile until independent runtime evidence is available.

Replay PR #5 now proposes typed logical IDs (actor, generation, operation), strict canonical enabled sets, exact logical time and sticky divergence. A successful choice check is a proposal only; bind it to a serialized runtime decision boundary and require actual execution/observation evidence before reporting replay success. If dispatch is subsequently denied, stop the replay rather than retry or report a successful prefix. Runtime implementation and guest conformance remain outstanding.

### Guest witness bridge and capability-aware admission

Java #3718 emits an experimental source/fixture-bound repeated failure receipt, and atto-replay.rs #6 independently validates its metadata. Neither receipt validation nor deterministic assertion reproduction establishes scheduler replay. Require independently verified executed guest, exact identity, trusted evidence, reached property, complete replay and matching trace; a reproduced failed assertion remains FAIL. Atto Mini's actor profile is explicitly UNSUPPORTED by design (actor-free native compiler), with non-actor property testing tracked separately. Other fourteen-repository inventory entries retain their actual qualification state; do not infer support from this model.

Run `node formal/replay-evidence-admission.mjs`: 256 combinations of eight boolean evidence facts, one admissible pass and seven detected mutation controls. This finite policy model is not a production receipt verifier or runtime proof.

### Bounded failure-preserving minimizer

`src/dst_minimize.rs` exposes a host library search over typed choices. It re-executes the baseline, then attempts deletions, accepting only verified matching property/class/semantic witness. A missing or invalid witness, timeout or illegal candidate is inconclusive. The result is only one-deletion minimal when all final single removals are conclusively checked, never a globally shortest schedule. Attempt and input budgets are explicit. The callback is the trusted execution/attestation boundary; this module does not launch guests, authenticate receipts, or expose CLI syntax. Existing `atto-replay.rs` artifact and runtime authority contracts remain separate.
