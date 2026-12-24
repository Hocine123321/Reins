# Rationale

Why Reins measures what it measures. Condensed from a longer study of OpenAI's Skydive (December 2026) and the OSWorld 2.x benchmark.

---

## 1. The finding that shapes everything

OpenAI's launch post says Skydive's accuracy on OSWorld 2.1 is **similar** to the same model (GPT-6.1 Terra) in the old ChatGPT computer-use feature. Only the speed changed: about 11 minutes per task became about 2.

The model did not get better at computer use. **The loop around it got out of the way.**

That has a direct consequence for anyone building a competitor: the problem is not "get a better model". Models are purchasable. The problem is the harness — and the harness is the part you can own.

## 2. Where the speed actually comes from

Not "video instead of screenshots". That naive reading would be slower and vastly more expensive: a frame is roughly 300 vision tokens, so 30 fps is ~9,000 tokens a second, ~36 million an hour.

The real mechanism is **three clocks at independent rates**:

| Clock | Rate | Job |
|---|---|---|
| Encode | ~30 fps, change-gated | capture → hardware H.264 |
| Ingest | ~2–10 Hz, adaptive | what the model actually sees |
| Act | as fast as lines arrive, ~5 Hz | parse → check → inject |

In the old loop no action could start until a screenshot completed a round trip to the model and back. Now the model is always looking at a recent frame, so it can act the moment it decides and keep acting while the next frame is digested.

**This is pipelining, not perception.** Which means it is ordinary engineering, and it is reproducible.

A worked arithmetic check: of the 4,656 ms → 276 ms gap, transport is worth maybe 200–400 ms. Prefill without a warm cache is worth 1,500–2,500 ms. **Transport cannot touch prefill.** So the ordering that follows is: cache discipline first, streaming second, transport last. This build does exactly that and does not implement WebRTC at all — a WebSocket and a JPEG would hit the same budget, and the evidence from open clones (~220 ms per step on plain sockets) confirms it.

## 3. The one unproven claim

Skydive's speedup is demonstrated. The ledger-and-verifier gain is **not** — for computer use.

It *is* demonstrated for coding agents: Anthropic documented a long-running harness where an initializer writes a JSON feature list, later agents may only flip `passes: false → true`, and a progress file plus git history hold state across context windows. That works because JSON files are harder to silently rewrite than prose.

OSWorld's own failure analysis says it should transfer. Its published failure trajectory reads, step by step:

> capture the policy → **becomes a static anchor**; build the list from visible messages → **memory, not durable state**; notice an update channel → **but not as a continuing source of truth**; **rebuild the spreadsheet from memory**; integrate a late message → **as a local exception**; **close information gathering too early**; filter out newer messages while executing the stale table; self-check validates **its own five-row story, not completeness**.

**All eight are state-management bugs, not perception bugs.** The model saw everything it needed.

And the benchmark's own diagnosis: agents "lose track of constraints, miss information that arrives mid-task, guess rather than ask the user, and skip verification".

Those are the four things this harness is built to fix.

## 4. Why the frontier is beatable

| System | OSWorld 2.x | Score |
|---|---|---|
| Claude Opus 4.8, max thinking, 500 steps | 2.0 binary | 20.6% |
| GPT-5.5 | 2.0 binary | ~14% |
| Claude Sonnet 5.5 | 2.1 offline | 83.9% (partial) |
| GPT-6 Astra | 2.0 partial | 72.6% |

Read the columns, not the rows. Partial scores cluster at 65–85%: everyone understands the task. Binary completion collapses with horizon — no model exceeds 10% above 137 minutes, and above 163 minutes it is zero for every model.

At 95% binary the harness could not matter. At 20%, **the harness is most of the variance.** There is direct evidence: on a 30-task suite, one harness reported 21,857 tokens and 12.2 s per task against 73,378 / 18.9 s and 228,887 / 38.8 s for others on the same class of models. Ten times the cost, three times the time, purely from harness design.

## 5. The four mechanisms in this build

**Durable external state.** A JSON ledger outside the model's context, injected every step. The model may mark items done and record cited facts. It may **not** rewrite the goal or delete a constraint — enforced in code, because a prompt is a request and code is a guarantee. Refusals are recorded and shown, because a ledger that accepts everything is theatre.

**Independent verification.** A separate call, on a different vendor, given the original goal rather than the agent's summary, required to emit per-criterion evidence. A verdict without evidence is a guess dressed as a check, and correlated guesses are how a confident failure survives review.

**Line-streamed execution.** The executor acts on each command the moment its newline arrives. Worth roughly 40% of perceived latency, and it is a decision about where you stop reading, not an architecture.

**Cache discipline.** Four prompt bands, with bands 1–3 byte-identical between steps. A prefix hash that moves without a state change means something volatile leaked into the cached region, and every step after it costs a full prefill. The app surfaces this as a pass/fail, and CI fails if it degrades.

## 6. What the score can and cannot tell you

`pnpm score` runs the suite in **mock mode**: a scripted oracle replays each task's correct command sequence. Both modes therefore reach parity.

That is the intended, honest outcome. It proves:

- the DSL parses and streams correctly;
- the executor applies actions and the fixture state advances;
- task predicates fire and evidence is produced;
- the run is **deterministic** (CI compares digests across two runs);
- the naive and harness loops do not diverge.

It does **not** prove the thesis. A scripted oracle has no judgement to improve on, so it cannot show a quality gain. The 1.15× bar is only meaningful from a real-model run with an OpenRouter key.

A test enforces the corollary: an agent that emits `done "all finished"` without doing the work fails, because the score comes from the fixture's state and never from the agent's account of itself.

## 7. What is deliberately absent

| Absent | Why |
|---|---|
| WebRTC | Worth 50–80 ms. Not the bottleneck, and the hardest thing to build |
| Full-duplex voice / audio | Recorded as the largest remaining Skydive gap; push-to-talk and STT are the next step, not a claim of parity |
| A trained action model | Needs trajectory data that does not exist yet |
| A subscription for the worker | A signed-in CLI answers the planning call only; the per-step worker still needs a vision model with a key |
| Teach-once macros | Skydive cannot do it either yet; a later differentiator, not parity work |

The overlay, the Wayland screen cast, the Windows and macOS executors and the subscription planner were added after this rationale was first written and are part of Reins today.

## 8. What would make this thesis wrong

1. **No lift with a real model.** Then the harness is not where the variance is, and the honest move is to re-scope rather than build harder.
2. **Prefix stability cannot be held above 90%** against a real provider. Then the cost advantage collapses and the architecture is wrong.
3. **Frontier binary completion passes ~50%.** Then the harness stops mattering and provider-agnosticism is the only asset left.
4. **Users want guidance, not action.** Skydive's own guide-versus-act duality hints that pointing may be the mass-market product. Worth instrumenting from the first real session.

## 9. Sources

- OpenAI, *Meet Skydive* (14 Dec 2026) — the architectural claim, the 17×/26× numbers, "similar accuracy".
- *Appendix: Skydive*, GPT-6.1 Terra system card — the same-model, two-harness comparison; the two-tier synchronous safeguards.
- OSWorld 2.0 paper and site — the ten failure phenomena and the eight-step failure trajectory.
- Anthropic, *Computer use tool* documentation — the 17-member toolset, batch actions, coordinate rules, and the prompting guidance this build follows.
- Anthropic, *Effective harnesses for long-running agents* — the direct precedent for the ledger.
- OpenRouter docs — browser-origin calls, `/responses`, `/decisions`.
- Three independent Skydive teardowns (Dec 2026) — the wire protocol, the 29.96 fps / 2.66 ms / 713 kb/s encoder measurements, and the 607 ms stale click.
