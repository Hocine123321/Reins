# Harness Lab

An Electron app for Linux that measures one thing: **does a task ledger and an independent verifier make a computer-use agent actually finish the job?**

Every task runs twice — once through a naive baseline (screenshot, ask, one action), once through the harness (prompt bands, ledger, streaming executor, verifier). The score is the difference between them.

## Why this exists

The research behind it is in `docs/RATIONALE.md`. The short version:

OpenAI's Skydive is not a smarter model — its accuracy on OSWorld 2.1 is *unchanged* from the same model in the old loop. Only the speed moved. So the competitive problem is not "win the model", it is "build the harness". And the one part of the harness nobody has proven for computer use is that a durable external ledger plus an independent verifier lifts binary task completion.

That is the claim this app tests.

## Run it

```bash
pnpm install
pnpm dev            # the app, in mock mode, no key needed
```

Press **Run** on the Run tab. The suite scores all 20 tasks in both modes and opens Results.

To use a real model, enter an OpenRouter key on the Run tab and switch the brain to OpenRouter. The key is held in memory, sent only to `openrouter.ai`, and never written to disk.

## What is measured

| Metric | Why it matters |
|---|---|
| **Binary completion** per mode | The only claim that matters: did the task actually get done |
| **Lift** (harness ÷ baseline) | The number the thesis stands or falls on. Below 1.15× and the harness is not earning its complexity |
| **Prefix stability** | Bands 1–3 byte-identical between steps. Below 90% and the provider re-reads the whole prompt every step, silently, at about a second each |
| **Median / p95 latency** | Capture to first action |
| **Misclicks** | Clicks that produced no visible change |
| **Steps, tokens** | Cost per completed task |

Scores come from each task's own `check()` predicate over real desktop state. **Never** from what the agent says it did — there is a test that asserts a lying `done` cannot turn a failure into a pass.

## The fixture desktop

The harness drives a **simulated desktop**: five apps with real internal state (a spreadsheet, a mail inbox, a file manager, an expense form, a settings panel), rendered to a PNG. It is a test fixture, not a product. Its job is to make harness quality measurable, deterministically, with no display.

The same painter draws it in the Electron window and, through `@napi-rs/canvas`, in a headless CI run. That is why `pnpm score` needs no xvfb: only the Electron launch check does.

## The two executors

`Executor` is the contract the runtime is written against, and there are two implementations:

- **`FixtureExecutor`** — drives the in-app desktop. Deterministic, CI-scorable.
- **`LinuxX11Executor`** — drives a real X11 desktop through `xdotool` and `import`/`scrot`. Wayland is deliberately unsupported: it needs the RemoteDesktop portal or `uinput`, and a backend that silently does nothing on a modern GNOME session is worse than one that says so.

The runtime cannot tell them apart — that is what keeps the harness portable to a real machine.

## The twenty tasks

Drawn from the ways long-horizon computer-use agents actually fail, not from the easy cases:

- **multi-item** (5) — many rows must stay correct at once
- **conflict** (3) — two sources disagree and one is stale
- **dynamic** (3) — the world changes mid-task
- **implicit** (3) — the answer is derived, not stated
- **tutorial** (2) — a procedure must be followed
- **long-horizon** (2) — many steps, state must survive
- **staleness** (2) — the target moves under the cursor

## Honest limits

**The mock brain cannot prove the thesis.** It replays a scripted sequence per task, so both modes pass or fail identically. That parity is the *correct* result in mock mode, and CI asserts it: a difference would mean one loop drops or reorders commands. The 1.15× claim only means something from a real-model run.

**The fixture is not a computer.** It cannot show you whether a real app will work. It can show you whether the harness logic is sound, which is the thing that is otherwise impossible to see.

**Ledger items are seeded from the task, not written by the model.** Each task declares the things that must become true, and the harness marks them done only when a successful action named them, with the frame as evidence. That is the mechanism under test, but a real agent would enumerate its own items in a planning step — that is the first roadmap ticket.

**`Move selected` always moves to Region Q1.** The fixture has no destination picker, so the move button has one fixed destination. It is enough to test multi-item tracking; it is not a file manager.

**Wayland is not supported**, and the UI says so rather than failing quietly.

## Layout

```
src/shared/        types, DSL, prompt bands, ledger (no DOM, no Node: shared by both sides)
src/renderer/fixture/   the desktop, its painter, and the two renderers
src/main/executors/     fixture and Linux X11
src/agent/         runtime (harness), baseline, verifier
src/providers/     mock and OpenRouter
src/tasks/         the twenty tasks and their predicates
src/eval/          runner and report
src/renderer/views/     Lab, Run, Results, Ledger, Telemetry
scripts/score.ts   headless scorer, used by CI
```

## CI

`.github/workflows/ci.yml` does four things:

1. typecheck and unit test;
2. score the suite headless, **twice**, and fail if the digest moves;
3. launch Electron under `xvfb` to prove the app actually starts;
4. package `AppImage` and `.deb`, and attach them to a GitHub release.

```bash
pnpm typecheck
pnpm test
pnpm score
```

## Licence

MIT.
