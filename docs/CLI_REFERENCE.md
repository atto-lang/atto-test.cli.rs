# Test CLI reference

The current native Rust entrypoint is `atto-test` (Cargo root `rust/bin/atto-test.rs`); the canonical launcher forwards `atto test [ARGS...]`. Legacy names remain during migration. Source: `rust/lib.rs`, blob 647633cf3455ed114f8e774b7358cbe67e506e40. The current help in that file declares:

```text
atto test [--root DIR] [--effects [--effects-strict] [--file SOURCE]...]
atto test --audit [--audit-file SOURCE] [--fail-on SEVERITY] [--audit-format text|json]
atto test --security | --anti-patterns
atto test --fuzz [--fuzz-profile basic|security] [--seed N] [--cases N] [--timeout SECONDS]
atto test --race --trace OFFLINE.jsonl
atto test --race --logical --model MODEL.json [--max-schedules N]
atto test --deadlock --trace OFFLINE.jsonl
atto test --race --deadlock --trace OFFLINE.jsonl
```

`-h/--help` prints usage. `--file` and `--effects-strict` require `--effects`; effects is separate static analysis, not a race/fuzz certificate. Uninstrumented runtime race/deadlock is inconclusive (exit 2); logical is a bounded host model, not runtime scheduling proof. Help inventory does not establish complete runtime option admission or defaults; inspect mode-specific parsers and execute tests before claiming them.

Historical proposals still needing reconciliation: combined fuzz/race, `--duration`, `--workers`, `--coverage-guided`, `--replay`, `--schedule-fuzz`, `--model-check`, `--differential`, `--backends`, `--json`, `--bench`, `--coverage`, `--repeat`. Do not advertise as implemented. See [deterministic simulation #18](https://github.com/atto-lang/atto-test.rs/pull/18), [Rust migration #11](https://github.com/atto-lang/atto-test.rs/pull/11), and [layout #20](https://github.com/atto-lang/atto-test.rs/pull/20). This separate doc leaves their source and migration untouched.

Central recovery: [atto-cli-spec.md #6](https://github.com/atto-lang/atto-cli-spec.md/pull/6). Source inspection only; binaries and CI not executed in this pass. Do not infer release qualification or backend parity.
