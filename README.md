# ceulen-dsh

**The Ceulen toolkit for DeepSeek Harness (DSH), installed as one plugin bundle.**

ceulen-dsh adds the parts of a coding agent that DSH leaves to plugins: a team
mode where one model leads and others build, a second-model reviewer, guards
for destructive commands, long-term memory, web and browser tools, a settings
panel, themes, and model-specific tuning. Every feature is a module you can
turn off.

## What's new

[All versions](#changelog) · [release pages](https://github.com/VietDo1804/Ceulen-DSH/releases)

### 0.2.28 — 12 Dec 2026

| | |
|---|---|
| **More focused delegation** | In `/orchestrator`, a DeepSeek V4.1 Flash worker needs one task, exact files, expected results and behavior to preserve. A Muse Ember scout gets a short question and the evidence to return. [Orchestrator mode](#orchestrator-mode) |
| **Optional adaptive routing** | The lead can compare verified results for routine worker tasks in the same workspace. Routing stays off by default. [Orchestrator mode](#orchestrator-mode) |
| **Model-specific instructions** | Choose up to five models for the full steering instructions in `/ceulen-config`. Rules marked `when-model: tuned` follow that selection. |

### 0.2.27 — 10 Dec 2026

| | |
|---|---|
| **New: `/brainstorming`** | Takes an idea through Brainstorm → Plan → Implement in one session. The model you are on asks its questions as cards, restates the idea, and asks once: keep brainstorming or enter Plan. Keep brainstorming asks which part to take further or what is still unclear. [Plan mode](#plan-mode) |
| **New: a model for each phase** | `/ceulen-config` → Tasks → Plan mode sets a Brainstorm, a Planning and an Implementation route. Entering Plan selects the Planning route, and approving the plan selects the Implementation route. [Plan mode](#plan-mode) |
| **Changed: the plan routes need `/brainstorming`** | `plan.model` and `plan.implement` apply only in a flow started with `/brainstorming`. A `/plan` on its own keeps the model you are on. [Plan mode](#plan-mode) |
| **New: `/dsh-update` refreshes a hand-listed OpenCode Go model list** | A profile whose `cordis.patch.yml` lists the Go chat models under the line `# Official Go chat catalog snapshot` is brought in line with the public Go catalog after a DSH update: new models appear in the picker and retired ones leave it. A profile without that line is not touched. |
| **Changed: a shorter first message for a subagent** | A `delegate` child that runs in the same process no longer gets a second copy of the discipline and your rules in its task. In the measured sessions that first message went from 14–15k characters to under 2k. [Agent team](#agent-team) |

### 0.2.26 — 8 Dec 2026

| | |
|---|---|
| **New: a change to what the team built needs no plan** | In orchestrator mode, a request to change a result the team delivered (wording, layout, a control) goes straight to the agent that built it as a follow-up, then one tester look. No new plan, contract or review card. In one measured session a change of that size took over 50 minutes as a new plan and about 9 as a follow-up. [Orchestrator mode](#orchestrator-mode) |
| **Changed: one view, one worker** | The markup, styles and behaviour of a page or component are one task. A plan that splits them over several workers goes back to the lead once. [Orchestrator mode](#orchestrator-mode) |
| **Changed: no tool-call budgets** | No agent is told to stop at a number of calls, and `delegate` no longer takes `budget`. A task is bounded by its goal and its `Acceptance` line, the done condition. The scout, reviewer and tester roles carry a done condition in every session, in and out of orchestrator mode. A scout, reviewer or tester past `subagent.team.longCalls` (40) is reported to the lead once. [Agent team](#agent-team) |
| **Changed: less waiting in a run** | The harness moves the board rows at dispatch, the advisor counts its readings per plan, and `/orchestrator on` names the roles that run at `xhigh` or `max`. After a tester has looked at a changed view the lead takes one screenshot itself, and a tester compares the result with a reference you gave. [Orchestrator mode](#orchestrator-mode) |

### 0.2.25 — 7 Dec 2026

| | |
|---|---|
| **New: a verdict for every acceptance check** | In orchestrator mode the tester on the plan's last step gets the plan's `Acceptance` checks, numbered `A1`, `A2`, … (plus `LIVE` when the run ends live), and answers each one with `pass`, `fail` or `not run` and what it did. The checkpoint names what failed and what got no verdict, so a thing the tester saw has to be judged and cannot stay a remark beside a pass. Nothing is blocked. [Orchestrator mode](#orchestrator-mode) |
| **New: a held MCP server's instructions wait with its tools** | When `steering.cold` holds every tool of an MCP server, that server's instructions (1,500 characters or more) become a short note until one of its tools is first used. With one 10,000-character server held, a first request went from 23,319 to 20,357 tokens. Off by default. [Steering](#steering-for-deepseek-flash-routes) |

### 0.2.24 — 5 Dec 2026

| | |
|---|---|
| **Measured: what codemode saves** | An agent that calls tools directly takes one model step per call, sends the whole conversation again at every step, and keeps every result in it. A codemode script makes its calls in one step and hands back only what it returns. Across 1,048 real sessions, 7,345 scripts ran 23,766 tool calls, a median of three each: about **31% fewer model steps** and **24% fewer input tokens** than the same calls made directly. One script made 100 calls and returned 612 characters. `node scripts/analyze-codemode-tokens.mjs` prints the same figures for your own sessions. [What codemode saves](#what-codemode-saves) |
| **New: which web tool reads what** | `web_fetch` for a page whose URL you have, `web_search` for a topic. The guide comes with a 60-call comparison of DeepSeek Fetch and Brave LLM Context on the same URLs, and the script that ran it. [URL reading benchmark](#url-reading-benchmark-deepseek-fetch-vs-brave-llm-context) |

### 0.2.23 — 4 Dec 2026

| | |
|---|---|
| **New: `web_search` keeps working when Brave fails** | A query Brave cannot answer (an HTTP error, no connection, no answer within 15 seconds) is answered by DeepSeek deep search instead, with the Brave error named above the answer. It needs `DEEPSEEK_API_KEY`, a key from DeepSeek's own API platform, and it is paid: each such query is billed to that account in DeepSeek tokens. Without the key nothing changes. [Search and fetch providers](#search-and-fetch-providers) |

### 0.2.22 — 2 Dec 2026

| | |
|---|---|
| **Fixed: `web_interact` on pages that stream their content** | On a Next.js route with `loading.tsx` the first step ran while the page still showed its loading state: a click failed with `element not visible (zero size)` and a read returned the skeleton. A step now waits for the streamed content, and `click`, `hover` and `type` wait up to five seconds for a visible element. `press` takes chords such as `Control+k`. [Web tools](#web-tools) |
| **New: orchestrator plans run in parallel waves** | A plan pins the interface two tasks share under `Contract points`, so both sides start in the same wave, and opens `Delivery` with `Live: …` or `Not live: …`. The advisor and the reviewers no longer add work nobody asked for, and a changed page is looked at before it is accepted. [Orchestrator mode](#orchestrator-mode) |
| **New: `grove` page preset, a wider `launch`** | `grove` is a page for plugins, open-source projects and agent toolkits. `launch` now runs 1320px wide with the nav bar edge to edge. [Pages and explainers](#pages-and-explainers-ux_kit) |
| **New: layout checks from DESIGN.md** | `ux_audit` reads a `## Audit parts` block and checks the content width, the parts that make the preset, and a nav bar that should reach the page edges. [Pages and explainers](#pages-and-explainers-ux_kit) |

### 0.2.21 — 2 Dec 2026

| | |
|---|---|
| **New: the TUI sets itself up** | The first `dsh --profile tui` after an install applies the bundle's eight `dsh-tui` patches by itself and asks for one restart; the footer keeps `restart to load Ceulen UI` until then. No script to run. A new install then starts in the `thread` UI style, and `/theme style` changes it; a style you chose earlier is kept. `tui.autoPatch: false` turns this off. [TUI patches](#tui-patches) |
| **Fixed: `/theme style` and the other patches disappeared** | Adding a plugin, or an install in another DSH home, could put the stock `dsh-tui` files back in every profile, because a patch was written through pnpm's hard link into its store. A patched file is now a copy of its own, and a patch that does go missing (a `dsh-tui` upgrade) is applied again at the next start. [TUI patches](#tui-patches) |
| **New: one command for all patches** | `node scripts/tui-patches.mjs apply`, `check` or `revert` replaces the eight separate scripts, and `/ceulen doctor` has a `tui patches:` line. [TUI patches](#tui-patches) |

### 0.2.20 — 2 Dec 2026

| | |
|---|---|
| **New: codemode hands pictures to the model** | A `read_image` inside a codemode script now passes the picture itself to the calling model. One script can make an image with `web_image` and look at it, with no second call. [Codemode](#pictures-in-codemode), [Generating images](#generating-images-web_image) |
| **New: the orchestrator runs an agent team** | Agents have names and keep their context, so the lead gives the next related task to the agent that already knows the code. A brief for a busy agent waits in its queue, a small addition is a follow-up (`T3.f1`) with no plan card, and the team board survives a restart. Two agents that must write the same files at once can: one works in its own copy of the project (`isolate: true`), merged in when it hands off. [Agent team](#agent-team) |
| **Fixed: corrections the lead sent were never counted** | On DSH 0.2.2-rc.5 a `send_message` correction was not recorded, so corrected work showed as `accepted`. Work is now accepted when its board row is marked done, not when the lead moves on. [Agent team](#agent-team) |
| **Changed: the Team panel shows the active wave** | Earlier waves fold into one row; a click or Enter opens them. [Team panel](#team-panel) |
| **Changed: the thread style** | The usage band shows the time left in each window (`0% 4h`, `6% 5D`, `14% 21D`) instead of its name. A call's time sits right after the call, and a subagent's call count and clock right after its task, not at the far edge. A codemode row folds to the calls the script made, and a click shows its output and script. Run `node scripts/tui-style-patch.mjs apply` again to pick this up. [TUI patches](#tui-patches) |

### 0.2.19 — 30 Nov 2026

Fixes for what 0.2.18 added, found in a review of that release.

| | |
|---|---|
| **Fixed: shell commands the secret-file guard did not hold** | A path in quotes with a space in it, a file read inside `$(…)` or backticks, the target of a redirect and a glob such as `.env*` all ran without a question. [Secret files](#secret-files) |
| **Fixed: what counts as your permission** | Naming a file allows it for the session, not for one message. "Do not read .env" allows nothing. A yes to a question that only mentions the file ("Should I add .env to .gitignore?") no longer opens it. |
| **Fixed: `/rewind-files` next to a cloned repository** | A rewind after a repository was cloned into the project wrote files back, reported a failure and kept no undo. The repository is now left in place and named, and a rewind that stops part-way can be undone. [Rewinding files](#rewinding-files) |
| **Fixed: snapshots that stopped for good** | A git run that passed its time limit left a lock behind, and a repository with no commit inside the project made every snapshot fail. |
| **Fixed: false notices at team checkpoints** | `app/not-found.tsx` in a Scope was read as an exclusion, and `Dockerfile` or `Makefile` under `CHANGED:` was not counted. |
| **Fixed: the destructive-command gate** | `grep -rn shred docs` was gated and `rsync --del` was not. |

## Contents

- [What's new](#whats-new)
- [Highlights](#highlights)
- [Requirements](#requirements)
- [Install](#install)
- [Working with a team of agents](#working-with-a-team-of-agents)
- [Feature reference](#feature-reference)
- [Configuration](#configuration)
- [Guides](#guides)
- [TUI patches](#tui-patches)
- [Known gaps](#known-gaps)
- [Credential safety](#credential-safety)
- [Upstream releases](#upstream-releases)
- [Changelog](#changelog)
- [Development](#development)
- [Special thanks](#special-thanks)
- [License](#license)

## Highlights

| You want to | Use |
|---|---|
| Have one model plan and review while cheaper models build in parallel | `/orchestrator` and the `delegate` tool |
| See what every child agent is doing without scrolling | the Team and Subagents side panels, `/dashboard` |
| Get a second opinion on finished work | `/advisor` |
| Stop an agent from deleting work you did not ask it to delete | `/classifier` and rule guards |
| Keep an agent out of `.env`, your SSH keys and saved logins until you say so | the [secret-file guard](#secret-files) |
| Take the project files back to an earlier message | [`/rewind-files`](#rewinding-files) |
| Run many tool calls in one step and keep the noise out of the context | the [`codemode` tool](#codemode): [about 31% fewer model steps](#what-codemode-saves) than direct calls |
| Make an image and have the model look at it in the same step | [`web_image` and `read_image` inside codemode](#generating-images-web_image) |
| Read, capture and click through web pages, your own dev server included | [`web_extract`, `web_screenshot`, `web_interact`](#web-tools) |
| Get a good-looking page or explainer from a cheap model | [`ux_kit` and `ux_audit`](#pages-and-explainers-ux_kit) |
| Keep project knowledge between sessions | [Munin long-term memory](#long-term-memory-munin) and the `munin_*` tools |
| Change settings without editing JSON | `/ceulen-config` |
| Check that everything is wired correctly | `/ceulen doctor` |

## Requirements

- DSH `0.2.2-rc.5` (the `dsh` CLI and `dsh-tui` 0.20.2 profile)
- Node.js `>=24.9.0` for a fresh installation (required by the pinned DSH CLI; the bundle itself supports `>=22.19`)
- On Windows, run the commands below in WSL.

Optional backends, each needed only for its own feature: `gh`, `sg`/`ast-grep`,
`rtk`, Serena, Chrome or Chromium, a Munin server, a Brave Search key, A2A
peers.

The web and browser tools are the ones most people want on day one. Reading
pages needs nothing; `web_screenshot`, `web_pdf`, `web_interact` and the
browser half of `ux_audit` need Chrome or Chromium on the machine; search needs
a Brave key. [Web tools](#web-tools) lists what each tool does and needs.

ceulen-dsh ships no API key and no subscription. You add your own model
provider with `/provider`.

## Install

`ceulen-dsh` is on [npm](https://www.npmjs.com/package/ceulen-dsh). The
package is already compiled and has no runtime dependencies.

### Install from npm

```sh
npm install -g @deepseek-ai/dsh@0.2.2-rc.5
dsh plugin --profile tui add @deepseek-harness-tui/dsh-tui@0.20.2 ceulen-dsh
dsh --profile tui
```

DSH has no `tui` template, so the second command installs two things into the
`tui` profile: the TUI app and this bundle. A plugin is installed with
`dsh plugin`, which runs the package manager inside the profile and mounts
the bundle there; a plain `npm install ceulen-dsh` only downloads it.

The first start finishes the set-up by itself. Part of what Ceulen shows lives
in the TUI app, so the bundle applies its [TUI patches](#tui-patches) to the
installed `dsh-tui` and a notice asks for one restart. After that restart a new
install runs in the `thread` UI style; `/theme style` changes it.

To pin a published release, name it: `ceulen-dsh@0.2.28`, for example.

### Install a release tarball

For a machine without registry access, download `ceulen-dsh-<version>.tgz`
from the [Releases](https://github.com/VietDo1804/Ceulen-DSH/releases) page,
then:

```sh
npm install -g @deepseek-ai/dsh@0.2.2-rc.5
dsh plugin --profile tui add @deepseek-harness-tui/dsh-tui@0.20.2 file:/absolute/path/to/ceulen-dsh-0.2.28.tgz
dsh --profile tui
```

Use the filename of the asset you downloaded. An HTTPS tarball URL works in
place of `file:...`. Do not install from a Git
URL: the compiled `lib/` directory is not committed. Checksums and installer
options are in [release/README.md](release/README.md).

### Build from source

```sh
git clone https://github.com/VietDo1804/Ceulen-DSH.git
cd Ceulen-DSH
npm ci --include=dev
./release/build.sh

# Install BOTH the TUI app and this bundle into a new profile.
bundle_version=$(node -p 'require("./package.json").version')
./release/install.sh --profile tui --with-tui --tarball "$PWD/release/ceulen-dsh-$bundle_version.tgz"
dsh --profile tui
```

The installer creates the profile under `${DSH_HOME:-$HOME/.dsh}/profiles/tui`
and does not replace an existing profile's settings. To share the build, send
the generated tarball (`release/ceulen-dsh-0.2.28.tgz` for this version); the
other machine needs no clone and no build.

### Develop from a checkout

After `npm ci --include=dev` and `npm run build`, link the checkout instead of
installing a tarball:

```sh
dsh plugin --profile tui add @deepseek-harness-tui/dsh-tui@0.20.2 link:"$PWD"
dsh --profile tui
```

Rebuild with `npm run build` after a change and restart DSH. Plugin code does
not hot-reload.

### First run

1. Follow the TUI's first-run setup, or run `/setup`.
   When the notice "Ceulen set up dsh-tui … Restart the TUI to load it" shows
   (the footer keeps `restart to load Ceulen UI`), quit and start
   `dsh --profile tui` once more.
2. Add a provider and key with `/provider`, then pick a model with `/model`.
3. Check the installation:

```text
/ceulen          # version, release line, module status
/ceulen-config   # full-screen settings panel
/ceulen doctor   # compatibility and optional-backend diagnostics
```

`/ceulen` shows the release line (`ceulen-dsh 0.2.28 (stable)`), the pinned
Ceulen version, and which modules are mounted. The bundle composes 35 rows.

### Update

When a newer release is out, the status line shows `bundle <version> available`.
Then, inside the session:

```text
/ceulen upgrade --apply
```

installs that version into the profile you are running. Quit and start `dsh tui`
again to load it; plugin code is not hot-reloaded. Settings and sessions are kept.

Once the target version is published on npm, install it from a terminal by
writing out the version:

```sh
dsh plugin --profile tui add ceulen-dsh@0.2.28
```

`/ceulen upgrade` prints that line with your profile and the current version.
Write the exact version rather than `@latest`: `dsh plugin` is pnpm, and for
about a day after a release pnpm resolves `@latest` and `update` to the previous
version. An exact version installs at once.

Each profile (`tui`, `web`, `acp`) is updated on its own. A profile that links a
checkout or was installed from a tarball is updated the way it was installed,
and `--apply` says so instead of changing where the bundle comes from.

### Release line

`package.json` carries this bundle's own version (`0.2.28`) plus
`release: { line: "stable", distTag: "stable" }`. The upstream Ceulen version it
tracks lives in `upstream.lock.json` (`0.31.0`). The update check follows the
`stable` npm dist-tag only, and reports `unknown` when that tag is missing
rather than offering another line as an upgrade. A cached result is compared
with the version installed now, so an upgrade clears the "bundle … available"
line at once instead of when the cache expires. `/ceulen doctor` prints the
line and dist-tag.

## Working with a team of agents

### Orchestrator mode

`/orchestrator <task>` turns the current session into a **team lead**. The lead
plans, hands out the work, reads every result and corrects it. It does not
build the result itself.

| Command | Effect |
|---|---|
| `/orchestrator <task>` | turn the mode on and submit the task |
| `/orchestrator` or `/orchestrator on` | turn the mode on for the following messages |
| `/orchestrator status` | the team, the plan and whether you approved it, the contract, the counters |
| `/orchestrator approve` | approve the current plan where there is no review card (headless) |
| `/orchestrator off` | leave the mode; running children are not cancelled, and the team board is kept |
| `/orchestrator reset` | start a new, empty team board in this session |

How a run goes:

1. **Orient.** The lead reads what it needs. A choice only you can make, or a
   request it can read two ways, becomes a question to you. It does not guess.
2. **Plan.** It writes `.dsh/plans/<date>-<task>.md` (for example
   `2026-11-23-login-form.md`) with `Goal`, `Scope` (and what is out of
   scope), `Tasks` (`T1`, `T2`, … with owner, write scope, check, wave and
   what the task needs from an earlier one), `Acceptance`, `Delivery` and
   `Assumptions`. It submits the plan by mirroring the tasks on its board.

   `Delivery` opens with one line: `Live: <where you will see the result when
   the run ends>` or `Not live: <what is left, and who does it>`. When you
   named a place (a URL, a running service), getting the result there is part
   of the task; what stands in the way is a question to you before the plan.

   Waves are planned for work side by side. Tasks that only meet at an
   interface (backend and frontend, service and client) share a wave, and the
   plan pins that interface under `Contract points`: exact names, types, one
   example, who provides it and who consumes it. You approve those with the
   plan. A worker task in a later wave has to name the product it waits for
   (`T1: generated client`); a plan that leaves that out goes back to the lead
   before you see it.

   One view is one task. The markup, styles and behaviour of a page, screen
   or component go to one worker, which builds them together on the running
   page and looks at what it made. A plan that gives the stylesheet of a view
   to one worker and its markup to another goes back to the lead once: the
   worker with only the styles would check them against a fixture and never
   see the page. Views, layers and subsystems are what runs side by side.
3. **The advisor reads it.** When an advisor route is set, a second model
   checks the plan against what you asked. Its points go back to the lead
   once; the lead fixes the plan or answers them. The advisor may not add
   work: an idea beyond your request (hardening, limits, wider tests) is
   marked optional, skips the lead and waits for you on the card.
4. **You approve.** The whole plan appears on the plan review card, with what
   the advisor still holds open at the top. The question line carries the
   `Delivery` line and how the waves run (`5 tasks in 2 waves, up to 3 at
   once`). Choose **Approve**, or
   **Keep planning** with feedback that goes back to the lead.
5. **Contract.** When tasks must fit together, the lead writes the plan's
   contract points out in `contracts/<task>/contract.md` (the `contract-first`
   skill). A contract point that has to change is a plan change.
6. **Dispatch.** It briefs the children and sends each wave in parallel.
   For a `muse-ember-1.1-free` scout, keep the brief short: a question,
   likely files and the `path:line` evidence needed. Stop at the answer or
   report where it was not found. No worker checkpoints apply.

   For a native `deepseek-v4.1-flash` worker in `/orchestrator`, the lead
   sends **one** approved task or follow-up at a time. Use plain field lines,
   with exact comma-separated files under the approved task scope (or
   `read-only`), not a directory or glob. For example:

   ```text
   Plan: T1
   Goal: Fix recipients() so duplicates do not consume the limit.
   Scope: src/recipients.mjs
   Expected: A, a, B with limit 2 yields A, B; limit 0 yields [].
   Preserve: First spelling, order, auditRows and existing tests.
   Acceptance: node --test test/recipients.test.mjs passes.
   ```

   Missing fields and out-of-plan paths are refused before dispatch. The
   worker gets three self-checks: identify the smallest change, stay within
   scope or report a blocker, then inspect the diff and run the final check.
   These are instructions, not extra approval rounds or a filesystem sandbox.
   The lead still verifies results at the wave checkpoint.
7. **Checkpoint.** When a wave settles, it reads every report, then accepts,
   corrects or takes over. A task that changed what you see (markup,
   components, styles) is accepted only after a tester has looked at
   screenshots of it in use: the harness adds that look to the next tester
   brief and reminds the lead while the page is unseen. Its worker runs
   `ux_audit` and may not hand off a control in the browser's default style. A review finding is fixed when the
   result does not do what the plan says; anything beyond the plan is not
   scheduled.

   The tester on the plan's last step gets the plan's `Acceptance` checks in
   its brief, numbered `A1`, `A2`, … (plus `LIVE` when `Delivery` says the run
   ends live), and answers each with one line: `pass`, `fail` or `not run`,
   and what it did. The checkpoint names what failed, what was not run and
   what got no verdict. Nothing is blocked by this; a thing the tester saw
   has to be judged, and cannot stay a remark beside a pass.
8. **Report.** It opens with where the result stands (live where you expect
   it, or what is left), then any acceptance check that failed or was not
   run, then what was built and how it was checked, and lists under "Your
   call" the findings that go beyond the plan. After a tester has looked at
   a changed view, the lead takes one screenshot of it itself before it
   reports and holds it against what you asked for: the tester knows its
   brief, the lead read your request.

**Changing what the team built.** When you ask for a change to a result the
team delivered (wording, layout, a control, how the page behaves), in the
middle of a run or after the report, there is no new plan. Your request is
the approval. The lead briefs a follow-up (`Plan: T1.f1`) to the agent that
built that part, a tester looks at the result when it changes what you see,
and the lead reports. If the lead writes a new plan file that would write the
approved plan's files again while that plan's team is still there, the
harness holds the file once and points at the follow-up; written again, it is
a new plan and goes through review. In one measured session a change of that
size took over 50 minutes as a new plan and about 9 as a follow-up.

**A reference you point at.** When you give a URL or an image as the model for
a view ("like this page"), the lead names it in the brief of the worker that
builds the view and of the tester that looks at it. The tester opens the
reference in the same state and reports, per view, where the result falls
short of it.

These parts are enforced by the harness, not left to the prompt:

- **Plan.** Nothing is built before you approve. The review starts when the
  lead mirrors the plan on its board (`todo_write`), before it has written a
  brief, so a plan you send back costs it one small call; a contract write or
  a dispatch on an unapproved plan starts the same review. A `worker` or
  `tester` brief must name its plan task (`Plan: T2`); a task the plan does
  not list is refused. An edited plan comes back to you as a **Plan change**
  before the next board update, dispatch or message to a child, so work
  outside the approved scope cannot start without you. Scouts, planners and
  reviewers only read and may run earlier. The board that submits a first
  plan must show its worker and tester tasks as pending: one that marks them
  started is refused before you are asked.
- **Plan file name.** A new plan file starts with the day it was written, like
  the plans `/plan` saves, so the folder shows when each plan is from. The
  prompt gives the lead today's date; a new file without one is refused with
  the name to use. A plan file that already exists keeps its name.
- **Plan review by the advisor.** Before your card opens, the advisor reads the
  plan with your own messages and the lead's steps beside it. Points from the
  first reading are returned to the lead, and nothing is shown to you yet. The
  second reading only reports: the card's question line says what the advisor
  found, open points are listed above the plan, and **Keep planning** with no
  note sends them back to the lead. A later change to
  the plan is read once, against the plan you approved. A plan in another
  file is a new plan: its first reading goes back to the lead again, and its
  card reads **Plan review**, not **Plan change**. The advisor does not read
  the same turn a second time when it ends. If the advisor cannot
  answer, the card says so and you still get the plan. Turn it off with
  `advisor.planReview` (Config panel → Advisor → Review plans); it works with
  the turn watcher off and follows `advisor.skipModels`.
- **Brief.** `delegate` refuses a task without `Goal:`, `Scope:` and
  `Acceptance:` lines. It appends the handoff rules and the report every child
  ends with (`STATUS`, `CHANGED`, `CHECKS`, `DEVIATIONS`, `BLOCKERS`). A
  `Scope:` may list names in braces (`app/demo/{page.tsx,demo.css}`).
- **Board.** The harness marks a task's board row `in_progress` when the task
  is dispatched and adds the row of a follow-up. The lead writes the board to
  submit the plan and to record what it accepts, not to say that something
  started.
- **Checkpoint.** When every child of a wave has settled, the lead gets one
  notice with the roster and the review steps. After a wave of scouts the
  steps ask for a spot-check of the anchors the plan rests on and a follow-up
  question to the scout, not a second read of the files: the lead asks a scout
  for quoted lines with `path:line`, so its report is enough to plan from.
- **Scope check.** The checkpoint notice compares each report's `CHANGED:`
  list with the `Scope:` of that child's brief and names what does not fit: a
  change outside the scope, a read-only child that wrote, a file two children
  changed. In a git repository the lead also gets a second notice when the
  working tree shows files changed during the wave that no report lists. A
  scope written in words, with no path in it, is not judged.
- **Dropped connection.** A child whose reply was cut by the provider
  connection (`WebSocket error`, `fetch failed` and the like) is not settled as
  failed: it is resumed with its context intact, at most twice per child, and
  the lead is told to wait for it. A third failure, a usage limit, an
  overloaded provider, a model that timed out or any other error goes to the
  lead at the checkpoint as before.
- **Garbled message.** A message between the lead and a child that contains
  terminal control characters is refused at the sender, who is asked to write
  it again as plain text. The other side never receives half a report.
- **Takeover.** The lead's own edit outside `contracts/`, `.dsh/plans/` and
  `.scratch/` is refused once. Sending the same edit again declares a takeover,
  which is counted in `status`. Bash is not gated.
- **Contract.** A child cannot edit inside the lead's contract directory. A
  child that disagrees reports it under `BLOCKERS`.

The mode is tuned for `gpt-6.2-astra` and `gpt-6.2-sol` as lead and says so on
any other model; the rules are the same for every lead. It does not change the
lead's model, permissions or approvals. `/orchestrator on` names every role
that runs at `xhigh` or `max` effort, and the lead when it does: at that level
each step waits on the model's reasoning (one measured tester took about 50
seconds a step at `xhigh`, another about 13 at `medium`), and `medium` or
`high` is enough for most runs. While the mode is on, the footer shows
`Orchestrator`. Restarting the session turns it off; `/orchestrator on` in the
same session brings the team board back.

**Adaptive routing (optional, off by default).** A fresh worker on a task the
approved plan marks `Routing: routine` (mechanical, objectively checkable
work only) may start on an allowlisted `provider/model:effort` instead of the
role's configured route — but only after that route has proved itself on the
same kind of work in this workspace: at least 20 evaluated runs, at least 90%
of recent runs evaluated, a first-pass rate of at least 95% no worse than the
default's, and no quality or availability failure in its last five runs. Only
then does it have to be at least 10% faster (p75, to acceptance), or 10%
cheaper at comparable latency when the provider reports cost with at least
90% coverage. Unknown cost is never treated as free, reused agents and
follow-ups never switch, and only a local preparation failure before the
native activation call can retry once on the default. An ambiguous error
after submission never triggers a second activation. Configure it under `subagent.team.adaptive`:

```json
{ "subagent": { "team": { "adaptive": {
  "mode": "observe",
  "allow": { "worker": ["cheap/fast-worker:low"] }
} } } }
```

`off` (the default) changes nothing; `observe` records what `auto` would
pick without switching; `auto` switches within the allowlist only.
`/orchestrator status` and `team_board` show the evidence and the last
routing decision. Nothing here probes providers or spends calls to learn: a
route earns its evidence from pinned runs you choose to make.

Pilot evidence is limited to the newest 30 matching fresh attempts in 30
days per route and preset. Both routes need 15 measured accepted tasks;
active time includes attributed fixes, not queue or review waits. After a
failure, collect five clean first passes by explicitly pinning the full
`subagent.models.worker` tuple (including effort) in `observe`. Restore the
baseline before comparing. Use a separate DSH home and workspace for fixtures.

Use an explicit `Routing` column (`routine`) or a `· Routing: routine` field
on the approved worker row. Give that row a concrete file scope. Include the
same single test command (for example `npm test passes.`) in `## Acceptance`
and the brief's `Acceptance:` line. The pilot recognizes a narrow set of
commands; it requires a successful matching foreground `bash` result, a
positive `CHECKS:` line, `STATUS: done`, and board acceptance. Missing proof
is not a pass. The committed request must have an explicit effort and the
response must match the provider/model and session preset. Missing preset
identity disables switching. This checks the DSH route, not provider internals.

Routing history uses atomic metadata-only snapshots under
`$DSH_HOME/ceulen/routing/<workspace-hash>/`, up to 200 runs per session,
reading at most 30 recent snapshots. It is separate from the normal team
board. DSH 0.2.2-rc.5 has no verified USD field in `TokenUsage`: cost is
unknown and cannot justify switching on this runtime. No measured speed or
cost benefit has been established for production workloads.

#### Agent team

The children of a lead are a team, not one-off helpers. Each agent has a name
and keeps its context for the whole run.

| The lead writes | What happens |
|---|---|
| `delegate` with `role` | a new agent starts. It is named `<role>-<n>` (`worker-1`), or what the lead passes as `name` (`worker-tax`) |
| `delegate` with `agent: "worker-1"` | that agent gets the brief as its next task, with everything it learned still in its context |
| `Plan: T3.f1` in a brief | a **follow-up** on plan task T3. It needs no plan edit and no plan card, and it goes to the agent that did T3 unless the lead names another |
| `mode: "interrupt"` with `agent` | the agent's running task is parked for the new one. When the new one is reported, the harness puts the agent back on the parked task |
| `priority: "high"` | a brief that has to wait goes to the front of the queue (`normal` and `low` follow) |
| `isolate: true` | a new worker or tester works in **its own copy** of the project, so it can write files another agent is writing right now. Its changes are merged in when it hands off |
| `send_message` starting with `[T3]` | an answer or a correction for the task the agent is on |
| `team_board` | the board as a table: agents, runs, the queue and problems. `interrupt: "worker-1"` stops an agent; `cancel: "q2"` takes a queued brief back |

Rules the harness holds:

- **One running task per agent.** A brief for a busy agent waits in its queue
  and is delivered when the agent reports. The wave's checkpoint waits for
  queued work too, so the lead reviews the wave once.
- **Queue by default, interrupt on request.** Nothing interrupts an agent
  unless the lead writes `mode: "interrupt"` or stops it through
  `team_board`. Stopping an agent drops the briefs queued for it and says
  which.
- **Two writers in one place do not run at once.** A brief whose `Scope:`
  names files a running agent is writing waits behind that agent. That holds
  for two briefs sent in the same step too. Only tokens that are certainly
  paths count (an extension, a glob, a trailing slash, or an existing path).
- **Unless one has a copy of its own.** With `isolate: true` the new agent
  works in a copy of the project and waits for nobody:
  - The copy holds the working tree as it stands, uncommitted work included.
    It is a small repository of its own under `$DSH_HOME/ceulen/team-copies/`.
    Nothing is written to your `.git`, your index or your branches.
  - When the agent hands off, the harness merges its changes into the
    project file by file. A file both sides changed is merged three-way.
  - Where both changed the same lines, the project keeps its version. The
    checkpoint names the file, and the copy gets it with conflict markers on
    top of the current project. The lead gives that agent a follow-up to
    resolve it, and the next handoff merges the result.
  - The agent stays in its copy for the rest of the run. A run that fails
    merges nothing.
  - The lead's directory must be in a git repository. Ignored files are not
    in the copy, except the names in `subagent.team.copyLinks`
    (`node_modules` by default), which are linked to the project's.
  - A clean text merge can still be wrong in meaning (a test placed inside
    another test, for example). Run the checks on the merged project before
    a review.
- **No free slot is not an error.** When DSH has no slot for another running
  agent, the start waits in the queue and runs when a slot frees.
- **A message names its task.** A lead's `send_message` to an agent starts
  with the task in brackets. One without a tag is sent back with the tag to
  use. One about another task is refused: other work is a brief, so it goes
  through the queue.
- **A follow-up stays inside its task.** `T3.f1` may write only where the
  plan lets T3 write. A follow-up that writes elsewhere is refused as a plan
  change, which is your decision.
- **Editing an approved plan is held once.** The lead's first edit of a plan
  you approved is sent back with the two ways to go: a follow-up for a small
  addition, or the same edit again for a real change, which then comes to you
  as a **Plan change** card.
- **Acceptance is a decision.** Work on a plan task reads `accepted` when the
  lead marks its board row done. Work the lead went past without a word reads
  `not reviewed`. A correction marks the earlier run `corrected`, and a
  follow-up marks it `follow-up sent` until the row is done.
- **Reports carry the numbers.** The handoff report asks for each command
  with its counts. A `done` report from a worker or tester with no `CHECKS`
  line is named at the checkpoint, with the advice to ask that agent instead
  of running the checks again.
- **A reviewer's typed reply carries the handoff.** Its JSON object also has
  `status`, `changed`, `checks` and `blockers`, so a blocked review shows as
  blocked.
- **Context.** An agent that gets its next task at or above half of its
  context window is compacted first (`subagent.team.compactAt`). DSH writes
  the summary; the new brief stays whole, and it carries the harness's record
  of what that agent did on the team (tasks, status, changed files, the plan
  and contract paths). This needs an agent preset with a compaction engine.
  DSH's own presets (`standard`, `ptc`, `minimal`) all have one.
- **Problems reach the lead.** An agent with no activity for
  `subagent.team.stallMinutes` is reported to the lead once per run. A
  message that an agent's inbox accepted and no step picked up within
  `subagent.team.deliverSeconds` shows under the Team panel's problems and
  on the board.
- **No task has a call budget.** A brief is bounded by its goal and its
  `Acceptance` line, the done condition, and every agent works until that is
  met. A count of calls says nothing about whether the work is done: with
  budgets of 4 or 5 calls every scout reported `partial`, and workers were
  sent back to finish. A scout, reviewer or tester that has made more than
  `subagent.team.longCalls` tool calls is reported to the lead once; the
  agent is told nothing, and the lead decides whether to leave it, redirect
  it or interrupt it.
- **The board is on disk.** The team, every report and decision, and your plan
  approval are saved under `$DSH_HOME/ceulen/team/`, one file per lead
  session, and removed after 14 days without a change. After a restart,
  resume the session (`/resume` in the TUI) and run `/orchestrator on`: the
  board comes back, and the lead is told which runs were cut off and which
  queued briefs were lost. The agents keep their names and their context.

Two limits to know:

- A parked task loses the step that was running when it was stopped (a test
  run, for example). The agent is told to do that step again.
- Peers do not message each other. Everything goes through the lead.

Which DSH preset a role runs on is `subagent.presets`; a role without an
entry runs on the lead's preset. A fair default is `standard` for every role:

| Role | Preset | Why |
|---|---|---|
| worker | `standard` | Edits are direct `edit` and `write` calls, which is what the cheap-model tuning and the harness's guards are built on |
| tester | `standard` | A `ptc` program stops after 120 s unless the model asks for more (600 s at most). A long test run fits a plain `bash` call better |
| planner | `standard` | It makes few calls |
| reviewer | `standard` | `codemode` already lets it read a diff and its files in one call. In one run on the same diff, `ptc` returned the same finding sooner (31 s against 78 s) for about 30% more tokens |
| scout | `standard` or `ptc` | `ptc` suits a survey that reads many files and returns little. The gain is small when the scout would use `codemode` anyway |

On `ptc` the model sees one tool, `run_code`, and calls the others from
inside a program. The call count on the board is of those inner calls, not
of the programs.
The reviewer and the scout stay read-only on `ptc`: the program runs in the
session's sandbox.

#### Team panel

While the mode is on, a **Team** side panel opens beside the chat and shows how
the lead runs the team:

```
 chat …                              │ ◆ Team · glm-5.3 lead                   wave 2
                                     │
                                     │   Plan ✓  Contract ✓  ▸ Dispatch  Review  Report
                                     │   plan     Add tax and loyalty     approved
                                     │   contract contracts/tax-loyalty-receipt
                                     │   board    ━━━━━━━───────────── 2/6
                                     │
                                     │ WAVE 1 · reviewed                        1m30s
                                     │ ✓ worker · T1 · Tax module            accepted
                                     │ ↻ worker · T2 · Loyalty module       corrected
                                     │
                                     │ WAVE 2 · running                           30s
                                     │ ⠧ worker · T3 · Receipt options            29s
                                     │     Goal    Integrate tax + loyalty into the receipt
                                     │     Scope   src/receipt.js, test/receipt.test.js
                                     │     Accept  npm test green; pinned 6-line example
                                     │     todo ━━━━━━━───────────── 1/3
                                     │
                                     │ NEXT
                                     │ ○ [reviewer] independent review
                                     │
                                     │ 1 checkpoint · 1 correction · 0 takeovers
```

- The rail is the lead's loop. A step it skipped shows `–`.
- The `plan` row says `draft`, `needs you` while the review card is open, or
  `approved`.
- A wave is everyone dispatched between two checkpoints. A running child shows
  its brief (or the correction it is fixing), its todo, model and context.
- After the checkpoint each run shows the lead's decision: `accepted`,
  `corrected`, `follow-up sent`, `lead took over`, `not reviewed`, or what
  stands in the way (`blocked` with the agent's blocker, `partial`, `failed`,
  `cancelled`). A run parked for an interrupt shows `paused`.
- `QUEUE` lists the briefs that wait, in delivery order, with the reason
  (`agent busy`, `no free slot`, `behind worker-1`).
- A line starting with `!` is a problem: a stalled agent, an undelivered
  message, a run that has taken many calls.
- `AGENTS` has one row per agent: its name, what it is on or `idle`, how many
  tasks it has had, and how full its context is.
- `NEXT` lists what the lead's board still has pending.
- Only the active wave shows: the one still running or waiting for the
  lead's review, or the newest one when nothing is active. The waves before it
  fold into one `▸ 9 earlier waves · 1 corrected` row; click it, or press
  Enter while the panel has focus, to show them all again.
- Each new plan file starts a new round. The team map counts only the current
  plan.

When the panel has room left under those rows, it draws the **team map**: the
lead, the plan's task list, and one box per role.

```
        ┌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┐
        ╎             glm-5.3 · team lead              ╎
        ╎   splits the work · never writes the code    ╎
        ╎               effort ▮▮▮▮▮ max               ╎
        ╎              [ wave 2 running ]              ╎
        └╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌┘
                               ◆
                               ▼
┌──────────────────────────────────────────────────────────────┐
│ PLAN TASKS  [ 1/4 ]                                  tasks 4 │
│ T1 Tax module              worker    ━━━━━━━━━━━━ done       │
│ T2 Loyalty module          worker    ─────━━━──── ⠧ fixing   │
│ T3 Receipt options         worker    ━━━━──────── ⠙ running  │
│ T4 Independent review      reviewer  ──────────── wave 3     │
│ the lead assigns · each wave is reviewed before the next     │
└──────────────────────────────────────────────────────────────┘
                               ◆
                               ▼
  » team · 3 subagents · own context each · fixes by message «
                  ▼                        ▼
       ┌──────────────────────┐ ┌──────────────────────┐
       │        worker        │ │       reviewer       │
       │ deepseek-v4.1-flash  │ │    glm-5.3-flash     │
       │   [ ⠸ 2 running ]    │ │     [ waiting ]      │
       │ ━━━━━━━───────────── │ │ ──────────────────── │
       │    1/3 tasks done    │ │    0/1 tasks done    │
       │    ↻ 1 correction    │ │   ✓ no corrections   │
       └──────────────────────┘ └──────────────────────┘
```

- A task row shows its owner, a bar and where it stands: `wave N` before its
  turn, `running` (the bar follows the child's todo list, or sweeps when there
  is none), `in review`, `done` once the lead accepted it, or `fix sent`,
  `fixing`, `blocked`, `partial`, `failed`, `cancelled`, `taken over`. The
  owner and wave come from the plan's task table, the title from the board.
- A role box shows the route that role runs on, how many of its tasks are
  done, and how many corrections the lead had to send.
- The map only uses free space. On a short panel it drops the lead box, then
  the role boxes; when the task list does not fit either, it is left out. It
  needs a panel at least 42 columns wide.
- While the map shows, `NEXT` is left out: the task list has the same tasks
  as `wave N`.

The panel never takes keyboard focus, is not reopened once you close it, and is
removed when the mode is turned off.

### Delegation and roles

The `delegate` tool starts a child agent with a fresh context and one of five
roles: `planner`, `reviewer`, `scout`, `tester`, `worker`. Each role has its own
persona and model route, so a strong model can lead while cheaper models do the
bulk of the work. `/subagent` shows the route of every role; see
[Subagent routes](#subagent-routes) to change them. DSH's native `subagent`,
`subagent_fork` and `workflow` tools remain available.

A child is a session of its own: it sees only its brief, never asks you for
approval (what would need it is refused) and cannot delegate further. It keeps
its parent's sandbox, with one exception: the `reviewer` and the `scout` are
held read-only by the harness. Their session is put in the read-only sandbox
before their first tool runs, `edit`, `write` and `apply_patch` are refused,
and so is a request for wider access. A check that writes files belongs to a
`tester`. The `planner` is read-only by its persona only.

### Subagents panel

Outside orchestrator mode, a **Subagents** panel opens while children run:

```
 chat …                                        │ ◆ Subagents        2 running · 1 done
                                               │
                                               │ ⠼ scout · Survey auth code       41s
                                               │   muse-spark-1.3-contributor · xhigh
                                               │   Working…
                                               │   todo ━━━━━━━━──────────── 2/5
                                               │    ✓ Find the emitter
                                               │    ▸ Capture exact lines
                                               │    ○ Report back
                                               │   ctx 26k/1M · 3% · cache 47%
                                               │
                                               │ ✓ worker · Add login form      1m12s
                                               │ Ctrl+A dashboard
```

Each running child is a card with its role, model and effort, todo list,
context use and cache hit rate. Finished children shrink to one line. The panel
opens when a batch starts and closes 60 seconds after the last child ends,
unless you focused it or opened it yourself (`Ctrl+B`; `Esc` returns to the
chat).

Both panels need fullscreen mode and at least 93 columns. Elsewhere, the same
data shows as up to three rows above the prompt:

```
◆ Subagents  2 running · 1 done                         Ctrl+B panel · /agentbar
  ⠹ scout · Survey auth code   ⏵ Narrowing the search…   todo 2/5 · 7 steps · ctx 22k · 1m12s
  ⠼ worker · Add login form    Writing the form component…   4 steps · ctx 31k · 48s
```

| Command | Effect |
|---|---|
| `/agentbar` | print every child of the session |
| `/agentbar auto off` / `on` | keep the panels manual, or open them automatically again |
| `/ceulen module off agentbar` | remove the panels and the band |

Opening a panel automatically without interrupting your typing needs the
[panel patch](#tui-patches). Without it the panels stay on `Ctrl+B`.

### Dashboard

`/dashboard` (or `Ctrl+A`) opens a read-only view of tasks, agents and activity
in the current session. `Tab` and `Shift+Tab` switch between the three lists,
arrows navigate, `Enter` opens detail, and `Esc` goes back. Opening it never
starts work and never changes the model or the approval policy.
`/dashboard status` prints a summary without the full-screen view.

## Feature reference

Every area below is a module. `/ceulen modules` lists them, and
`/ceulen module off <name>` turns one off.

### Agents and review

| Area | What it gives you |
|---|---|
| Orchestrator | `/orchestrator`: the team-lead mode described above |
| Subagent roles | `delegate` with five role presets; `/subagent` shows the routes. On DeepSeek flash leads, at most one notice per turn asks whether a `scout` or a `reviewer` would pay off (`subagent.nudge`) |
| Agent bar | the Team and Subagents side panels, the progress band, `/agentbar` |
| Dashboard | `/dashboard`: tasks, agents and activity |
| Advisor | a second model reviews settled work and leaves one note with a severity; `/advisor`, `advisor` tool |
| Plan mode | `/brainstorming` takes an idea through Brainstorm → Plan → Implement with a model route for each phase; submitted plans are saved to `.dsh/plans/`; `/plan-approve` |
| Goal recovery | an active goal is resumed automatically after a provider error or `Esc` |
| Cron | `cron` tool and `/cron`: persisted jobs that fire into the live session |

### Safety and rules

| Area | What it gives you |
|---|---|
| Classifier | `/classifier`: audits bash commands and can gate destructive ones against what you actually asked for; `classify` tool for typed decisions |
| Rules | sticky rules in `.dsh/RULES.md`, a rulebook served by `rule_get`, and `when-*` guards checked before every tool call; `/rules` |
| Secret files | a call that names `.env`, `~/.ssh`, a saved login or the DSH credential store waits until you allow that file. [Guide](#secret-files) |
| Rewind files | `/rewind-files`: the project files as they were at an earlier message, with undo. [Guide](#rewinding-files) |
| Ponytail | `/ponytail off\|lite\|full\|ultra`: prompt discipline against over-engineering, sent to the `steering.models` routes, with review and audit skills |
| Web guard | fetch and capture refuse non-public targets; loopback and LAN dev servers stay reachable for audits |

### Tools

| Area | What it gives you |
|---|---|
| Codemode | `codemode`: one JavaScript program calls every visible tool, and only its result reaches the model; a `read_image` inside it passes the picture on. [Guide](#codemode) |
| Repair | `apply_patch`, `read_slice` |
| Web | `web_extract`, `web_map`, `web_status`, a Brave search provider and a fetch fallback; native `web_search` and `web_fetch` remain. [Guide](#web-tools) |
| Images | `web_image`: PNG files from a prompt, through Gemini web, ChatGPT, Z.AI or any OpenAI-compatible endpoint. [Guide](#generating-images-web_image) |
| Browser capture | `web_screenshot`, `web_pdf`, `web_interact` through local headless Chrome or Chromium: public sites, `localhost` and LAN dev servers, and pages in the session's folder |
| Structural search | `ast_grep`, `ast_edit` when the `sg` binary is installed |
| Semantic find | `jfind`: describe a behaviour, and the model judges candidate files and passages |
| GitHub | read-only `github` tool over the `gh` CLI |
| RTK | `rtk` tool and `/rtk`: rewrite a supported command, then run it with bash |
| NotebookLM | `notebooklm` CLI bridge with gates for destructive and login actions |
| A2A | `a2a_peers`, `a2a_list`, `a2a_call`, `a2a_status`: outbound calls to other agents |
| Serena | `/serena`: status and the exact MCP row to add (it follows the installed serena-agent version); `/serena cold` keeps the navigation tools in the list and holds the rest |
| Tool budget | `/ceulen tools` shows what the tool schemas cost; `tools.cold` holds rarely used tools out of the prompt and `ceulen_tools` finds and calls them on demand |

### Memory, models and interface

| Area | What it gives you |
|---|---|
| Memory | [Munin long-term memory](#long-term-memory-munin): `munin_search`, `munin_get`, `munin_store` and eight more tools, a Memory Protocol in the prompt, `/munin-status`, an optional failover server |
| Steering | prompt hints, `/steering` and extra tool habits, for DeepSeek flash routes only |
| Providers | `/zai` and `/provider-compat`, with ready provider recipes |
| Usage | `/usage`: subscription windows and credits for OpenCode Go, Z.AI, Command Code and Codex, plus a footer segment |
| Context | `/context`: a colored grid of what fills the context window, by category |
| UX | `/ux off\|lite\|strict\|auto` design guidance, `ux_kit` (picks a design preset from the request, writes `DESIGN.md`, tokens and the motion, state and diagram kit files; bundles a page into one HTML file) and `ux_audit` (static checks, six viewports, screenshots, motion checks) |
| Themes | 104 Ceulen Pi themes converted to DSH themes (`ceulen-<name>`), plus the `skins` and `thread` UI styles |
| Skills | all 20 bundled skill packs registered (15 ported from Ceulen) |
| Config | `/ceulen-config`: full-screen settings panel |
| Status | `/ceulen`, `/ceulen modules`, `/ceulen tools`, `/ceulen doctor`, `/ceulen update`, `/ceulen upgrade --apply` |
| Evolve | a weekly audit of past sessions that groups recurring tool errors into a report; `/evo`, `/evo-status` |
| Herdr | optional: a `herdr` skill and a `delegate` runner that puts a child in its own terminal pane |

DSH's own features stay as they are: todo, native subagents and workflows,
attachments, permissions and sandbox, shell jobs, grep and glob, notifications.

## Configuration

Settings live at `$DSH_HOME/ceulen/settings.json` (mode `0600`). The main keys
and their defaults:

```json
{
  "schemaVersion": 1,
  "disabled": [],
  "upstream": { "enabled": true, "intervalHours": 24 },
  "advisor": { "provider": "zai", "model": "glm-5.3", "reasoningEffort": "max", "fallbacks": [], "skipModels": ["gpt-6-astra"], "watch": false, "minToolCalls": 1, "planReview": true },
  "classifier": { "provider": null, "model": null, "audit": true, "enforce": false, "fallbacks": [] },
  "tools": { "cold": ["a2a_call", "a2a_list", "a2a_peers", "a2a_status", "jfind", "munin_delete", "munin_share", "web_interact", "web_map", "web_pdf", "web_screenshot"] },
  "munin": { "project": "", "baseUrl": "", "allowProjectConfig": false, "brief": { "enabled": false, "maxChars": 600, "recencyDays": 30 } },
  "cron": { "enabled": true, "tickMs": 30000 },
  "rules": { "guards": "audit" },
  "ponytail": { "level": "full" },
  "ux": { "mode": "off" },
  "usage": { "enabled": true, "showStatus": true, "intervalMinutes": 5, "providers": [] },
  "codemode": { "enabled": true },
  "rtk": { "enabled": true },
  "subagent": { "roles": { "fast": ["*"], "coder": ["*"], "smart": ["zai/glm-5.3:max"] }, "models": {}, "thinking": {} },
  "a2a": { "peers": [] }
}
```

### Config panel

`/ceulen-config` edits that file in a full-screen panel with nine tabs:
Appearance, Model, Memory, Context, Shell, Tasks, Providers, Tools, Plugins.

| Key | Action |
|---|---|
| `↑` / `↓` | move between rows |
| `←` / `→` or `Tab` | switch tabs |
| `Enter` | edit a value (text and numbers edit inline, enums cycle, toggles flip) |
| `Esc` | save and close |

- Model rows open a filterable list of every model your providers advertise.
  A typed `provider/model[:effort]` is accepted when the list has no match, and
  `-` clears the row.
- Model → Full tuning holds the models that get the full text
  (`steering.models`): five slots, each picked from the model list. See
  [Steering for DeepSeek flash routes](#steering-for-deepseek-flash-routes).
- API-key rows (Munin, Brave, Z.AI) mask the input and write to the DSH
  credential store, so a key never lands in `settings.json` or the transcript.
- `/ceulen config <tab>` prints one tab; `/ceulen config --raw` prints the
  redacted file.

In the TUI the command is `/ceulen-config` because DSH keeps bare `/config`
for itself.

### Subagent routes

| Setting | Meaning |
|---|---|
| `subagent.roles` | maps the `fast`, `coder` and `smart` aliases to ordered `provider/model[:effort]` chains; `*` inherits the parent's route |
| `subagent.models` | overrides one role, for example `"reviewer": "@smart:high"` |
| `subagent.thinking` | overrides one role's reasoning effort |
| `subagent.team.compactAt` | share of its context window (default `0.5`) at which an agent is compacted before its next task; `0` turns that off |
| `subagent.team.stallMinutes` | minutes of silence (default `6`) after which a running agent is reported to the lead; `0` turns that off |
| `subagent.team.deliverSeconds` | seconds (default `120`) after which an accepted, undelivered message shows as a problem; `0` turns that off |
| `subagent.team.longCalls` | tool calls (default `40`) after which a running scout, reviewer or tester is reported to the lead once; the agent is told nothing. `0` turns that off |
| `tui.autoPatch` | apply the bundle's [TUI patches](#tui-patches) when a TUI session starts and finds one missing (default `true`) |
| `subagent.team.copyLinks` | ignored paths linked into an agent's own copy of the project (default `["node_modules"]`), relative to the repository top |
| `subagent.presets` | picks a DSH preset per role, for example `{"scout": "ptc", "worker": "standard"}` |

`/subagent` prints the effective route of every role. Settings are read again
for each `delegate` call, so a change applies to the next child. A role's
effort applies when the role resolves to an explicit route; an inherited `*`
route keeps the session's own effort.

### Secrets

Secrets belong in the environment or the DSH credential store, never in the
settings file:

```sh
export MUNIN_API_KEY=... MUNIN_PROJECT=...
export ZAI_ANTHROPIC_API_KEY=...
export GITHUB_TOKEN=...          # optional, for upstream release notes
```

An environment variable wins over the stored value of the same name.

## Guides

### Codemode

`codemode` lets the model write one JavaScript program instead of a chain of
tool calls. Every tool the agent can see is bound as `tools.<name>(args)`, and
only the program's return value and `console.log` output reach the model.

```js
const results = await Promise.allSettled([
  tools.bash({ command: 'git status --short', description: 'Show status' }),
  tools.bash({ command: 'git diff --stat', description: 'Show diff stat' }),
]);
return results.map(result => result.status === 'fulfilled' ? result.value : String(result.reason));
```

- `code` is the body of an async function: top-level `await` and `return` work.
- Tool names are exact. Use `tools['mcp__server__tool']` for names that are not
  identifiers. A typo such as `tools.Bash` gets a "did you mean" hint.
- A failed, blocked or denied call rejects. Nested calls go through the full
  tool pipeline, so approvals, guards and sandbox policy still apply.
- Calls resolve to structured values (bash output is `r.stdout.text`; `read`
  returns `{ lines: [{ number, text }] }`).
- Output past about 6k characters is truncated in the middle and the full text
  is written to `$DSH_HOME/ceulen/spill/` (kept 48 hours; not `/tmp`, which a
  sandboxed shell cannot see: see "Where large tool results go"). The notice says which parts were cut and prints
  the command that reads one part back (`scripts/spill-page.mjs`), sized to
  fit the same budget.
- A first line `// @options: {"timeout_ms": 60000, "max_output_chars": 4000}`
  changes the deadline (default 120 s, max 600 s) and the output budget.
- `state.store({ key, value })` and `state.load({ key })` keep small JSON
  values in memory for the life of the session.

It is on by default. Turn it off in `/ceulen-config` → Tools → Codemode and
restart DSH. Scripts run in a Node subprocess with the same trust as bash; it
is not a security sandbox.

#### What codemode saves

An agent that calls tools directly works one model step at a time. The model
asks for a call, the harness runs it, the result is added to the conversation,
and the whole conversation goes to the model again for the next step. Three
file reads are three steps, and all three files stay in the conversation until
the session ends or is compacted.

A codemode script makes its calls inside one step. The results stay in the
script, and the model receives only what the script returns or logs.

```text
Direct calls: three reads                  Codemode: one script

step 1  send 52k tokens         -> read A  step 1  send 52k tokens  -> script reads A, B, C
step 2  send 52k + A            -> read B          and returns the lines that matter
step 3  send 52k + A + B        -> read C  step 2  send 52k + those lines -> answer
step 4  send 52k + A + B + C    -> answer
```

52k input tokens is the median conversation a step carried when it ran a
script, in the sessions measured below.

| | Direct tool calls | One codemode script |
|---|---|---|
| Model steps for N calls | About N. A model can put several calls in one step; in the sessions below it put in 1.19 on average | 1 |
| The conversation is sent to the model | Once per step | Once |
| A call's result | Enters the conversation whole and is sent again at every later step | Stays in the script. The model gets what the script returns: 6k characters at most by default, the rest goes to a file |
| Choosing the next call from a result | A new step | A line of JavaScript |
| Filtering, counting, joining results | The model reads everything and works it out | The script does it, and the model reads the answer |

**Measured on real work.** The figures are from 1,048 DSH sessions run with
this bundle between 22 Oct and 5 Dec 2026, on DeepSeek flash, GPT sol, GLM and
other models. They are everyday coding sessions, not a benchmark.

| | |
|---|---|
| Sessions that used codemode | 563 of 1,048 |
| Scripts and the tool calls they ran | 7,345 scripts, 23,766 calls. Median 3 per script, 86% ran two or more, the largest ran 100 |
| Calls per model step without codemode | 1.19, over the 484 sessions that never used it |
| Model steps | 28,697 taken. The same calls made directly add about 12,900: **31% fewer steps with codemode** |
| Input tokens | 3.37 billion sent. The same calls made directly add at least 1.08 billion: **24% fewer with codemode** |
| What a script hands back | A median of 2,700 characters, and 91% stay within the 6k budget. The 100-call script fetched pages and wrote files, and returned 612 characters |

How to read these figures:

- **They are an estimate, not an A/B test.** The counts of scripts, calls,
  steps and tokens are exact. The comparison assumes the model would have made
  the same calls directly, at 1.19 calls a step.
- **Tokens are not money.** 97% of that input was read from the provider's
  cache, which costs less than fresh input. The bill falls by less than 24%.
  Each step not taken is also one model round trip you do not wait for.
- **The input figure is a floor.** It counts each spared step at the size the
  conversation had when the script ran. Direct results would have made the
  later steps larger, and that is not counted.
- **A script costs output tokens to write**: a median of 701 characters. A
  script that only wraps one call and returns its result whole saves nothing,
  and its result tells the model to call that tool directly next time.
- **Short results do not get shorter.** For `bash`, `read`, `grep` and `glob`,
  an average of 1,154 characters per call reached the model through a script,
  against 2,072 for direct calls. The medians go the other way (1,068 against
  610): a script cuts the long results, and adds a little around a short one.

To get the same figures for your own sessions:

```sh
node scripts/analyze-codemode-tokens.mjs          # every project under $DSH_HOME/sessions
node scripts/analyze-codemode-tokens.mjs <dir>    # one project's or one session's folder
```

It reads the session logs with `zstdcat` and prints counts, sizes and token
totals only: no prompt or result text.

#### Pictures in codemode

**Codemode supports images.** A successful `read_image` inside the program
passes the picture itself to the calling model, beside the script's text
result. A model can make an image, look at it and judge it in one call:

```js
const made = await tools.web_image({ prompt: 'a red fox in the snow, watercolor', n: 1 });
const file = made.split('\n').find(line => line.startsWith('file: '))?.slice(6);
if (!file) return made; // no image: the text says which providers were tried
return await tools.read_image({ file_path: file });
```

- Only `read_image` passes pictures on. Several calls attach in the order they
  ran, up to the deployment's per-message image count and size limits. A note
  says what was left out.
- A picture already read is kept when a later line of the script fails.
- `web_screenshot`, `web_interact` and `ux_audit` return no picture through
  codemode. Call them directly when the model needs to see the capture.
- The route's model must accept image input. On a text-only model
  `read_image` fails with `IMAGE_UNSUPPORTED_MODEL`, and the script gets an
  error, not a picture. Making an image does not let a text-only model see
  it.

### Advisor

A second model reviews the work after a turn settles and leaves one note with
a severity. `blocker` and `concern` notes wake a follow-up turn; `nit` notes
wait. It is off by default, so no model is called until you turn it on:

```text
/advisor model zai/glm-5.3:high, opencode-go/deepseek-v4-pro
/advisor on
/advisor status
```

- The route is a chain: the second entry is the fallback. The `:high` suffix is
  the reviewer's reasoning effort.
- The review sees your latest request and the diff of the files the turn
  touched, so it judges the actual request and the actual edit.
- `advisor.skipModels` lists main models that should not be reviewed
  (`gpt-6-astra` by default).
- In [orchestrator mode](#orchestrator-mode) the advisor reads the lead's plan
  before you approve it (`advisor.planReview`, on by default), and the turn
  watcher waits while the lead's children are running: it reviews the turn
  that reports.
- `Esc` cancels a running review.

### Classifier and the destructive-command gate

`/classifier` audits every bash command. With enforcement on, a destructive
command is judged against your latest request and your latest answer to a
question. Tool output never counts. A target you named passes; a general goal
does not authorize deleting anything else. Whole-tree git discards
(`git checkout -- .`, `git restore .`, `switch -f`) are gated like
`reset --hard`.

The gate also covers the other ways to lose work for good: `git branch -D`,
deleting a remote branch or tag (`push --delete`, `push origin :name`,
`--mirror`, `--prune`), `stash drop` and `stash clear`,
`worktree remove --force`, `reflog expire`, `filter-branch`; bulk deletes that
take their targets from another command (`find -delete`, `find -exec rm`,
`xargs rm`); `rsync --delete`; writes to a disk device (`dd of=/dev/…`,
`mkfs`, `shred`, `wipefs`); and container volumes (`docker volume rm`,
`docker compose down -v`). The safe neighbours stay ungated: `branch -d`
refuses to drop unmerged work by itself, and `stash pop` loses nothing.

Enforcement is off until you turn it on with `/classifier enforce on`.

Set the decision model with `/classifier model <route>[,<fallback>]`. A
`typesafe/jev-*` route on OpenRouter is used for decisions only and needs
`OPENROUTER_API_KEY`.

### Steering for DeepSeek flash routes

For routes listed in `steering.models` (default `deepseek-v4.1-flash` and
`deepseek-flash`), and for no other model:

- every `RULES.md` rule marked `when-model: tuned` is in the prompt (see
  [Rules and guards](#rules-and-guards));
- a playbook in the prompt shows an efficient way to work: one opening
  codemode batch of searches and reads, a need → tool map, and delegating only
  when it pays;
- the Ponytail discipline (`/ponytail`), the steering note and the RTK note
  are in the prompt. Another model gets none of the three: on a frontier model
  they changed no result and each is one more constraint to read;
- a bash call that only greps, cats or finds files is not run. The reply names
  the equivalent `grep`, `read` or `glob` call. Sending the same command again
  runs it, and so does a command you typed out yourself in your message.
  `steering.bashLookups: "off"` disables this;
- a bash call that only takes headless-Chrome screenshots is redirected to
  `web_screenshot` the same way;
- `web_interact` gains named browser sessions, a `hover` step, `text=Label`
  selectors and `screenshot: false`.

Every other route keeps the untuned tools, and a `/model` switch swaps the two
sets before the next step.

The list is yours to change, in `/ceulen-config` → Model → Full tuning: up to
five models, one per slot. A slot picks a `provider/model` from the model list;
the "All as text" row also takes a bare model id (`deepseek-v4.1-flash`
matches every provider that serves it) or `*` for every model. A change
applies from the next request. The text was written for DeepSeek flash and
measured on it; on a model you add, check that it helps.

Every other route also loses five of DSH's own prompt notes: the ones that
send a model to `read`, `glob` and `grep` in place of a shell command, and to
a `read` before each `edit` or `write`. A frontier model reads a file range
with one shell command where those notes cost it several calls; on
gpt-6.1-sol the same fix took about 40% fewer tokens without them. The tools
stay, and so do the notes on exit codes, background jobs and untrusted web
content.

`steering.cold` (tool names, such as MCP tools a route never uses) is held
behind `ceulen_tools` on those routes, and also on the routes in
`steering.coldModels`, which get that hold and nothing else of the steering.
For a lead on a 272k window such as `gpt-6.2-astra`, holding the 27
openmotion/renesas MCP tools cut the first request from 33k to 18k tokens.
A child on a route outside both lists still gets those tools.

An agent that holds such tools gets a short `Held tools` note in its prompt:
the held names grouped by MCP server, and the way in (`ceulen_tools` search,
then call; `tools['<full name>']` inside codemode). A call to a held tool by
the short name an MCP server's instructions use (`openmotion_get_project`)
is answered with the full name and the `ceulen_tools` call to make.

When an agent holds every tool of an MCP server, that server's instructions
(1,500 characters or more) are held too: the prompt shows a short note in
their place. The first `ceulen_tools` search or call that names one of the
server's tools puts the full instructions back for the rest of the session,
and a call that skipped the search is held back once so the model reads them
first. That first use costs one partial prompt-cache miss. With an empty
`steering.cold`, the default, nothing is held and no prompt changes.

### Plan mode

- A plan submitted through `exit_plan_mode` is saved to
  `.dsh/plans/<timestamp>-<slug>.md`.
- `/plan-approve [current|new|stay]` offers three paths: implement in this
  session, implement in a new session with a clean context, or keep planning.
- `/brainstorming [idea]` starts an in-memory Brainstorm → Plan → Implement
  flow in this session. The agent asks its questions as cards; once the idea is
  settled the turn closes with one checkpoint: keep brainstorming (it then asks
  what to take further or what is unclear) or enter Plan. `/brainstorming plan`
  is the explicit fallback when the client cannot show the question;
  `/brainstorming off` exits.
- `/ceulen-config` → Tasks → Plan mode sets Brainstorm, Planning and Implementation
  models and reasoning (`provider/model[:effort]`). These routes apply **only**
  to a flow started with `/brainstorming`; independent `/plan` keeps the client
  model. A blank route leaves selection to the client. Only an accepted plan
  approval, not a draft, selects the Implementation route.
- Planning and Implementation retain ordered fallbacks: after native recovery
  is exhausted, the next untried fallback continues in a new turn. A manual
  model or reasoning change wins until the next phase. Cancelling before
  implementation restores the starting selection only if Ceulen still owns it.
  Flow state is not restored after restart or carried into a fresh session.

### Goal recovery

DSH stops a goal for good when a turn dies from a provider error or `Esc`. The
`goal-retry` module resumes the same goal after 5, 10, 20, 40 and 60 seconds,
at most five times per failure streak. A completed turn resets the streak.
`/goal pause|edit|complete|block|clear` is never undone. After five failed
recoveries the goal is blocked as `recovery-exhausted`, and `/goal resume`
starts a fresh budget. `/ceulen module off goal-retry` restores the stock
behaviour.

A failure that a retry cannot fix stops the goal at once instead of spending
the five recoveries: a rejected key, no credit left, an unknown model, a
request the provider refuses, a conversation too long for the model. The goal
is blocked as `recovery-pointless` with the provider's own words, and
`/goal resume` continues once the cause is fixed.

The same module gives every turn, goal or not, two more retryable failures:
a response whose tool call does not parse (`MALFORMED_RESPONSE`) and a
connection cut mid-answer (`STREAM_CLOSED`). DSH retries neither by default.
Each is retried twice per step, after 2 and 6 seconds, at most six times per
turn. A provider whose `retryPolicy` already names the code, or retries
always, is left to DSH. Each retry is one more billed request.

### Rewinding files

DSH can rewind a conversation; the files the agent changed after that message
stay changed. `/rewind-files` takes them back.

```text
/rewind-files            the messages of this session, newest first
/rewind-files to 2       files as they were when message 2 was sent
/rewind-files undo       reverse the last file rewind
```

At the start of each of your turns the module takes a snapshot of the working
tree. It covers everything that changed, whoever wrote it: an edit tool, a
shell command, a subagent. A restore writes changed files back and removes
files created since. It also takes back what you edited by hand after that
message, which is what the undo is for.

The snapshots live under `$DSH_HOME/ceulen/rewind`. Your repository's index,
stash, refs and objects are not used, so `git status` and `git stash list`
read the same before and after a snapshot. Records older than 30 days are
removed at startup.

- It needs a git repository. Files that git ignores are neither saved nor
  restored, so a restore never touches `.env` or a build directory.
- The conversation is not rewound. Rewind it to the same message yourself, or
  tell the agent the files went back.
- A session you rewound or forked can go back through its parent's messages.
- A repository cloned or created inside the project after that message is
  left where it is, and the answer names it: its files are in no snapshot, so
  removing it could not be undone.
- If a rewind stops part-way (a file it may not write), the answer says so
  and `/rewind-files undo` returns to the files as they were before it.
- The command does not appear inside the TUI's own rewind pane.
  `/ceulen module off rewind` stops the snapshots.

### Usage

`/usage` shows the active provider's 5-hour, weekly and monthly windows plus
credits. `/usage --all` checks every configured provider and `/usage refresh`
forces a fetch. The footer segment (`Go · 5h 86% 2H · W 88% 5D · M 94% 21D`,
percent left and time to the reset) appears only while the session runs on a
subscription route. The `skins` and `thread` styles draw it as a band above
the prompt instead. Each meter shows the share used and the time left in its
window: `▰▱▱▱▱▱▱▱ 14% 21D`, with hours as `4h` and minutes as `30m`. This
works the same for every provider listed here.

Credentials resolve from the environment first, then the DSH credential store:

```text
OPENCODE_GO_API_KEY   ZAI_ANTHROPIC_API_KEY / ZAI_API_KEY
COMMAND_CODE_API_KEY  OPENAI_CODEX_ACCESS_TOKEN + OPENAI_CODEX_ACCOUNT_ID
```

The refresh interval is five minutes (`usage.intervalMinutes`). A failed fetch
stays quiet and never blocks a turn.

### Long-term memory (Munin)

An agent forgets what it learned when its session ends. [Munin](https://www.kalera.app)
is a long-term memory service for AI agents: what one session learns about
your project is stored there, and later sessions search it before they act.
Munin has [adapters](https://github.com/kalera-labs/munin-for-agents) for
Claude Code, Cursor, Gemini CLI and other tools, so a project's memory can be
shared with them.

**Set it up.** You need a Munin project and an API key:

```sh
export MUNIN_API_KEY=... MUNIN_PROJECT=my-project
export MUNIN_BASE_URL=https://munin.kalera.ai   # optional: this is the default
```

The key can also be stored from `/ceulen-config` → Memory → Munin, which
writes it to the DSH credential store. `/munin-status` shows where each value
comes from, without printing the key.

**What the agent does with it.** Once Munin is configured, the prompt carries
a Memory Protocol:

- Before non-trivial work, and before a change to architecture, dependencies,
  setup or a subsystem that was fixed before, the agent searches memory. For
  a bug it searches the exact error first.
- A search result is a lead, not a fact: the agent reads the memory and
  checks it against the repository.
- It stores only verified knowledge that a later session can use: decisions
  with their reason, root causes of recurring bugs, stable setup facts,
  conventions and constraints. Progress notes, logs, guesses and secrets are
  not stored.
- One concept goes into one memory, under a stable key, with at least one
  `type:` tag (`decision`, `bug-fix`, `fact`, `dependency`) and one
  `domain:` tag. A store without both tags is refused.
- New knowledge is stored once, at the end of the session.

**Tools.**

| Tool | What it does |
|---|---|
| `munin_search` | searches memory, with filters for tags and dates |
| `munin_get` | reads one memory in full |
| `munin_store` | stores or updates one memory |
| `munin_list`, `munin_recent` | lists memories; shows the latest changes |
| `munin_versions`, `munin_diff`, `munin_rollback` | a key's history, the difference between two versions, and a restore of an older one |
| `munin_delete` | deletes one memory |
| `munin_share` | shares memories with another project |
| `munin_capabilities` | shows what the server supports |

`munin_delete`, `munin_rollback` and `munin_share` run only with
`confirm: true`, which the agent is told to pass only after you asked. By
default only `munin_search`, `munin_get` and `munin_store` have their schemas
in the prompt; the other eight are held behind `ceulen_tools` (`tools.cold`).

**Options.**

- **Failover.** Set `munin.fallback.baseUrl` and `MUNIN_FALLBACK_API_KEY` to a
  second server that speaks the same protocol. It answers when the primary is
  unreachable. An authentication error still surfaces as an error.
- **Maintenance.** While the server is in a write freeze (`503
  MAINTENANCE_READ_ONLY`), a write waits and retries twice, then fails with a
  message that it was not saved. It is not sent to the failover server, and
  nothing is queued on disk. Reads keep working. The bundled client speaks
  Munin SDK 1.6.0.
- **Brief.** `munin.brief` adds a short summary of recent memories to the
  prompt. It is off by default and usually arrives from the second turn.
- A project-level `.dsh/ceulen.json` is read only when
  `munin.allowProjectConfig` is `true`, so a checkout cannot redirect your key.

### Web tools

The web module gives the agent a reader and a real browser. Reading pages works
as soon as the bundle is installed; capture needs Chrome on the machine, and
search needs a key. `/web-status` shows which parts are ready.

#### What you get

| Tool | What it does |
|---|---|
| `web_extract` | Reads a public page and returns its title, status and readable text, with scripts and styles removed. Up to 40,000 characters, and the page's links on request. |
| `web_map` | Lists the links on a page, same site first, so the agent can find the documentation pages before it reads them. |
| `web_screenshot` | Captures a page in headless Chrome at any viewport, as a full page or with motion reduced. A model that accepts images sees the capture; otherwise the PNG is saved and its path returned. |
| `web_pdf` | Renders a page to a PDF file: a report, an invoice, a copy to keep. |
| `web_interact` | Drives a real page: click, type, press keys, run JavaScript, wait for an element, answer dialogs. It returns what each step read, the console errors, and a screenshot of where the page ended. |
| `web_chat` | Asks one question of another model: ChatGPT through the sign-in you already have, or any OpenAI-compatible endpoint. |
| `web_image` | Generates images from a prompt and writes them as PNG files. |
| `web_search`, `web_fetch` | DSH's own tools, with two more providers behind them: Brave for search, and a fetch that asks DeepSeek for the page as Markdown and falls back to plain HTTP. |
| `web_status`, `/web-status` | Says which of these are ready on this machine, and for the ones that are not, what is missing. |

Four things to know about them:

- **They work on what you are building.** Capture and interaction open public
  sites, `localhost` and LAN dev servers, and `file://` pages inside the
  session's folder. This is how the agent checks its own page after writing it,
  and `ux_audit` uses the same browser for its six-viewport pass.
- **They stay inside their lane.** `web_extract`, `web_map` and the fetch
  fallback refuse addresses that are not public. Capture refuses link-local and
  reserved addresses and any file outside the session's folder.
- **A step waits for the page, not for `load`.** A page that streams its
  content (a Next.js route with `loading.tsx`) still shows its loading state
  when `load` fires. Each `web_interact` step first waits for that content,
  and `click`, `hover` and `type` wait up to five seconds for a visible
  element that has stopped moving; one that stays hidden is reported with
  what hides it. `press` takes a named key, one character, or a chord such
  as `Control+k`.
- **A page can be kept open on DeepSeek flash routes.** There `web_interact`
  takes `session: "name"`: the next call continues on the same page, signed in
  and scrolled where it was, until `close: true` or ten idle minutes. Those
  routes also get a `hover` step, `text=Label` selectors and
  `screenshot: false` for a call that only reads values.

`web_map`, `web_pdf`, `web_chat` and `web_status` are held out of the prompt by
default to keep it short. The agent finds and calls them through `ceulen_tools`;
remove them from `tools.cold` to list them again.

#### What each one needs

| For | Install or set |
|---|---|
| `web_extract`, `web_map` | Nothing. |
| `web_screenshot`, `web_pdf`, `web_interact`, and the browser half of `ux_audit` | Chrome or Chromium on the same machine as DSH. It is found on `PATH` as `google-chrome`, `google-chrome-stable`, `chromium` or `chromium-browser` on Linux (WSL included), and in Applications on macOS. Anywhere else, set `CHROME_PATH` to the binary. |
| `web_search` on Brave | `BRAVE_API_KEY`, or the key row in `/ceulen-config` → Tools → Web. |
| `web_search` when Brave fails (deep search) | `DEEPSEEK_API_KEY`: a key from DeepSeek's own API platform, with balance on that account. It is paid: each query that falls back is billed in DeepSeek tokens. An opencode-go key or a DeepSeek sign-in does not turn it on. Without the key the Brave error is returned as before. [Search and fetch providers](#search-and-fetch-providers) |
| `web_fetch` as Markdown | `DEEPSEEK_API_KEY`. Without it the plain HTTP path is used. |
| `web_chat` | A ChatGPT sign-in made with `codex login`, or `WEB_CHAT_API_BASE_URL` and `WEB_CHAT_API_KEY` for an OpenAI-compatible endpoint. |
| `web_image` | One of: the Gemini web sign-in cookies (`GEMINI_WEB_SECURE_1PSID`), the same ChatGPT sign-in, `ZAI_API_KEY`, or `WEB_IMAGE_API_BASE_URL` and `WEB_IMAGE_API_KEY`. [Generating images](#generating-images-web_image) |

Without Chrome the capture tools answer `No local Chrome/Chromium found —
install Chrome or set CHROME_PATH`, and `ux_audit` reports its browser pass as
`INCOMPLETE`, never as passed. Everything else keeps working.

#### Search and fetch providers

The module registers two providers for DSH's native web tools:

- `brave`: `web_search` on the Brave Search API.
- `deepseek-fetch-fallback`: `web_fetch` asks the DeepSeek Fetch API for the
  page as Markdown and, on any failure, fetches it over plain HTTP with the
  public-URL guard.

Which search runs depends on the profile:

- **No search provider pinned** (the default). DSH uses DeepSeek's own search
  when it is usable: on a DeepSeek model route the one with no per-search
  charge, on every other route the DeepSeek Search API, which is charged per
  search. Brave runs only when it is the one usable provider. A Brave key
  alone does not make DSH pick Brave.
- **Pinned to Brave.** Every search goes to Brave. If the Brave key is
  missing, the search goes to DeepSeek's own search instead of failing. With
  no Brave key and no DeepSeek credential, `web_search` is not offered to the
  model at all.
- **Pinned to Brave, and Brave fails.** If Brave answers a query with an
  HTTP error, cannot be reached, or does not answer within 15 seconds, that
  query goes to DeepSeek deep search. A 429 is Brave's per-second limit and
  no outage, so it is retried up to four times, one to two seconds apart,
  before the query falls back.

  Deep search needs two things, and it costs money:

  - **A DeepSeek API key.** Set `DEEPSEEK_API_KEY` in the environment or the
    DSH credential store. The key comes from DeepSeek's own API platform
    (`platform.deepseek.com`). An opencode-go key or a DeepSeek sign-in does
    not work here: the call goes to `api.deepseek.com` whatever route the
    session runs on, because opencode-go accepts the search tool and drops
    it. Without the key there is no fallback, and the Brave error is returned
    as it was.
  - **Balance on that DeepSeek account.** Each query that falls back is one
    `deepseek-flash` request with thinking on, billed to that account at
    DeepSeek's token prices. A search query took 3 to 8 seconds and 10k to
    32k input tokens in the 2026-12-04 smoke. A broad research question
    used up to 350k tokens, most of them cached, when it was asked of
    DeepSeek directly. DeepSeek does not charge for the searches themselves. An account with no balance
    answers `HTTP 402`, and `web_search` then reports both failures.

  Deep search is DeepSeek's search-while-thinking: DeepSeek searches and
  reads pages on its side, then `web_search` shows the agent its answer, with
  the Brave error named above it, and the pages it read as sources.

  Brave and the fallback together stay inside the 60 seconds DSH gives a
  `web_search` call: deep search gets the time Brave left, 50 seconds at
  most, and is not started with less than 10 seconds left. A deep search cut
  off at its limit is reported as failed, and DeepSeek may still bill what it
  had done. A Brave search that works still answers in about a second.

  One `web_search` call can carry several queries, and each one falls back on
  its own. If one of them fails on both sides, DSH fails the whole call and
  drops the other answers.

  A lasting Brave outage, such as an expired key or a used-up quota, sends
  every search to DeepSeek and bills it there, and nothing warns you. The
  agent sees the Brave error above each answer, and
  `~/.dsh/ceulen/logs/web.log` has a line for each fallback. There is no
  separate switch: the fallback is on whenever `DEEPSEEK_API_KEY` is set.

```yaml
- id: web
  config:
    searchProvider: brave
    fetchProvider: deepseek-fetch-fallback
```

`/web-status` prints which of these applies, whether the key is set, and
whether the deep-search fallback is on. The fetch provider is used only when
pinned.

Deep search is a fallback only, not a tool of its own. On 2026-12-04 it was
measured against Brave on four research questions with flash as the agent.
Both gave the same facts. Deep search took the same time or longer, cost
DeepSeek tokens, and the agent checked its answers again anyway.

#### URL reading benchmark: DeepSeek Fetch vs Brave LLM Context

With the pins above, **read a specific URL** using `web_fetch` (DeepSeek Fetch,
then guarded local HTTP); **research a topic** using `web_search` (Brave, then
DeepSeek search if Brave is unavailable or errors). Fetch individual search
results only when you need the page itself. Do not silently replace a supplied
URL with a nearby search result.

On 2026-12-05, we ran 60 direct API calls from one host: eight URLs, three rounds
per provider, then three rounds on two verified live replacement URLs. Provider
order alternated, with a 20-second timeout and no DSH fallback. [DeepSeek Fetch]
accepts a URL and returns Markdown. [Brave LLM Context] is not a URL-fetch API:
we supplied each page's title plus a `site:` filter and counted only non-empty
excerpts attributed to the requested URL. This gives Brave more than a bare URL.

| Metric | DeepSeek Fetch | Brave LLM Context |
|---|---:|---:|
| Original exact-URL text hits | 18/24 | 18/24 |
| Verified live HTML, including NASA retest | 21/21 | 21/21 |
| Verified live RFC PDF | 0/3 | 3/3 (excerpts only) |
| Median / p90 latency on 18 matched original hits | 171 ms / 11.04 s | 642 ms / 1.06 s |
| Median words on those hits | 1,000 | 560 |
| Expected phrases found on those hits | 45/54 | 39/54 |
| Published price per 1,000 | $0.75 successful fetches | $5 requests ([Search pricing][Brave pricing]) |

The first-round median on the six shared HTML hits was 3.65 s for DeepSeek
and 0.90 s for Brave; repeat-round medians were 161/146 ms and 579/544 ms,
respectively. We did not isolate caching. The two original misses were origin
404s: DeepSeek returned 404, while Brave returned HTTP 200 with other URLs,
including working replacements for both. The PDF result is evidence for one
file, not a full-document extraction or a general PDF-support claim.

Run the [benchmark script](scripts/bench-url-fetch.mjs) after building the
checkout, with `DEEPSEEK_API_KEY` and `BRAVE_API_KEY` set in the environment
or DSH credential store. These commands make billable API requests:

```sh
node scripts/bench-url-fetch.mjs             # original batch (48 requests)
node scripts/bench-url-fetch.mjs --canonical # live replacements (12 requests)
```

Both commands print per-call JSON. The 60-call run was about $0.17 at list
prices before credits; actual charges were not checked.

[DeepSeek Fetch]: https://api-docs.deepseek.com/guides/search/
[Brave LLM Context]: https://api-dashboard.search.brave.com/documentation/services/llm-context
[Brave pricing]: https://api-dashboard.search.brave.com/documentation/pricing

### Generating images (`web_image`)

`web_image` turns a prompt into PNG files in the project. Use it for a hero
picture, an icon draft, a placeholder or a mood board. With codemode, the
model can also look at what it made.

#### Set up a provider

With `provider: "auto"` (the default), these are tried in order. The first
one that works is used:

| Provider | What it needs | Notes |
|---|---|---|
| `gemini` | `GEMINI_WEB_SECURE_1PSID` (and `GEMINI_WEB_SECURE_1PSIDTS`), the gemini.google.com sign-in cookies | Free web tier. After two refusals in a row, `auto` skips it for the rest of the session. |
| `chatgpt` | A ChatGPT sign-in made with `codex login`, or `CHATGPT_WEB_AUTH_KEY` | Uses your subscription and needs no API key. Makes one image per request, one after another. |
| `zai` | `ZAI_API_KEY` | `glm-image` unless `model` says otherwise. Honours `size`. |
| `custom` | `WEB_IMAGE_API_BASE_URL` and `WEB_IMAGE_API_KEY` | Any OpenAI-compatible `/images/generations` endpoint. Honours `size`. |

`/web-status` shows which ones are ready. When none works, the error lists
each provider and what it is missing.

#### Call it

| Argument | Meaning |
|---|---|
| `prompt` | What to draw: subject, setting, style, composition, what to avoid. |
| `n` | How many images (default 1). |
| `provider` | `auto`, or one provider to use and no other. |
| `model`, `size` | Override the provider's model; `WxH` for `zai` and `custom`. |
| `out_dir` | Where the files go (default `output/imagegen/` in the session folder). |
| `timeout_ms` | Per provider, default 300 s, at most 600 s. |

The result is plain text:

```text
provider: chatgpt
file: /work/site/output/imagegen/pi-web-image-3f9a1c2e-0.png
skipped: gemini: not configured (…)
```

- `skipped:` lines name the providers that were passed over and why.
- `note:` appears when a provider returned fewer images than asked for.

#### Look at the result

The tool writes files; on its own the model does not see them. Two ways to
let it look, both on a model that accepts images:

- Call `read_image` with the `file:` path.
- Do both in one codemode script, as in
  [Pictures in codemode](#pictures-in-codemode). Making several candidates
  and reading each one lets the model pick the best in one step.

#### Limits

- Calls to the same provider are at least 5 seconds apart
  (`WEB_IMAGE_MIN_INTERVAL_MS`).
- `gemini` and `chatgpt` stop at 20 successful images a day
  (`WEB_IMAGE_DAILY_CAP`).
- Keyed APIs have no daily cap.
- Both counters live in memory and reset when DSH restarts. A failed call
  does not count.

### Pages and explainers (`ux_kit`)

Ask for a page, a screen or an explainer in plain words. With `/ux auto` (or
`lite`/`strict`) the model starts with one call:

```json
{ "request": "explain how codemode works as an HTML file" }
```

`ux_kit` makes no model call. It picks one of 19 design presets from the words
of the request (`explain` → `explainer`, `inventory` → `pipeline-desk`,
`pricing` or `landing page` → `launch`, `plugin` or `open source` → `grove`; the table is
`skills/ux-presets/presets.json`). The request is read for two things apart:
what it is about, and what is being built. "A landing page for a dental clinic"
is about a clinic, whose preset is a booking screen, but it asks for a page, so
it gets the page preset and the result names the row that was passed over.

The three presets that serve most requests (`launch`, `pipeline-desk`, `swiss`)
come in several palettes: the same token names, layout and type in other
colours, each held to the same contrast and runtime checks as the preset's own.
A colour word in the request picks one (`in green`, `tông xanh lá`), otherwise
the subject does: a database product gets petrol with a lime note, a clinic pine,
an invoicing product blue, a café brick red. `preset: "launch/tide"` names one
outright. `ux_kit` then writes into the folder:

| File | What it is |
|---|---|
| `DESIGN.md` | the preset: palette, type, layout, signature, motion. An existing one is kept |
| `tokens.css` | every colour, radius, space and font as a CSS variable. The page's own CSS uses `var(--name)` only |
| `base.css` | focus ring, disabled controls, 44px touch targets, reduced-motion fallback |
| `motion.js`, `motion.css` | motion driven by attributes: `data-words`, `data-arrive`, `data-count`, `data-fill`, `data-rail`… |
| `chart.js` | a chart written as lines of data: line, area, columns, bars, donut, stack, and a small trend line beside a number |
| `diagram.js` | for a page to read or a page that presents: a block diagram written as lines and laid out by the kit |

Its result gives the `<head>` to paste, a short recipe for this kind of page and
the `ux_audit` call to run next. A diagram is never placed by hand:

```html
<figure data-diagram>
  <pre>
User -> Router: prompt
Router -> Fast model: easy task
Router -> Strong model: hard task
[Harness] Router, Fast model, Strong model
accent: Router
step: User, Router | A prompt arrives and the router reads it.
  </pre>
  <figcaption>How a request is routed</figcaption>
</figure>
```

The kit draws it left to right on a wide screen and top to bottom on a phone,
animates it when the reader reaches it, and adds Back/Next for the `step:`
lines. `ux_audit` reports a `diagram` finding when a line does not parse.

A chart is written the same way, as data, with no coordinates:

```html
<figure data-chart="area">
  <pre>
Mon: 12
Tue: 18
Wed: 15
target: 16 | Daily goal
  </pre>
  <figcaption>Orders per day</figcaption>
</figure>

<p>$2.84M <span data-spark="2.1, 2.3, 2.2, 2.5, 2.84"></span></p>
```

The recipe in the tool's result depends on the kind of page. A screen people
work in gets a shell, a KPI strip with trends, one chart, the table and a side
column, with colour spent on the shell and on one tile. A page that presents
gets at least six sections, each laid out differently, and a visual that shows
the product itself: the `launch` preset puts the real screen, built in HTML, in
a window on a full-width band.

`ux_audit` also reports an empty band (a stretch of the page where nothing
renders, such as a sidebar that kept its desktop height on a phone) and large
text that sits on other text.

A chart that draws can still say the wrong thing, and the audit reports it as
`chart-fit` with the type to use instead: a donut whose parts are not one whole
(one part, or percentages that do not add up to 100), a fourth series in a
colour already used, more than twelve columns, a line of two points. The kit
itself refuses lines it could only draw wrong, such as an `accent:` that is not
one of the labels.

Forms get two checks. A submit button that starts disabled is
`submit-disabled`: it cannot be asked what is missing. And for a form that
validates itself (`novalidate`), the audit presses submit with the required
fields still empty and reports `form-errors` when the page answers with a red
border and no words, or with words tied to no field. The press sends nothing:
network calls are replaced first, and it happens in the audit's last page load.

Under the pointer nothing moves. One highlight travels between the items of a
group (the links of a nav, the rows of a table, a `data-arrive` list, a set of
`<details>` questions, or the children of anything marked `data-glide`), and a
button's hover colour fills from the point where the pointer came in. Both use
the page's own `:hover` colours and add no element to the page. A `:hover` rule
that lifts, grows or tilts what it is on is reported as `hover-move`.

For one file to send or read offline:

```json
{ "action": "bundle", "page": "index.html" }
```

That writes `index.single.html` with the local CSS and JS inlined. Fonts still
come from the network and fall back to the stack in `tokens.css`.

In a React or Next app the kit goes to `public/`, and an installed design system
(shadcn/ui, MUI, a Tailwind theme with colours) is reused instead of a preset.
A delegated worker works at its lead's UX level.

### Rules and guards

Create `.dsh/RULES.md` in the project, `$DSH_HOME/ceulen/RULES.md` for every
project, or both:

```md
## never-push
Never push unless the user explicitly asks.

## api-style
description: How to write HTTP handlers.
Use the shared json() helper.
```

A section without a `description:` line is always in the prompt. A section with
one is a rulebook entry that the model fetches with `rule_get` when it applies.

Add three `when-*` lines and the section becomes a **guard**: a check before
every tool call that costs no prompt space.

```md
## Guard: no force push
description: Force-pushing rewrites shared history.
when-tool: bash
when-match: git\s+push\b.*--force
when-action: deny
Never force-push a shared branch.
```

| Line | Meaning |
|---|---|
| `when-tool` | a tool name, or `*` |
| `when-match` | a JavaScript regex tested against the command (`bash`), the path (`edit`, `write`, `apply_patch`) or the JSON arguments (other tools) |
| `when-action` | `audit` (default) or `deny` |

`rules.guards` sets the mode: `audit` logs matches, `enforce` denies the rules
that chose `deny`, `off` disables the check. `/rules status` lists every guard.

A rule written for one model's habits can say so, and stays out of every other
model's prompt:

```md
## codemode-first
when-model: tuned
Two or more independent lookups go in one codemode call.
```

`when-model: tuned` sends the rule to the models in `steering.models`, the
list in `/ceulen-config` → Model → Full tuning, so the rules follow that list
without an edit of `RULES.md`. `when-model` also takes parts of
`provider/model`, separated by commas (`*` for all), next to `tuned` or in
its place. It works on an always-on rule and on a rulebook entry, follows a
`/model` switch, and also decides what a subagent on another model is sent. It
does not scope a guard. `/rules status` shows whether the current model gets
the rule.

#### Secret files

The sandbox limits where an agent writes, not what it reads. Without a guard an
agent can open `.env` or `~/.ssh/id_ed25519`, and the contents go into the
conversation and to the model provider.

With `rules.secrets` at `ask` (the default), a call that names a credentials
file is not run. The model is told to ask you, and the same call goes through
once you allow that file:

- you named the file in your own message ("read .env and check the port"), or
- you picked **Allow** on a question that asks to read it.

An allowance is for that file and that session. A message that says to keep
away from a file ("do not touch .env") allows nothing and closes the file
again if it was open. A yes to another kind of question about the file
("Should I add .env to .gitignore?") allows nothing either. Subagents inherit
what their lead was allowed; a subagent's brief allows nothing, because a
model wrote it.

| Covered | Examples |
|---|---|
| environment files | `.env`, `.env.production`, `.envrc` (not `.env.example`, `.env.sample`, `.env.template`) |
| keys | `~/.ssh` (not `*.pub`, `known_hosts`, `config`), `id_rsa`, `id_ed25519`, `~/.gnupg` |
| saved logins | `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `.pgpass`, `~/.aws/credentials`, `~/.kube/config`, `~/.docker/config.json`, `~/.config/gh/hosts.yml`, gcloud credentials |
| agent credential stores | `~/.dsh/.credentials.yaml`, `~/.claude/.credentials.json`, `~/.codex/auth.json` |

The guard reads the path arguments of `read`, `grep`, `edit` and `write`, the
files of an `apply_patch`, and the words of a `bash` command. In a command it
follows a quoted path with spaces in it, what a `$(…)` or a backtick runs,
the file a `<` or `>` reads or overwrites, and the names a pattern such as
`.env*` can expand to. A quoted sentence (a commit message, an `echo`) and the
body of a heredoc are not read as paths. `glob` is not held: it returns names,
not contents. Neither is a command that only asks about a file (`ls`,
`test -f`, `stat`), nor the pattern of a `grep`.

A search over the whole project names no credentials file and still finds
them. So the result of `grep` and of a shell command is read as well: a line
that comes from a credentials file you have not allowed is replaced by a note
that says how to ask for it.

Two limits. The guard is a scan of what a call says and of what a search
returns: a path held in a variable or built by a script at run time, or a
program that prints a file without naming it, is not seen. And DSH itself reads the `.env` of the
directory it starts in and gives those variables to shell commands, leaving out
the ones whose names look like a secret (`API_TOKEN`). A password under a plain
name (`DATABASE_URL`) is in the shell's environment whatever this setting says.

`rules.secrets` is `ask`, `audit` (log only) or `off`, in `/ceulen-config` →
Context → Rules. `/rules` prints the current mode.

Existing conventions are read too, in this order: the nearest `.dsh/RULES.md`,
`AGENTS.md`, `.cursor/rules/*.mdc`, `.clinerules`, then
`$DSH_HOME/ceulen/RULES.md`. The foreign files are read only at the workspace
root and are never written.

### Herdr (optional)

[Herdr](https://herdr.dev) is a terminal multiplexer for coding agents. Nothing
here needs it, and outside a Herdr pane every Herdr feature stays off.

- The `herdr` skill teaches the agent to drive panes. Refresh it after a Herdr
  update with `node scripts/herdr-skill-sync.mjs`.
- `delegate` accepts `runner: "herdr"` inside a Herdr pane. The child runs
  headless in a pane split beside the caller, and the call returns its final
  text. The pane closes on success and stays open on failure.

## TUI patches

Some behaviour lives in the TUI app itself and cannot be reached by a plugin,
so the bundle edits the **installed** `dsh-tui` copy. It does this by itself:
a TUI session that starts and finds a patch missing applies it in the
background and shows a notice; the footer keeps `restart to load Ceulen UI`
until the TUI is restarted. The running session keeps the stock layout it
started with, so the change shows after one restart.

| Patch | What it changes |
|---|---|
| `advisor` | shows advisor notes as a block in the transcript instead of a 15-second status line |
| `context` | makes `/context` open the token dashboard |
| `toolname` | renders acronym tool names correctly (`fff` instead of `Fff_grep`) |
| `plan` | bare `/plan` toggles, "implement in a new session" opens a real new session, the footer names plan mode, and the plan-review and question cards fit the screen (with a todo band up, Keep planning, the answer row and the key hint stay visible, and a short plan leaves no blank block) |
| `effort` | remembers the reasoning effort per model instead of one level for all |
| `style` | adds the `skins` and `thread` UI styles (`/theme style …`) |
| `usage` | keeps every usage window visible in the footer |
| `panel` | lets side panels open without taking keyboard focus |

When it runs:

- **After the first install.** A new install also starts in the `thread`
  style. A style you chose earlier is never changed, and colours stay with
  the theme (`/theme ceulen-ink` gives the thread colours).
- **After a `ceulen-dsh` update** that changed a patch.
- **After pnpm put the stock files back**, which a `dsh-tui` upgrade does.

A patch the bundle cannot apply (a `dsh-tui` version it was not checked
against) is named once in a notice and in `/ceulen doctor`, and left alone
until `dsh-tui` or the bundle changes. The rest still apply.

To run it by hand, from the installed package
(`~/.dsh/profiles/tui/node_modules/ceulen-dsh`) or a checkout:

```sh
node scripts/tui-patches.mjs apply    # every patch that is missing
node scripts/tui-patches.mjs check    # exit 1 when one is missing
node scripts/tui-patches.mjs revert   # back to the stock dsh-tui
```

Add `--tui <dir>` for a `dsh-tui` outside the `tui` profile. Each patch also
has its own script with the same three actions
(`node scripts/tui-<name>-patch.mjs apply`).

To keep the stock TUI, set `tui.autoPatch` to `false` in
`~/.dsh/ceulen/settings.json` and run `revert` once. With the setting on, the
next start applies the patches again.

The patched files are copies of their own. pnpm fills `node_modules` with hard
links into its store, and a patch written through such a link changed the
store too; the next install that touched `dsh-tui` then restored the stock
files in every profile. Releases up to 0.2.20 wrote that way, which is why a
patch could vanish after `dsh plugin add`.

`check` proves the edits are in place, not that the result looks right. For
the question cards, a headless render checks the layout itself:

```sh
node scripts/tui-question-fit-smoke.mjs   # 0 fits, 1 a card overflows, 2 cannot run
```

It draws both cards under a todo band in a virtual terminal and fails when a
button, the answer row or the key hint falls off screen. The `dsh-update` skill
runs it after every patch pass. `/ceulen doctor` reports the state of every
patch. For the
separate `dsh-fff` plugin, `scripts/fff-search-patch.mjs` adds ignore-aware
filename indexing with ripgrep.

## Known gaps

Not ported from Ceulen: Pi composer shapes and entry renderers, the inbound A2A
server and mDNS, Gemini research, image generation, ChatGPT-web chat, per-role
subagent sandboxes and timeouts, and the worktree sandbox. Codemode has no
`models` namespace; scripts call the `classify` tool instead.

`/rewind-files` is a command of its own and not a choice in the TUI's rewind
pane. dsh-tui 0.20.2 lets a plugin add choices there only when the plugin is
admitted as a TUI Component (a `dsh-plugin.json` manifest and a grant for
`session.rewind.intercept`); the bundle is not one.

## Credential safety

- Keep API keys and login state in your own DSH credential store, never in this
  repository or in a tarball you share.
- `.gitignore` excludes local `.env` files, credential files and login
  directories. Ignoring a file does not remove it from Git if it was already
  tracked.
- The `secrets` GitHub Actions workflow scans the Git history with Gitleaks on
  every push and pull request. Keep GitHub's own secret scanning and push
  protection enabled as well.
- Run the same scan locally before you push:

```sh
gitleaks git . --redact --log-opts="--all"
```

A history scan does not cover uncommitted or ignored files. Share only the
built tarball, never your workspace or `~/.dsh`. If a real secret was
committed, revoke it at once; adding it to `.gitignore` is not enough.

## Upstream releases

`/ceulen update` checks npm and the GitHub release notes. When Ceulen publishes
a new version:

```sh
node scripts/ceulen-sync.mjs report --version <new>
node scripts/ceulen-sync.mjs apply-vendor
node scripts/ceulen-sync.mjs parity
npm run check
node scripts/ceulen-sync.mjs bump --version <new>
```

`apply-vendor` upgrades only the files whose local hash still matches the lock.
Files marked `patched` are never overwritten; they become a manual-merge
report. Nothing from upstream is executed.

## Where large tool results go

DSH cuts a tool result that is too large for the prompt and stores the full
text in a file named in the result (`spill-local`). Its default place is a
fresh directory under the OS temp directory. In the workspace-write sandbox
the shell gets a private, empty `/tmp`, so `bash` cannot open that file: the
`read` and `grep` tools still can, but a model that reaches for `grep -o` or
`sed` on a one-line JSON result is told the file does not exist.

The bundle therefore sets the spill root to `$DSH_HOME/spill`, which every
sandbox mode can read, and removes files older than seven days at startup.
For the stock behaviour, add this to your profile's `cordis.patch.yml`:

```yaml
- id: spill-local
  config: {}
```

## Changelog

Each version has a tarball and checksums on its
[release page](https://github.com/VietDo1804/Ceulen-DSH/releases), where one exists.

### 0.2.28 — 12 Dec 2026

- **Flash worker briefs.** A native `deepseek-v4.1-flash` worker in
  `/orchestrator` gets one approved task or follow-up, with `Expected` and
  `Preserve` alongside `Goal`, `Scope` and `Acceptance`. The harness checks
  the brief before dispatch. Three self-checks guide the worker from the
  smallest change to the final test. Fenced examples no longer supply a
  task's scope or owner.
- **Ember scouts.** The lead asks `muse-ember-1.1-free` for a focused lookup
  with file and line evidence, without implementation checkpoints.
- **Adaptive routing (off by default).** `observe` records what the selector
  would choose. `auto` can switch a fresh worker on a routine task only with
  enough verified evidence for an allowlisted route. Reused workers and
  follow-ups keep their routes. [Orchestrator mode](#orchestrator-mode)
- **Steering.** Models outside the tuned list receive shorter instructions.
  Rules can follow the list with `when-model: tuned`. Disabled modules no
  longer advertise their skills.

### 0.2.27 — 10 Dec 2026

`/brainstorming`: one session takes an idea from questions to a plan to the
build, with a model for each phase.

- **New: `/brainstorming [idea]`.** See [Plan mode](#plan-mode).
  - The model you are on asks its questions one at a time, as cards. When
    nothing that would change the idea is still open, it restates the idea
    and shows one card: keep brainstorming or enter Plan.
  - Keep brainstorming: a card asks which direction to take further or what
    is still unclear, with the open points as options and room for your own
    words. A new keep-or-plan card follows your answer.
  - Enter Plan: plan mode starts on the Planning route. On the plan's review
    card, Approve selects the Implementation route and Keep planning stays
    on the Planning route.
  - `/brainstorming off`, or `/plan off` before a plan is approved, returns
    to the model the flow started on, unless you changed the model yourself
    in between.
  - If the model ends a turn without the card, the runtime shows it once.
    `/brainstorming plan` enters Plan without the card.
  - The flow is held in the session's memory: a restart or a new session
    starts without it.
- **New setting `plan.brainstorm`.** The route for the brainstorm phase,
  written `provider/model[:effort]`. Blank, the default, keeps the model you
  are on. `/ceulen-config` → Tasks → Plan mode shows it with Planning and
  Implementation.
- **Changed: the plan routes apply only in a `/brainstorming` flow.** Until
  now `plan.model` applied whenever plan mode was on. A `/plan` on its own
  now keeps the client's model, and only an accepted approval selects
  `plan.implement`, never a draft.
- **Changed: a native subagent's task is shorter.** `delegate` no longer
  puts the discipline and your rules in front of the task of a child that
  runs in the same process: that child's system prompt already holds both.
  A first message of 14–15k characters became under 2k. A child in a herdr
  pane gets both as before.
- **New: the `dsh-update` skill refreshes a managed OpenCode Go model list.**
  - `scripts/sync-opencode-go-catalog.mjs` reads the public Go catalog and
    updates the model lists marked `# Official Go chat catalog snapshot` in a
    profile's `cordis.patch.yml`, and the Go model data of the installed
    adapter. Missing models are added and retired IDs leave the picker; your
    model preferences are kept.
  - A profile without the marker is not touched, and a marked list with
    hand-edited entries is refused, not overwritten.
  - `scripts/check-opencode-go-picker.mjs` compares the model picker of a
    fresh ACP session with the catalog. It sends no model request.
- The bundle composes 35 rows.

### 0.2.26 — 8 Dec 2026

Orchestrator mode after an audit of one real session: three requests had
taken 27, 52 and over 50 minutes, and the page came out plain.

- **New: follow-ups for a delivered result.** See
  [Orchestrator mode](#orchestrator-mode).
  - A request to change what the team built is a follow-up (`T1.f1`) to the
    agent that built it, in the middle of a run and after the report alike.
    Your request is the approval: no plan, no contract, no card. A tester
    looks at the result when it changes what you see.
  - A new plan file that writes the approved plan's files again, while that
    plan's team is still there, is held once and points at the follow-up.
    Written again, it is a new plan.
- **Changed: one view is one task.** The lead's prompt and the advisor's plan
  review say so, and a plan that gives a view's stylesheet to one worker and
  its markup to another is sent back once.
- **Changed: no tool-call budgets.** See [Agent team](#agent-team).
  - `delegate` no longer takes `budget`, and no agent is told to wrap up at a
    number of calls. Every orchestrator brief says so, and its `Acceptance`
    line is the done condition.
  - The `scout`, `reviewer` and `tester` roles carry a done condition in
    every session: each question answered with `path:line` or "not found",
    the whole requested scope read, every requested check with an outcome.
  - New setting `subagent.team.longCalls` (default `40`): a scout, reviewer or
    tester past that many calls is reported to the lead once. The agent is
    told nothing. `0` turns it off.
  - If your `RULES.md` asks for a tool-call budget in every delegated task,
    take that line out: the lead still reads it.
- **Changed: the advisor's plan review counts per plan file.** A second plan
  in the same session gets its first reading back to the lead, and its card
  reads **Plan review**. The advisor does not read a turn again at its end
  when it read that turn's plan at the gate.
- **Changed: the board follows a dispatch.** The harness marks a task's row
  `in_progress` and adds a follow-up's row. The lead writes the board to
  submit the plan and to record what it accepts.
- **Changed: someone looks at the result.** A tester compares a view with the
  reference its brief names, and after a tester's look the lead takes one
  screenshot itself before it reports.
- **New: `/orchestrator on` names slow efforts.** A role, or the lead, that
  runs at `xhigh` or `max` is listed with what that costs per step.
- **Changed: the `Direction:` line.** UX strict mode asks for it only for a
  new page or view; a change to a page that has one adds none.
- **Fixed: scopes.** A `Scope:` may list names in braces
  (`app/demo/{page.tsx,demo.css}`), and a plan's write-scope cell keeps `**`
  and `_` and is no longer cut at 120 characters, so a follow-up on `src/**`
  may write `src/**`.

### 0.2.25 — 7 Dec 2026

Orchestrator mode asks its last tester for a verdict on every acceptance
check, and a held MCP server's instructions wait with its tools.

- **New: a verdict per acceptance check.** See
  [Orchestrator mode](#orchestrator-mode).
  - The checks under a plan's `## Acceptance` are numbered `A1`, `A2`, …. A
    plan that numbers them itself keeps its ids; one that lists plain bullets
    is numbered in order and is not sent back. A `Delivery` line that opens
    with `Live:` adds the check `LIVE`.
  - The tester of the plan's last wave gets these checks in its brief, in the
    plan's own words, and opens its report with one line for each:
    `A1: pass — …`, `A2: fail — …`, `A3: not run — …`. A re-check names the
    ids it is about on its `Acceptance:` line and gets only those.
  - The checkpoint notice names a check that failed, one that was not run, a
    pass with no evidence, and a check that got no verdict. A failed check is
    a follow-up for the worker that built it; a check that was not run goes
    into the lead's report.
  - Nothing is blocked. Three earlier runs were replayed before this was
    built: in each a tester had already checked the result where the user
    would open it, so a gate would have changed nothing. What one of them
    lost was a clipped table the tester mentioned beside its passes. In a
    live run of the same task with this change the tester marked that check
    `fail`, the worker fixed it, and the same tester passed it.
- **New: a held MCP server's instructions are held with its tools.** See
  [Steering](#steering-for-deepseek-flash-routes).
  - An agent that holds every tool of an MCP server (`steering.cold`) paid for
    that server's instructions on every request without seeing one of its
    tools. Instructions of 1,500 characters or more are now replaced by a note
    of about 450 characters.
  - The first `ceulen_tools` search or call that names one of the server's
    tools puts the full text back for the rest of the session. A call that
    skipped the search is held back once, so the model reads the instructions
    before the tool runs.
  - Measured on `deepseek-v4.1-flash` with one 10,000-character server held:
    the first request went from 23,319 to 20,357 tokens. The first use of the
    server costs one partial prompt-cache miss.
  - With an empty `steering.cold`, the default, nothing is held and no prompt
    changes.

### 0.2.24 — 5 Dec 2026

A documentation release: what codemode saves, measured, and which web tool to
use for a URL or a topic. No tool changes its behaviour.

- **Measured: codemode against direct tool calls.** See
  [What codemode saves](#what-codemode-saves).
  - Direct calls take about one model step each, and every step sends the
    whole conversation again with every earlier result in it. A codemode
    script makes its calls in one step and returns only what it chooses.
  - In 1,048 sessions (22 Oct to 5 Dec 2026), 7,345 scripts ran 23,766 tool
    calls: a median of three per script, the largest 100.
  - Against the same calls made directly, at the 1.19 calls a step these
    models make without codemode: about 31% fewer model steps and at least 24%
    fewer input tokens. 97% of that input is cached input, so the saving in
    money is smaller.
  - It is an estimate from session logs, not an A/B test. The guide says what
    it leaves out.
- **Changed: `scripts/analyze-codemode-tokens.mjs`** reads every project under
  `$DSH_HOME/sessions` by default and counts the calls each script made from
  the list in its result (it guessed them from the script text before). It
  prints the figures above for your own sessions.
- **New: a guide to the web tools' routing.** `web_fetch` reads a page whose
  URL is known; `web_search` researches a topic and falls back to DeepSeek
  when Brave fails. The `web` skill tells the agent the same.
- **New: a URL-reading benchmark.** 60 calls of DeepSeek Fetch and Brave LLM
  Context on the same pages, with the results in
  [URL reading benchmark](#url-reading-benchmark-deepseek-fetch-vs-brave-llm-context)
  and the script in `scripts/bench-url-fetch.mjs`. Running it makes billable
  API requests.

### 0.2.23 — 4 Dec 2026

`web_search` on Brave falls back to DeepSeek deep search when Brave fails.

- **New: a deep-search fallback behind Brave.** See
  [Search and fetch providers](#search-and-fetch-providers).
  - With `web.searchProvider: brave`, a query Brave fails on goes to
    DeepSeek deep search (DeepSeek's search-while-thinking, run by
    `deepseek-flash` on `api.deepseek.com`). A failure is an HTTP error, a
    network error, a body that is not JSON, or no answer within 15 seconds.
    A 429 is retried up to four times, one to two seconds apart, first.
  - `web_search` shows the agent the answer with the Brave error named above
    it, and the pages DeepSeek read as sources. No tool and no prompt text
    are added.
  - **It needs `DEEPSEEK_API_KEY`**: a key from DeepSeek's own API platform,
    in the environment or the DSH credential store. An opencode-go key or a
    DeepSeek sign-in does not turn it on. Without the key the Brave error is
    returned as before.
  - **It is paid.** Each query that falls back is billed to that DeepSeek
    account in tokens: 10k to 32k input tokens for a search query in the
    2026-12-04 smoke, more for a broad question. DeepSeek does not charge for
    the searches themselves. A Brave outage that lasts sends every search
    there; `~/.dsh/ceulen/logs/web.log` has a line for each fallback.
  - `/web-status` says whether the fallback is on.
- **Changed: a Brave query gives up after 15 seconds.** It had no limit of
  its own before and ran until DSH stopped the call at 60 seconds. A 429
  used to fail the search at once; it is now retried.

### 0.2.22 — 2 Dec 2026

`web_interact` works on pages that stream their content, orchestrator plans
run in parallel waves, and `ux_audit` checks a page's layout against its
DESIGN.md.

- **Fixed: `web_interact` ran its steps before the page was there.** See
  [Web tools](#web-tools).
  - A Next.js route with `loading.tsx` keeps its real content in a hidden
    element for 200–400 ms after `load`. In that time a click failed with
    `element not visible (zero size)`, `wait_for` passed on the hidden copy,
    and `evaluate` and the screenshot showed the loading state.
  - A navigation and each step now wait, for at most three seconds, until
    that content is in place. A page that does not stream waits for nothing.
  - `click`, `hover` and `type` wait up to five seconds for an element that
    is visible and has stopped moving, and take the first visible match when
    a selector has several. A selector that matches nothing therefore takes
    five seconds to fail.
  - An element that stays hidden is reported with what hides it
    (`its ancestor <div.drawer> is display:none`).
  - A failed call opens with `step 3 of 5 failed`.
- **New: key chords in `press`.** `Control+k`, `Shift+Tab`, `Meta+a`; they
  were refused as unsupported keys.
- **New: orchestrator plans run in parallel waves.** See
  [Orchestrator mode](#orchestrator-mode).
  - A task names what it waits for (`Needs`), and the interface two tasks
    share is pinned under `Contract points`, so both sides start in the same
    wave. The plan card shows the shape (`4 tasks in 2 waves, up to 2 at
    once`).
  - `Delivery` is a required heading that opens with `Live: …` or
    `Not live: …`; the card shows it and the final report starts with it.
  - The advisor may not add work to a plan. A reviewer marks each point
    `breaks:` or `beyond:`; the lead fixes the first kind and lists the
    second under "Your call".
  - A worker that changes markup or styles runs `ux_audit`, and the next
    tester looks at the changed page at 1280 and 390 pixels before it is
    accepted.
  - Checkpoint findings no longer come from the wording of a worker's
    report.
- **New: `grove` page preset** for plugins, open-source projects and agent
  toolkits, and **`launch` is 1320px wide** with its nav bar edge to edge.
  See [Pages and explainers](#pages-and-explainers-ux_kit).
- **New: `ux_audit` layout checks from DESIGN.md.** A `## Audit parts` block
  turns on `content-width`, `preset-signature` (the parts that make the
  preset: a selector, a colour band, a tilted block) and `nav-edge`.
  `kit-unused` names a kit script that is loaded and not used.
- **Changed:** `uneven-columns` no longer suggests making a column sticky,
  and `clipped-text` skips `aria-hidden` decoration.

### 0.2.21 — 2 Dec 2026

The bundle applies its `dsh-tui` patches by itself, and they stay applied.

- **New: the TUI sets itself up.** See [TUI patches](#tui-patches).
  - A TUI session that starts and finds a patch missing applies it in the
    background, shows a notice and keeps `restart to load Ceulen UI` in the
    footer until the restart. That covers a first install, a `ceulen-dsh`
    update that changed a patch, and a `dsh-tui` upgrade.
  - A first install starts in the `thread` UI style. A style chosen earlier
    is never changed, and the colour theme is left alone.
  - `tui.autoPatch` (default `true`) turns it off; `revert` then keeps the
    stock TUI.
  - A patch the bundle cannot apply on a `dsh-tui` it was not checked against
    is named once and left alone until either package changes.
- **Fixed: patches lost after a plugin install.** The patch scripts wrote
  through pnpm's hard links, so the store held the patched text and the next
  install that touched `dsh-tui` restored the stock files in every profile
  (`/theme style` gone, only `/theme` left). They now write a new file and
  rename it over the old one.
- **New: `scripts/tui-patches.mjs`.** `apply`, `check` and `revert` for all
  eight patches in one run, with `--tui <dir>` and `--json`. Two runs on one
  install do not overlap.
- **New: `tui patches:` in `/ceulen doctor`**, and a `tui ·` line in `/ceulen`
  while a session still runs the files from before a patch.

### 0.2.20 — 2 Dec 2026

The orchestrator runs an agent team, codemode can show the model a picture,
and the thread style reads more easily.

- **New: an agent team in orchestrator mode.** See [Agent team](#agent-team).
  - Every agent has a name (`worker-1`, or the lead's own choice) that is
    also its name in DSH's agent tree, so `send_message` uses the same one.
  - `delegate` takes `agent`, `name`, `mode`, `priority` and `budget`.
    `agent: "worker-1"` gives an agent of the team its next task with its
    context intact.
  - A follow-up (`Plan: T3.f1`) needs no plan edit and no plan card. It may
    write only inside T3's write scope, and it goes to the agent that did T3.
  - A brief for a busy agent waits in its queue. `mode: "interrupt"` parks
    the running task and resumes it afterwards.
  - A brief that would write the files a running agent is writing waits
    behind that agent. A start that finds no free slot waits too.
  - `isolate: true` starts a worker or tester in its own copy of the
    project, so two agents can write the same files at once. The harness
    merges the copy in at each handoff and reports a clash on the same lines
    at the checkpoint.
  - A new `team_board` tool shows the agents, runs, queue and problems, stops
    an agent, and takes a queued brief back.
  - An agent at or above half of its context window is compacted before its
    next task.
  - The team board is saved per lead session and comes back with
    `/orchestrator on` after a restart. `/orchestrator reset` starts a new
    one.
  - The Team panel gains `AGENTS`, `QUEUE` and problem rows.
  - New settings: `subagent.team.compactAt`, `stallMinutes`,
    `deliverSeconds`, `copyLinks`.
  - A `budget` counts the calls made inside `run_code` programs for an agent
    on the `ptc` preset.
- **Changed: when work counts as accepted.** Work on a plan task is
  `accepted` when the lead marks its board row done. Before, moving on to the
  next wave accepted everything the lead had not touched.
- **Changed: a lead's message names its task.** `send_message` to an agent
  starts with `[T3]`. A message about another task is refused and pointed to
  `delegate`.
- **Changed: the first edit of an approved plan is held once**, with the
  follow-up as the way that needs no card.
- **Changed: the handoff report asks for each check's command and counts.** A
  `done` report without a `CHECKS` line is named at the checkpoint.
- **Changed: resuming after a dropped connection.** A child is resumed at
  most twice in a run. An overloaded provider and a model that timed out are
  no longer treated as a dropped connection.
- **Fixed: corrections were not recorded on DSH 0.2.2-rc.5.** The mode read
  `agent_id` from `send_message`, and that core sends `agent`. Corrections
  stayed at 0 and corrected work showed as `accepted`.
- **Fixed: late team notices could go unread.** The notice about files no
  report lists, the notice that a child was resumed, and a checkpoint after a
  failed resume now start a turn of the lead. Before, they waited in its
  inbox for something else to wake it.
- **Fixed: a reviewer's blocker did not show.** A typed reply had no place
  for the handoff status.

- **New: codemode passes pictures to the model.** A successful `read_image`
  inside a codemode script now carries its picture on the script's result,
  so one script can make an image with `web_image` and look at it.
  - Several pictures attach in the order they were read, up to the
    deployment's per-message image count and size limits. A note names
    anything left out.
  - A picture already read survives a later script error.
  - Other capture tools (`web_screenshot`, `web_interact`, `ux_audit`) still
    return no picture through codemode.
  - The route's model must accept image input. A text-only model gets
    `IMAGE_UNSUPPORTED_MODEL`.
- **New: a guide to `web_image`.** It covers:
  - the order of the `auto` chain (Gemini web, ChatGPT, Z.AI, a custom
    endpoint) and what each provider needs;
  - the arguments and the result lines;
  - how to let the model see the files;
  - the rate limits.
- **Changed: the usage band in the `thread` and `skins` styles.**
  - Each meter shows the time left in its window (`0% 4h`, `6% 5D`,
    `14% 21D`, minutes as `30m`) instead of the window's name.
  - The name stays as the fallback when the provider gives no reset time.
  - This works the same for OpenCode Go, Codex, Z.AI and Command Code.
- **Changed: a call row in the `thread` style.** The call's time sits right
  after the call instead of at the far edge of a wide terminal. A long call
  still truncates with the time in view.
- **Changed: a subagent row in the `thread` style.** Its call count and
  clock (`3 calls · 1m 31s`) follow the task the same way. At the far edge
  they were cut off when a side panel was open.
- **Changed: a codemode row in the `thread` style.**
  - A finished script folds to the calls it made (`✓ read {…} 61ms`).
  - A failed script also shows its status and error.
  - A click shows the output and the script.
  - The calls come from the full result, so a fourth call is no longer
    dropped by the TUI's three-line cap on folded cards.
- **Changed: the Team panel shows only the active wave.** The wave still
  running or in review shows, or the newest one when the team is done. Every
  earlier wave folds into one row (`▸ 9 earlier waves · 1 corrected`), which
  a click or Enter opens. Before, only the waves of earlier plans folded, so
  a long run pushed the team map off the panel.
- **Fixed: updating the `style` patch.** A TUI patched by an older
  ceulen-dsh refused both `apply` and `revert` once the style files changed.
  `apply` now refreshes them in place, and `revert` restores the stock files
  as before. Run `node scripts/tui-style-patch.mjs apply` once after updating.

### 0.2.19 — 30 Nov 2026

Ten defects in what 0.2.18 added, found in a review of that release.

- **Fixed: shell commands the secret-file guard did not hold.** A path in
  quotes with a space in it (`cat "/home/me/My Project/.env"`), a file read
  inside `$(…)` or backticks, the target of a redirect (`$(<.env)`,
  `echo X=1 > .env`), a path after a substitution (`cat $(pwd)/.env`) and a
  glob (`cat .env*`) all ran without a question.
- **Fixed: a yes that was not about access allowed the file.** "Should I add
  .env to .gitignore?" answered with Yes opened `.env` for the session. The
  question now has to ask for access, or follow a call that was held on that
  file.
- **Fixed: naming a file allowed it for one message only.** It is for the
  session, as documented. "Do not read .env" was also read as naming the
  file; it now allows nothing and closes a file that was open.
- **Fixed: `/rewind-files` after a repository was cloned into the project, or
  a file became a directory.** It wrote the old files back, then reported a
  failure and kept no undo. A nested repository is now left in place and
  named, and a rewind that stops part-way can be undone.
- **Fixed: snapshots that stopped for good.** One git run that passed the
  10-second limit left a lock behind, and a repository inside the project
  with no commit yet made every snapshot fail without a reason in the log.
- **Fixed: false notices at team checkpoints.** A scoped path with a word such
  as `not` in it (`app/not-found.tsx`) turned the rest of the Scope into
  exclusions; `Dockerfile`, `Makefile` and other files without an extension
  were dropped from `CHANGED:`; a corrected child kept the list of its
  earlier run.
- **Fixed: the destructive-command gate.** `grep -rn shred docs` and a commit
  message that says `mkfs` were gated; `rsync --del` was not.
- **Changed:** snapshot stores of a team lead whose process ended are removed
  at startup after a day.

### 0.2.18 — 30 Nov 2026

- **New: the secret-file guard.** A call that names `.env`, `~/.ssh`, a saved
  login or the DSH credential store waits until you allow that file. On by
  default; `rules.secrets` sets `ask`, `audit` or `off`. Lines from such a
  file in the result of `grep` or a shell search are replaced by a note.
  [Secret files](#secret-files)
- **New: `/rewind-files`.** Puts the project files back as they were at an
  earlier message of the session, with undo. Snapshots are taken at each turn
  start and stored outside the repository. [Rewinding files](#rewinding-files)
- **New: a scope check at team checkpoints.** The checkpoint notice names a
  child that reports changes outside the `Scope:` of its brief, a read-only
  child that wrote, and a file two children changed. In a git repository a
  second notice names files that changed during the wave and are in no report.
- **Changed: the destructive-command gate covers more.** Branch and remote
  deletes, `stash drop`, `find -delete`, `xargs rm`, `rsync --delete`, raw disk
  writes and container volumes.
  [Classifier](#classifier-and-the-destructive-command-gate)
- **Changed: a goal stops at once on a failure no retry can fix.** A rejected
  key, no credit, an unknown model or a refused request blocks the goal as
  `recovery-pointless` with the provider's words, instead of five retries over
  two minutes.
- **Changed: malformed and cut-off responses are retried.** Twice per step,
  for every turn, unless the provider's retry policy already covers them.
  [Goal recovery](#goal-recovery)
- **Changed: a profile pinned to Brave searches without a Brave key.** The
  search goes to DeepSeek's own search instead of failing, and `web_search` is
  withheld from the model when neither has a credential.
- **Fixed:** a child's handoff report is read from its final answer. On DSH
  0.2.2-rc.5 the `STATUS:` and `CHANGED:` lines reached the team board only
  when the child sent the report with `send_message`.
- **Docs:** the search provider section described how DSH picked a provider
  before 0.2.2-rc.5. It now says what runs with and without a pin.

### 0.2.17 — 29 Nov 2026

- **Fixed:** `/ceulen` printed every module of the bundle under `mounted:`,
  including the ones in the settings' `disabled` list, and counted them as
  mounted. It now prints the modules that run, their count, and a `disabled:`
  line when there is one. A name in `disabled` that is not one of the bundle's
  modules is in neither list.
- **Changed:** `/ceulen doctor` prints how many modules the bundle holds and
  how many are mounted, as two numbers.

### 0.2.16 — 29 Nov 2026

- **Added:** `kit/chart.js` and `references/chart.md`. A chart is
  `<figure data-chart="…"><pre>` with `Label: number` lines, plus `series:`,
  `target:`, `mark:`, `accent:` and `| token` for a status colour;
  `<span data-spark="…">` is a trend beside a number. The kit refuses lines it
  could only draw wrong: an `accent:` or `mark:` that is not one of the labels,
  a line with fewer numbers than the others, a `| token` that `tokens.css` does
  not define.
- **Added:** the `launch` preset for a product, pricing or landing page, 18
  presets in all. `pipeline-desk` is rebuilt, and `ledger`, `instrument-panel`
  and `bento` draw their charts with the kit.
- **Added:** palettes. `launch` has pine, tide, ember, petrol and plum,
  `pipeline-desk` has ember, petrol and plum, `swiss` has pine, tide, petrol and
  plum, each beside the preset's own. `ux_kit` picks one from a colour word in
  the request, then from the subject, and writes it into `DESIGN.md` and
  `tokens.css`; `preset: "launch/tide"` names one. Every palette passes the
  contrast pairs, the static gates and the runtime audit of its preset.
- **Changed:** `ux_kit` reads the request against two tables, what it is about
  and what is being built. When they disagree on work screen against page, the
  kind that was asked for wins, and the result names the row passed over and
  the other rows that matched. The recipe in the result names the parts of
  that kind of page in order.
- **Changed:** in `launch`, `pipeline-desk` and `swiss` the tokens named after a
  colour are named after their role: `brand`, `on-brand`, `brand-soft`,
  `signal`, `brand-text`. A page already built keeps its own `tokens.css` and is
  not affected.
- **Changed:** `motion.js` under the pointer. The wave, tilt, recount and redraw
  are gone. One highlight travels between the items of a nav, a table, a
  `data-arrive` list, a set of `<details>` or a `data-glide` group, and a
  button's hover colour fills from the pointer's entry point. No element is
  added to the page. `data-recount` no longer exists, and `data-pointer="off"`
  now switches off the highlight and the fill only.
- **Changed:** in `presets.json`, `kits` (the extra kit files per kind of page)
  replaces `docKit`.
- **Added to `ux_audit`:** `chart` (a chart that shows its data lines instead of
  a drawing), `chart-fit` (a type that cannot show its data, with the type to
  use), `empty-band`, `text-overlap`, `hover-move`, `submit-disabled`, and
  `form-errors`: for a form with `novalidate` and a required field empty, the
  audit presses submit and reports a page that answers with no words, or with
  words tied to no field. Network calls are replaced before the press, so
  nothing is sent.
- **Fixed:** the focus check counted controls inside a hidden parent, so a nav
  folded away on a phone was reported as controls without a focus indicator.
- **Docs:** a [Web tools](#web-tools) guide with what each tool does and what it
  needs.
- **Release checks:** the pack contract requires `chart.js` and the `launch`
  preset.

### 0.2.15 — 28 Nov 2026

- **Added:** `/ceulen upgrade --apply` runs
  `dsh plugin --profile <profile> add ceulen-dsh@<version>` for the profile the
  session booted with, checks that the profile now holds that version, and asks
  for a restart. It runs nothing for a checkout link, a tarball or a git
  install, and reports a failed install with pnpm's own last lines.
- **Fixed:** the upgrade instructions used `@latest`. With pnpm 12, a tag or a
  range does not resolve to a version younger than the release-age window, so
  `add ceulen-dsh@latest` and `update ceulen-dsh` left a profile on the previous
  version on the day of a release. The exact version is used everywhere now.
- **Fixed:** `/ceulen upgrade` and `/ceulen update` printed `--profile <profile>`
  when the session was started as `dsh tui`; the short form is read too.

### 0.2.14 — 28 Nov 2026

- **Fixed:** `delegate` starts a child again on DSH core 0.2.2-rc.5. rc.5 reads
  the parent and the prompt from the activation spec itself; the bundle sends
  them there, and in the earlier place for an older core.
- **Fixed:** a delegated brief is read by its task. DSH closes every brief with
  a note about how the result is delivered, and reworded it in rc.5; the gate,
  the bash redirect and `/ux auto` took that note for the request.
- **Added:** the `ux_kit` tool, with `start` and `bundle`
  ([guide](#pages-and-explainers-ux_kit)).
- **Added:** `kit/diagram.js` (block diagrams from lines), `kit/base.css`
  (states every page is audited on) and the `explainer` preset, 17 presets in
  all. The preset table lives in `skills/ux-presets/presets.json`.
- **Added:** `data-pointer="off"` on `<html>` keeps a work app still under the
  cursor. The six app presets set it; hover and focus states stay.
- **Changed:** a pricing or landing page for an app is routed to a page that
  presents, not to a screen of the app.
- **Changed:** `/ux auto` treats an HTML page to read as UI (`lite`), gives a
  worker its lead's level, and reads a first message by its words when the
  classifier times out or is unsure.
- **Changed:** `ux_audit` reads `tokens.css` and `base.css` beside the
  stylesheet it is given and the CSS of an HTML page; adds a `diagram` finding;
  names the elements in a `tap-target` finding and measures a checkbox by its
  label; no longer reports screen-reader-only text as clipped.
- **Release checks:** the pack contract requires the kit files, so a package
  without them fails `check-pack` and `smoke-install`.

### 0.2.13 — 25 Nov 2026

npm only, no release page.

- **Fixed:** the plan-review and question cards fit the screen under a todo
  band, with a headless smoke (`scripts/tui-question-fit-smoke.mjs`) that
  `/dsh-update` runs.
- **Fixed:** the status line no longer announces an older bundle from a stale
  cache.
- **Changed:** tracks DSH core `0.2.2-rc.5`.
- **Known issue:** `delegate` fails on every call with this core. Fixed in 0.2.14.

### 0.2.12 — 24 Nov 2026

- **Fixed:** a cut tool result can be read back inside the workspace-write
  sandbox: spilled results live under `$DSH_HOME/spill` and
  `$DSH_HOME/ceulen/spill`, not in a `/tmp` the shell cannot see.
- **Changed:** codemode's notice names the parts that were cut and prints the
  command that reads one back.
- **Changed:** on steered flash routes, a lookup command that appears verbatim
  in your own message runs as typed.
- **Changed:** `/serena recipe` follows the installed serena-agent version.
- **Added:** `scripts/smoke-install.mjs`, the post-publish install check.

### 0.2.11 — 24 Nov 2026

npm only, no release page.

- **Changed:** the Memory Protocol in the prompt is written from what is
  configured (Munin alone, a fallback, or AgentMem beside it) and names no
  particular second server.

### 0.2.10 — 24 Nov 2026

- **Added:** published on npm; installs by name.
- **Added:** `steering.coldModels` holds unused tools behind `ceulen_tools` on
  any route, which shortens the prompt before any work.
- **Changed:** `/orchestrator` keeps dated plan files, resumes once after a
  dropped connection and refuses a garbled message.
- **Removed:** `/agent-mode` and the `agentMode` settings key.

## Development

```sh
npm ci --include=dev
npm run build
node scripts/check-bundle.mjs
node scripts/check-pack.mjs
node scripts/ceulen-sync.mjs parity --check
```

CI runs the lint, build, strict typecheck, bundle, pack and parity checks on
Node 22.19 and 24. The Vitest suite is kept out of the public repository and
runs from the full development checkout.

`./scripts/dev-profile.sh` creates a workspace-local `DSH_HOME` and prints the
composed profile without touching `~/.dsh`.

Two checks run by hand, because they need the network or a model:

```sh
node scripts/smoke-install.mjs <version>   # after a publish: install it and check the payload
node scripts/steer-fixtures.mjs            # after a steering change: six cold tasks on the model
```

`smoke-install` installs the published package into a throwaway directory and
fails unless the version, the required files and the skill packs are there and
nothing private is (`docs/`, `test/`, `src/`, the personal agent-mode plugin,
a path under your home directory). `--tarball <file>` checks a local tarball
the same way before the publish.

`steer-fixtures` runs six one-shot tasks with steering on, off and unloaded,
each under its own `DSH_HOME`, and exits non-zero when steering on scores below
the best loadout without it. It spends about 18 short model calls.

`npm run bench:search -- --max 8` compares Brave with DeepSeek's own search on
the same queries. Brave needs `BRAVE_API_KEY`; the DeepSeek side needs
`DEEPSEEK_API_KEY` or a signed-in account.

## Special thanks

Special thanks to my big brother, [Ceulen](https://github.com/ceulen-dev/ceulen).
ceulen-dsh follows its design, and the logic vendored from it (MIT) is the base
this port is built on.

## License

MIT. Ported Ceulen files keep their MIT headers; see [NOTICE](NOTICE).
