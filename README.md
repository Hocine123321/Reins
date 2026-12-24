# Reins

A desktop AI agent for Linux, Windows and macOS — Product mode is the app, Lab mode is the measurement harness that asks one thing: **does a task ledger and an independent verifier make a computer-use agent actually finish the job?**

Every task runs twice — once through a naive baseline (screenshot, ask, one action), once through the harness (prompt bands, ledger, streaming executor, verifier). The score is the difference between them.

## Why this exists

The research behind it is in `docs/RATIONALE.md`. The short version:

OpenAI's Skydive is not a smarter model — its accuracy on OSWorld 2.1 is *unchanged* from the same model in the old loop. Only the speed moved. So the competitive problem is not "win the model", it is "build the harness". And the one part of the harness nobody has proven for computer use is that a durable external ledger plus an independent verifier lifts binary task completion.

That is the claim this app tests.

## How to test it

There are three levels, and only the first one runs without a computer.

### 1. The logic, with no install at all

CI does this on every push. Open the **Actions** tab, pick the latest *CI* run, and read the **Typecheck, test, score** job:

- unit tests for the DSL, the ledger's refusals, the prompt bands and the fixture;
- the whole 20-task suite scored headless, **twice**, compared by digest — a moving digest fails the run;
- `dist/report.md` attached as the **reins-report** artifact.

That artifact is the first real answer: baseline and harness side by side, per task, with evidence.

### 2. The app itself

Every push to `main` publishes its own **versioned release** to the **[Releases tab](https://github.com/Hocine123321/Reins/releases)**, marked Latest. Each build gets a semantic version — `major.minor.<CI run number>`, e.g. `v0.1.63` — and the tag, the release title and every installer name carry it, so old and new builds never look alike and every older release stays downloadable:

```
Reins-<version>-x86_64.AppImage   Linux
Reins-<version>-amd64.deb         Linux (Debian/Ubuntu)
Reins-<version>-x64.exe           Windows x64
Reins-<version>-arm64.dmg         macOS (Apple silicon)
Reins-<version>-x64.dmg           macOS (Intel)
```

Open the newest release and pick the file for your machine — the installers are attached as plain files, not zipped, and need no login. The major and minor come from `version` in package.json: raise it to `0.2.0` (or `1.0.0`) to start a new series; CI fills the patch with the workflow run number on every build, so two builds never share a version.

**The installers are unsigned until the signing secrets are added.** CI builds the Windows `.exe` and the macOS `.dmg`s on their own runners but has no certificate: Windows SmartScreen may say "More info → Run anyway", and on macOS a downloaded app opens with right-click → Open (or System Settings → Privacy & Security → Open Anyway). To sign them, add `CSC_LINK` and `CSC_KEY_PASSWORD` as repository secrets — electron-builder picks them up; notarization on macOS needs `notarize: true` and the Apple ID secrets on top.

**Material 3 interface, light and dark.** Reins uses a Material 3 (Material You) design system seeded from Reins blue: tonal colour schemes for light and dark, Material cards, buttons, chips, switches, text fields, dialogs, menus, progress indicators and an inline SVG icon set, with a navigation drawer and top app bar in both modes. The theme follows your OS by default; the theme menu in the top bar (and Settings → Appearance in Product) switches between System, Light and Dark, is remembered in `~/.reins/settings.json`, and also themes the native window background and controls.

**Two modes, one app.** Reins opens in **Product** mode by default — the shipping app: a first-run screen (brain and desktop permissions), a home composer ("Tell Reins what to do…"), the live task view with screen, plan checklist, review pauses and a plain-language result, saved history in the sidebar, a Settings dialog for the brain, routing, desktop access, appearance and version, and an Updates dialog with release history and one-click installer download. A **Details** disclosure under a task holds the full plan, verifier checks and steps; nothing lab-specific (fixture, mock, scores, telemetry, logs) appears in Product. **Lab mode** is the measurement harness — the twenty tasks, naive-vs-harness runs, Results/Ledger/Telemetry, real-world tests and Logs, with its own first-run screen — unchanged except for the mode switch. "Lab mode" sits at the bottom of the Product sidebar and "Switch to Product" at the bottom of the Lab sidebar; switching swaps the one window to the other mode and the choice is remembered. The switch is refused while a task or real-world test run is active. Product settings (mode, theme, onboarding mark, brain, routing, fallback) are stored in `~/.reins/settings.json` (`REINS_SETTINGS_FILE`); the OpenRouter key is stored there encrypted with the OS keychain through Electron's `safeStorage` when available, and kept for the session only otherwise — never as plaintext, never logged. Lab keeps its settings and key in memory and its first-run mark in `localStorage`; missions, logs and custom real tests stay under `~/.reins`.

**Updates live in the Updates panel.** Product's sidebar **Updates** button (it shows a **new** badge when a newer version exists) opens a panel with your current version, whether you are up to date, a **Check for updates** button and one click to **Download and open installer**. Below that is the **release history** fetched from GitHub's releases API — each versioned release with its date and notes, marked **new** or **you have this**, with a link to open it on GitHub, so old and new builds are distinguishable. The check asks GitHub for the newest release and compares the version in its tag with the version this build reports — "Version 0.1.64 is available — you have 0.1.63" or "You're on the latest version (0.1.63)". **Download and open** asks that latest release for its assets, picks the installer for this platform and architecture — the `.exe` on Windows, the `.dmg` built for this Mac's architecture, the `.AppImage` on Linux — downloads it into the Downloads folder while the panel shows the bytes that have arrived (with a progress bar), and opens it with the system when it arrives (an AppImage is made executable first). A failed download says why in the same panel, with **try again** and the release page one click away. Settings → About shows the same status with an **Open updates** button. The installer still does the replacing — the app never overwrites itself.

The `Electron launches` job proves both mode entries — Product and Lab — reach `did-finish-load` under `xvfb` and expose the IPC surface, so a green run there means the app starts in either mode. It runs on Linux only; the Windows and macOS packages are built, not launched, in CI.

### 3. The thesis, which needs a real model

Only this level tests the actual claim. In the app: **Run → OpenRouter → paste a key** (or **Local endpoint** for a local model) **→ Run all 20 tasks**. Expect a few dollars; 40 runs at up to 30 steps each is not free.

Then read the **Lift** number. Below 1.15× and the harness is not earning its complexity — a real result, not a failure, and the reason the app exists.

### What each level proves

| Level | Proves | Does not prove |
|---|---|---|
| CI tests + score | the loops agree, the fixture is sound, the run is deterministic | anything about a real model |
| Packaged app | it starts and renders on Linux | that the harness helps |
| Real-model run | **the thesis** | that a real desktop will cooperate |

### Running it locally, if you have a terminal

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm score   # level 1
pnpm dev                                     # level 2, in mock mode
```

### The mission — a goal, not a fixture task

The mission loop is also in the console:

```bash
REINS_OPENROUTER_KEY=sk-or-… pnpm mission "put the Q1 numbers in column B"

# or on a local endpoint, with no key at all
REINS_LOCAL_URL=http://localhost:11434/v1 \
REINS_LOCAL_MODELS="qwen3.5:9b,qwen3.5-35b-a3b,qwen3.5-0.8b" \
pnpm mission "put the Q1 numbers in column B"
```

It runs the same loop on this machine's desktop — X11 on Linux, Windows on Windows, macOS on the Mac — planner, bands, ledger, streaming, verifier — fed a goal you typed instead of one of the twenty fixture tasks. The verifier's verdict ends it: `done`, `failed`, or `unverified` when no verifier ran. The mission, its routing (`worker · verifier · decider`), and any failover are written to `~/.reins/missions/` (or `REINS_MISSIONS_DIR`). With both the key and the local endpoint set, OpenRouter answers first and the local endpoint takes over when a call fails.

**Product mode's task view** is the mission window's successor: a goal capsule (Enter starts, Shift+Enter adds a line), an Act/Guide choice, the live screen, a plan checklist built from the ledger items, the review card, Pause/Resume and Stop (Esc stops), and a plain-language result card — Done, Needs attention, Unverified or Stopped — with time and step count. The **Details** disclosure holds the full plan with evidence, constraints and open questions, the verifier's per-criterion checks, the steps and their results, the models that answered, any failover, the cost and the saved screen summary. History in the sidebar reopens a finished task (frames are not saved, so an older task shows its saved screen summary instead of an image). Product runs on this machine's native desktop only; the Brain and Routing cards live in Settings, and a finished task names the routing it ran with and the providers that answered when a call failed over. Pause/Resume holds it between steps — nothing is spent while paused.

**When a task ends while the app window is not focused**, the app shows a system notification: the status — done, failed, unverified, or error — on the title, and the goal collapsed to one line in the body. Clicking it brings the app window to the front, reopening it if it was closed. Nothing is shown while the app window is focused: the window already says it. The limits: macOS asks for notification permission the first time (a denied permission only means no notification), and a desktop with no notification service shows nothing — the mission is still saved and listed in the history either way.

**Two safety rules are asked, not assumed.** A submit or a delete, and a type into a password field, show a review card with a short countdown (**Now** / **Cancel**): it goes ahead when the countdown ends unless you cancel, and a cancelled command is recorded as `not confirmed` and skipped. The rules live in `src/product/safety.ts`. Escape stops input between the commands of a frame and releases held keys at once; if another action is waiting on a review card, the stop also cancels it. **Your own input outranks the agent's:** when the machine's last input came after the agent's own action, the mission waits for a quiet period (400 ms by default) before it acts again. The idle counter comes from `GetLastInputInfo` on Windows, `CGEventSourceSecondsSinceLastEventType` on macOS, and `xprintidle` on X11 when it is installed — absent, the wait is simply skipped.

**Guide mode draws on the desktop without touching it.** The Product task view has an **Act / Guide** choice per task. In Guide mode the model emits annotation verbs — `point`, `circle`, `arrow`, `label`, `text`, `clear` — and the app draws them on a transparent, click-through, always-on-top overlay over every display; device verbs are recorded as `guide mode — not acted`, nothing is clicked or typed, and no verifier runs. Escape or the next task clears the overlay. The model still gets the same screen and ledger; the overlay is the only thing it touches.

**Speed: the change gate, and a desktop helper that stays alive.** Before each model call on a real desktop the frame is captured and compared with the last one: while it is unchanged the gate waits, bounded (1200 ms by default, polled), for the screen to change and records the skipped ticks on the step (`gateSkipped`). The fixture applies state synchronously, so the gate does not wait there. Windows and macOS now keep one long-lived helper process — one PowerShell daemon or one osascript (JXA) daemon per executor — that answers JSON lines for probe, capture, input, idle and elements instead of paying a fresh process per action. `elements()` returns an element tree where the platform can give one cheaply: UI Automation on Windows (`e1`, `e2`…) and the frontmost app's AX tree on macOS, mapped into the DSL's role set with their rectangles in frame pixels, so `find` / `press #N` target a named control and pixels stay the fallback. Linux X11 still works from pixels (AT-SPI is not wired yet).

**Privacy: pixels never persist.** A saved mission keeps the goal, the actions, the ledger, the verdict, the cost and a short text summary of what was on screen (`screenSummary`) — not the frames. Frames stay in memory for replay within the session; the JSON on disk contains no `data:image`.

**A comparable benchmark: the OSWorld adapter.** `pnpm osworld <tasks.json>` reads OSWorld task JSON (one task or an array), runs each task's instruction through the mission loop on this machine's desktop, scores it with OSWorld's own evaluator when `REINS_OSWORLD_EVALUATE` names the command to run (exit 0 is a pass; otherwise the mission verifier stands in), and prints a report with completion, median task time, p50/p95 step latency and cost per interactive hour — the numbers OpenAI reported, beside the fixture's deterministic `pnpm score`. `REINS_OSWORLD_TASK`, `REINS_OSWORLD_LIMIT` and `REINS_OSWORLD_REPORT` narrow the run and save the report.

**The real-world tests are real tasks done by real AI.** In Lab mode's **Real tests** tab you can run any test or **Run all tests** on this machine's real desktop. Nothing is scripted and nothing is checked by a test page: each test is an ordinary mission run by the real AI brain you chose (OpenRouter or a local endpoint — the mock brain cannot run them), and the pass/fail is the **AI verifier's** verdict on the final screenshot with its per-criterion evidence. Five safe, built-in tasks ship with the app (open example.com in the browser, show the Downloads folder, find the display settings without changing one, type a sentence in a text editor without saving, search the web for OSWorld 2.1), and you can add your own goals — title optional, goal, max steps — which are saved in `~/.reins/real-tests.json` (or `REINS_REAL_TESTS_FILE`) and listed after the built-ins; custom ones can be removed. Each result shows the verifier's status (`done`, `failed` or `unverified`), its full evidence, step count, task time, cost and gate skips; the run can be stopped and every step and verdict is logged. Tests spend real tokens and drive your desktop directly; the safety review pause is auto-accepted so the run does not wait for a click.

**The logs tell you what is actually happening.** Every mission, planner result, step (commands, results, latency, tokens, gate skips, retries), verification verdict, repair round, command failure, model route and failover, helper process start/stop/timeout, mission lifecycle event, update check, error and real-world test line is written to the shared logger. Lab mode's **Logs** tab shows the full live tail with level and text filters and a button to open the log folder; Product mode keeps its interface clean and logs only to disk. Each line is appended to a plain-text daily file, `~/.reins/logs/reins-YYYY-MM-DD.log` (or `REINS_LOG_DIR`), one line per event; API keys, tokens, passwords and authorization headers are masked before they reach the ring, the screen or the file.

## What is measured

| Metric | Why it matters |
|---|---|
| **Binary completion** per mode | The only claim that matters: did the task actually get done |
| **Lift** (harness ÷ baseline) | The number the thesis stands or falls on. Below 1.15× and the harness is not earning its complexity |
| **Prefix stability** | Bands 1–3 byte-identical between steps. Below 90% and the provider re-reads the whole prompt every step, silently, at about a second each |
| **Median / p95 latency** | Capture to first action |
| **Median task time** | Wall clock per task — the speed claim, beside completion |
| **Gate skips** | Ticks the change gate waited on an unchanged screen instead of calling the model |
| **Misclicks** | Clicks that landed on no control at all — the fixture's proxy for a stale or wrong coordinate |
| **Steps, tokens, cost per hour** | Cost per completed task; OSWorld report adds USD per interactive hour |

Scores on the fixture come from each task's own `check()` predicate over the fixture's state. **Never** from what the agent says it did — there is a test that asserts a lying `done` cannot turn a failure into a pass. On a real desktop the task predicates cannot read fixture state, so the verifier's verdict on the final frame is the outcome: `done`, `failed`, or `unverified` when no verdict ran.

**Every step can be replayed.** In Results, a run's steps open on click: the frame the step acted on, the commands it ran, the results, and the ledger as it stood when that step ended. A repair round after a failed verification is marked `retried`. A run that cannot be replayed cannot be audited.

## The fixture desktop

The harness drives a **simulated desktop**: five apps with real internal state (a spreadsheet, a mail inbox, a file manager, an expense form, a settings panel), rendered to a PNG. It is a test fixture, not a product. Its job is to make harness quality measurable, deterministically, with no display.

The same painter draws it in the Electron window and, through `@napi-rs/canvas`, in a headless CI run. That is why `pnpm score` needs no xvfb: only the Electron launch check does.

## The five executors

`Executor` is the contract the runtime is written against, and there are five implementations:

- **`FixtureExecutor`** — drives the in-app desktop. Deterministic, CI-scorable.
- **`LinuxX11Executor`** — drives a real X11 desktop through `xdotool` and `import`/`scrot`.
- **`LinuxWaylandExecutor`** — captures a Wayland desktop through `xdg-desktop-portal`'s screen cast (`gdbus` → PipeWire → `gst-launch-1.0`). Input stays on the X11 backend: `xdotool` over XWayland, which reaches X11 windows only — the capability report says so plainly.
- **`WindowsExecutor`** — drives a real Windows desktop through one long-lived Windows PowerShell 5.1 helper (it ships with Windows 10 and 11, so nothing extra has to be installed). The frame is GDI's `CopyFromScreen` over the whole virtual screen; input is `SendInput` (clicks, drags, the wheel, keys, unicode text) from a small C# helper compiled once with `Add-Type` and cached in the temp folder; idle time is `GetLastInputInfo`; elements are UI Automation controls. The helper is per-monitor DPI aware, so frame, element rectangles and `SendInput` share physical pixels.
- **`MacExecutor`** — drives a real macOS desktop through tools that ship with macOS: `screencapture` for the frame (the main display, in pixels) and one long-lived `osascript` (JXA) helper for Quartz `CGEvent` mouse, wheel and key chords; typed text goes through System Events' `keystroke`; idle time is `CGEventSourceSecondsSinceLastEventType`; elements come from the frontmost app's AX tree. Image pixels are mapped to points by the measured scale, so a click lands where the model saw the control on a Retina display.

The runtime cannot tell them apart — that is what keeps the harness portable to a real machine.

In the app, **Run → Desktop** picks which one drives the suite. The X11, Wayland, Windows and macOS options show their capability report before they will start — capture tool, input tool, display or session, and the macOS permissions — and refuse with a plain-language reason when a prerequisite is missing. While a run is going, the Lab preview shows the frame the executor just captured: the real screen on a real desktop, the cached deterministic render on the fixture. On a real desktop the task predicates cannot read the fixture's state, so the run records the same step telemetry and evidence, and the task's outcome reads **not scored** rather than being mis-scored.

A real desktop has no element tree on Linux X11, so the screenshot travels with the prompt — in the volatile band, never in the cached prefix — and the model is told to click the coordinates it reads from the frame. Where an element tree is available (Windows UI Automation, macOS AX) it is listed as targets and can be used with `find` / `press #N`; the frame still travels, because pixels are the fallback. The naive baseline gets the same frame, or the comparison would not be fair. The fixture's element list already describes its screen, so no frame is sent there.

**Run → Planner** picks who answers the one planning call: the worker model on the brain (OpenRouter or the local endpoint), or a subscription CLI already signed in on this machine — Claude Code (`claude -p`), Codex CLI (`codex exec`) or OpenCode (`opencode run`). The Run tab shows which CLIs were found on the `PATH`. A subscription answers the planning call **only**: the per-step worker, the verifier and the decider still use the brain chosen on the Brain card. With the mock brain the planner is not called. If the planning call fails — from either source — the run falls back to the task's own declared items, as it always did.

**Run → Routing** makes each tier editable — pick a model from the ones the key can reach, or type an id — and says plainly when the verifier is the same vendor as the worker. The chosen routing is kept on the run, so the Results tab and the report name the models that actually answered.

**The verifier sees the frame.** On a real desktop there is no description to read, so the final screenshot is sent with the verifier's call, and the verdict records the frame it judged from — shown in Results under the per-criterion evidence. On the fixture the textual description stays as it is.

**A local model, and a fallback.** **Run → Brain → Local endpoint** runs every call on an OpenAI-compatible server — Ollama (`http://localhost:11434/v1`), vLLM (`http://localhost:8000/v1`), LM Studio — through its two routes, `/chat/completions` and `/models`. No OpenRouter request is made at all on this engine. On the OpenRouter brain, **Fall over to the local endpoint when a call fails** sends a call that throws — a revoked key, a rate limit — to the local endpoint next, with that endpoint's own model per tier: the Routing card has a local column, because OpenRouter model ids are not the ones Ollama has. The ledger belongs to the runtime and is not touched by a failover; the report names the providers that answered.

**The capability router** (`src/providers/router.ts`) sits in front of the routes. Every call is a job for one tier; each route declares what it can do — the model it runs for that tier, and whether its models can read a screenshot. A route marked text-only is skipped when a frame travels with the call, and when no route can read the frame the call refuses with that reason instead of sending an image to a model that cannot see it. The routing is kept on the mission and named in the record.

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

**The planner writes the ledger items — with the mock brain as the exception.** At the start of a harness run, one model call reads the goal and returns the things that must become true, as ledger items with ids. If that call fails or returns nothing, the task's declared items are used instead. The Ledger tab shows what the planner produced beside the task's own list, compared by id, so a requirement the planner missed is visible. The mock brain does not call the planner: a scripted oracle has no judgement, so it replays the task's own items — which is why the deterministic score is unchanged.

**`Move selected` always moves to Region Q1.** The fixture has no destination picker, so the move button has one fixed destination. It is enough to test multi-item tracking; it is not a file manager.

**Undo is recorded on the fixture desktop only.** The fixture journals the prior value of every cell, field and toggle an action changed, plus the folder of every file a move changed, and the Results tab can revert the last run's actions in reverse order. A real X11 desktop has no such journal: the app cannot undo what it did to a machine it does not own, and the Results tab says so.

**Wayland capture goes through the portal, and input does not.** The Wayland desktop requests a screen cast from `xdg-desktop-portal` — the portal shows its permission dialog, the response arrives after you accept it, and the stream is re-requested after sleep. Frames come off the PipeWire node through `gst-launch-1.0`. Input is still `xdotool` over XWayland: it reaches X11 windows, not native Wayland windows, and the capability report states that on the check itself rather than letting clicks silently miss.

**A local endpoint is trusted with what you tell it, and its vision is declared, not detected.** The screen — and the key, if one is set — goes to the local endpoint's URL, so loopback may be plain http and any other host must be https; the request is sent with `redirect: 'error'` so a redirect cannot carry the screen to an unnamed address, and a URL with a username or password is refused because it is shown on screen. Whether the local models can read a screenshot is a checkbox, not a probe: unchecked, they are routed the text-only tiers only, and a frame-carrying call with no vision route is refused in plain words. There is no `/responses` and no `/decisions` on the local endpoint, so the decider's bounded question goes through `/chat/completions` with a cap of 8 tokens. A server that ignores `stream` still answers — its text is handed over in one piece — and a stream that sends no usage is recorded with no tokens, never an invented count. **A run that failed over is priced at the primary model's rate:** the runtime prices each call by the tier's model on the first route, so tokens the local endpoint answered are counted at the OpenRouter model's price rather than at zero — the cost of a failover run is an upper bound, not a bill.

**The macOS executor captures with `screencapture`, not `ScreenCaptureKit`, and has not been run on a Mac from here.** `ScreenCaptureKit` needs a compiled Swift helper; a stock `osascript` has no route to it, so the frame comes from the system's `screencapture` (the main display only, in pixels) and the capability report says so — `ScreenCaptureKit` is the upgrade if a frame is ever needed from one window or from the full virtual screen. The model works from the main display's pixels; each coordinate is divided by the measured scale (2× on Retina) before `CGEvent` posts it in points, so the frame and the clicks share one space. The app that runs `osascript` — Reins, or the terminal in the console — needs Accessibility (for `CGEvent`) and Screen Recording (for `screencapture`) granted in System Settings; without them the capability report names the missing one instead of letting clicks silently drop. Typed text goes through System Events and the first keystroke may ask to control it. **The helper is one long-lived osascript process** answering JSON lines over stdin/stdout; the AX element walk is best-effort and returns an empty list if the tree cannot be read, in which case the agent works from pixels. The platform, permission, capture, input, element and idle checks are unit-tested through a fake osascript daemon and `screencapture`; the real Quartz and AX calls are what the first run on a Mac proves.

**Nothing in this Skydive-parity pass has been compiled or run from the workspace it was written in.** There is no shell, no Electron and no real desktop there: the typecheck, unit tests, launch check and installers run in CI, and the numbers — p50/p95, task time, cost per interactive hour, OSWorld completion — are targets until a real desktop and a real model produce them. The two things this pass deliberately does not have: the system-wide stop shortcut and the per-run budget field in the app (both are still pending roadmap items), and teach-once macros.

**The real-world tests use real AI for both the work and the judgement, and have not been run from here.** They cost real tokens on the chosen worker and verifier models; they act on your real desktop, so the built-ins need the standard apps they mention and an internet connection where relevant, and a pass depends on the model operating the machine and on the verifier's judgement of the final screen — the verifier is a language model and can be wrong, which is why its per-criterion evidence is shown beside every result and no result is called passed without a verdict (`unverified` when none ran). The safety review pause is auto-accepted so the run is not blocked. The logs can contain goals, command strings, command notes and verifier evidence (never an API key); the file grows until you delete it, one file per day under `~/.reins/logs`.

**The Windows executor captures with GDI, not `Windows.Graphics.Capture`, and has not been run on a Windows desktop from here.** `Windows.Graphics.Capture` has no route from a stock PowerShell without WinRT and D3D11 interop in a compiled helper, so the executor takes the frame through GDI's `CopyFromScreen` (made per-monitor DPI aware first, so the frame, the screen bounds and `SendInput` share physical pixels) and the capability report says GDI — `Windows.Graphics.Capture` is the upgrade if GDI returns black frames on hardware-accelerated content. **The helper process is long-lived now**, answering JSON lines for probe, capture, input, idle and elements; the C# helper is compiled once and cached by source hash. UI Automation is read from the desktop's top-level windows (capped at 70 named, on-screen controls) and the element tree is a convenience, not a guarantee: an app that exposes nothing to UIA still works from pixels. Input reaches the signed-in session's desktop only — a UAC prompt or an elevated window ignores `SendInput` — and the frame spans the whole virtual screen, every monitor, with its origin at the virtual screen's top-left corner, which is where the model's coordinates are measured from. The platform, session, PowerShell, capture, input, idle and element checks are unit-tested through a fake PowerShell daemon; the real Win32 calls (`SendInput`, `CopyFromScreen`, the DPI context, UIA) are what the first run on Windows proves.

**The installers are unsigned, and the update check does not install anything.** CI builds the Windows and macOS packages on their own runners and publishes them in a versioned release, but no certificate is in the repository yet — SmartScreen and Gatekeeper will warn, and the README says so rather than calling the builds signed. The update check compares version numbers, and **download and open** saves the installer into Downloads and hands it to the system; the installer still does the replacing over the running app — the app never installs or overwrites itself. The Lab first-run screen's "Run the first task" is a lab run: it runs T01 in both modes — the naive baseline first — on the desktop you chose, and a lab run has no confirmation prompt (that rule is Product mode's). On the fixture nothing on this machine is touched; on a real desktop the agent will click and type on it. Product stores its settings, onboarding mark and mission list under `~/.reins` (`settings.json` + missions), with the OpenRouter key encrypted when the OS keychain is available; Lab's onboarding mark stays in `localStorage`, its key stays in memory, and missions, logs and custom real tests live under `~/.reins`. None of this has been run on a fresh machine from here — that is what the exit criterion measures.

## Layout

```
src/shared/        types, DSL, prompt bands, ledger (no DOM, no Node: shared by both sides)
src/renderer/fixture/   the desktop, its painter, and the two renderers
src/main/executors/     fixture, Linux X11, Windows and macOS desktops; element mapping
src/main/helper.ts      the long-lived JSON-lines desktop helper (PowerShell / JXA)
src/main/overlay.ts     the transparent, click-through annotation overlay
src/main/real-tests-store.ts  custom real-world test goals on disk (~/.reins/real-tests.json)
src/main/log.ts         the daily log file sink (~/.reins/logs)
src/main/windows/       the PowerShell helper daemon: probe, capture, input, idle, UIA elements
src/main/macos/         the JXA helper daemon: probe, mouse, chords, idle, AX elements
src/main/input.ts       the chords and input calls the two desktop executors share
src/main/desktop.ts     the desktop this machine has (the first-run default)
src/main/updates.ts     the update check, installer picker and release history parsing
src/main/settings-store.ts  Product settings and the encrypted key (~/.reins/settings.json)
src/main/wayland/       the xdg-desktop-portal screen cast and its executor
src/agent/         runtime (harness), baseline, verifier
src/providers/     local (OpenAI-compatible), mock, OpenRouter, capability router
src/product/       mission, brain (the routes per tier), brain-env, safety, store, osworld, real-tests, settings
src/shared/log.ts  the shared logger: ring buffer, secrets masked, file + window sinks
src/tasks/         the twenty tasks and their predicates
src/eval/          runner and report
src/renderer/ui/   Material 3 primitives: icons, dialog, theme menu, snackbar, theme hook
src/renderer/views/     Lab mode: Welcome (first run), Lab, Run, Results, Ledger, Telemetry, RealTests, Logs
src/renderer/product/   Product mode (ProductApp, onboarding, settings, updates, mission view) and shared Brain/Routing/Desktop cards
src/renderer/styles.css Material 3 tokens (light + dark) and components
src/renderer/overlay.tsx the overlay canvas (SVG annotations over a transparent window)
scripts/score.ts   headless scorer, used by CI
scripts/version.ts stamps each CI build's version into package.json
scripts/mission.ts the mission console
scripts/osworld.ts the OSWorld 2.1 benchmark adapter
```

## CI

`.github/workflows/ci.yml` does four things:

1. typecheck and unit test;
2. score the suite headless, **twice**, and fail if the digest moves;
3. launch Electron under `xvfb` and prove both mode entries — Product (default) and Lab — load and expose the IPC surface;
4. package the Linux `AppImage` and `.deb`, the Windows NSIS `.exe` and the macOS `.dmg`/`.zip`, and publish them in a versioned release tagged `v<version>` (major.minor.<CI run number>), marked Latest.

```bash
pnpm typecheck
pnpm test
pnpm score
```

## Licence

MIT.
