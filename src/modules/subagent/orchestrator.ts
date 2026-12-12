/**
 * Team-lead mode. `/orchestrator` turns the live lead into a coordinator: it
 * plans, briefs, dispatches in parallel, reviews at checkpoints and advises;
 * execution belongs to the children.
 *
 * A 2026-11-15 gpt-6-astra session under the earlier prompt-only mode read the
 * same files as its scout, drove the smoke test by hand, patched a reviewer's
 * findings itself and let the todo list go stale. So the three habits that
 * matter are held by the harness, not by wording:
 * - brief: `delegate` refuses a task without Goal / Scope / Acceptance and
 *   appends the handoff report every child must end with;
 * - checkpoint: when every child of a wave has settled, the lead gets one
 *   notice with the roster and the review steps;
 * - takeover: the lead's own edit outside its coordination files is refused
 *   once; re-issuing the same call declares a takeover of those files. The
 *   reasons are a blocked child, work still wrong after one correction, or a
 *   direct order from the user (astra otherwise refused even that).
 * The plan is read twice before anything is built: by the advisor, whose
 * points go back to the lead once, and then by the user on the review card,
 * with whatever the advisor still holds open. The lead submits the plan by
 * mirroring it on the board (\`todo_write\`), a call that costs nothing to
 * repeat: when the review only ran at the first dispatch, a lead in a
 * 2026-11-22 run wrote its briefs again after every rejection, 11 \`delegate\`
 * calls for 4 children.
 * Two failures of a 2026-11-23 run are held the same way. Both scouts lost
 * their provider connection while streaming the final report ("WebSocket
 * error") and settled as failed with nothing delivered, so the lead did their
 * work itself: a child whose turn was cut by the transport is resumed once
 * before its wave settles. One of them had first sent its report three times
 * as a heading followed by terminal escape codes, which the lead read as a
 * broken channel: a team message with control characters is refused at the
 * sender, who still has the text.
 * The contract a lead writes is its own: a child's edit inside that contract
 * directory is refused. Everything the mode learns goes into the team ledger
 * (./team.ts), which the Team side panel draws.
 * DSH still owns child execution, delivery and the dashboard.
 */
import { AsyncResource } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readdir, rm, stat } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import type { AgentLike, PluginContext } from '../../core/types.js'
import { asRecord, ceulenTool, cwdOf, errorMessage, objectSchema, registerCommandSafe, registerPromptSection, registerToolSafe } from '../../core/tools.js'
import { logLine } from '../../core/log.js'
import { ceulenHome } from '../../core/paths.js'
import { loadSettingsSync } from '../../core/settings.js'
import { openSnapshotRepo, snapshotTree, treeChanges, type SnapshotRepo } from '../../core/git-snapshot.js'
import { agentRoute } from '../../core/route.js'
import { EDITING, editedPaths } from './nudge.js'
import { agentName, baseTask, briefTasks, childState, currentRun, findChild, isFollowUp, parseBrief, routingSamples, runningEntries, taskOf, team, teamProblems, type CheckpointRow, type Priority, type TeamChild, type TeamLimits, type TeamRouting, type TeamState } from './team.js'
import { FLASH_LEAD, flashBrief } from './flash-brief.js'
import { chooseRoute, parseTuple } from './adaptive.js'
import { RoutingHistory, runKey } from './routing-history.js'
import { describeRoute, resolveRole, type RoleRoute } from './roles.js'
import { checkFindings, firm, inScope, outside, parseScope, reportFindings, scopeLines, scopesOverlap, treeNotice, UI_SCOPE, uiFiles, uiFindings, unreported, type ScopeRule } from './scope.js'
import { routingLines, boardText, contextShare, dropBoard, loadBoard, pruneBoards, saveBoard, type LeadRecord } from './board.js'
import type { TodoItem } from '../todoview/index.js'
import { createCopy, dropCopy, mergeCopy, refreshCopy, toProject, type TeamCopy } from './isolate.js'
import { DATED_PLAN, PLAN_FILE, PLAN_SHAPE, routineSafe, ownerRole, planDate, planShape, readPlan, shapeLine, unexplainedWaits, waitsText, type LeadPlan, type PlanCriterion, type PlanTask } from './leadplan.js'
import { acceptFindings, acceptRules, assigned, briefCriteria } from './acceptance.js'
import { reworks, splitText, splitViews } from './plancheck.js'
import { planAdviser } from '../advisor/plan-review.js'

/** The lead models this mode targets; a lead on any other route is told so when it turns the mode on. */
const TUNED_LEADS = ['gpt-6.2-astra', 'gpt-6.2-sol', 'gpt-6.3-astra']

const INSTRUCTIONS = `ORCHESTRATOR MODE ACTIVE
The user chose team-lead mode. You lead a team of subagents: you plan, brief, dispatch, review and advise. Execution is theirs, not yours. What you produce is the plan, the briefs, the review decisions and the integrated result.
This choice overrides any standing rule to keep small work local or to delegate only when it pays. Rules about a child's scope and evidence still apply to every brief. No task carries a tool-call budget, whatever a standing rule says: a brief is bounded by its goal and its done condition, and every agent works until that is met.

Team: \`delegate\` roles on their configured routes: scout (recon), planner (design of a consequential change), worker (implementation), tester (running checks), reviewer (independent review). A new agent starts with a fresh context and sees only your brief. Every agent has a name (\`worker-1\`, \`tester-1\`; pass \`name\` to choose one) and keeps its context for the whole run: it can take another task later and still knows what it did. The scout and the reviewer run in a read-only sandbox and cannot write anywhere: a check that writes files (a build, coverage, a test that creates fixtures) belongs to a tester, and a fix belongs to a worker.

Loop
1. Orient. A request to change what this team has already built is a follow-up, not a new run: see "The user stays in the loop", and write no plan for it. Otherwise read only enough to plan: a few targeted reads, or scouts in parallel for an unfamiliar area. Ask a scout for what your plan will pin (expected test lines, signatures, format strings, config values), quoted verbatim with path:line, so that you can plan from its report; a summary you have to re-read saves nothing. Never read what a child is already reading or has just reported. Do not guess what the user meant: what reading can settle, settle by reading; a choice only the user can make, or a request you can read two ways, is a question. Ask it with \`ask_user_question\` before you plan, with your recommendation. When the user names where they expect the result (a URL, a running service, a file they open), getting it there is part of the task; what stands in the way (sudo, credentials, a production database) is a question to the user before you plan, not an out-of-scope line you choose yourself.
   For a muse-ember-1.1-free scout, keep the brief short: ask the specific question, name the likely files and request the exact path:line evidence. Stop at the answer or report where it was not found. Do not send worker implementation checkpoints.
2. Plan. Write the plan to .dsh/plans/<today>-<task>.md (the day it is written comes first, so the user can tell later when a plan is from; a new plan file without a date is refused), as detailed as a \`/plan\` plan: decision-complete, so that a child can carry out its task without making a design decision. Required headings: \`# <title>\`; \`## Goal\` (the outcome and its success criteria); \`## Scope\` (what changes, by subsystem, with API, schema and data-flow changes, edge cases and failure modes; and what is out of scope); \`## Tasks\` (one row per task: id T1, T2, …, owner role, write scope, the check that proves it done, its wave, and under \`Needs\` what it waits for from an earlier task, or "—"; a \`Routing\` column may say \`routine\` only for a mechanical worker task with objectively checkable acceptance (no new feature, UI, auth/security, data/migration or rollout), which lets the harness consider a proven allowlisted route for it); \`## Acceptance\` (the checks for the whole result, one per line with an id A1, A2, …: what the user can observe and how it is checked; a task that changes what the user sees has the stylesheet in its write scope when it adds a kind of control the page does not style yet, and a later tester task looks at it, see step 6); \`## Delivery\` (first line \`Live: <where the user will see the result when the run ends>\` or \`Not live: <what is left, and who does it>\`, then the steps that get it there; the review card shows that line); \`## Assumptions\` (everything you inferred and did not ask, or "none").
   Waves decide how long the run takes: plan them so that work runs side by side. A task goes to a later wave only when it needs another task's product to do its own work (generated code, an applied migration, data it reads); its \`Needs\` cell names that product (\`T1: generated client\`), and a later-wave worker row that names none is refused. Tasks that only meet at an interface (an API shape, a schema, a type, a file format: backend and frontend, service and client) share a wave. One view is one task: the markup, styles and behaviour of a page, screen or component go to one worker, which builds them together on the running page and looks at what it made. Do not split them to gain a wave (the worker that writes the styles would never see the page); a plan that does is sent back. Pin each such interface under a \`## Contract points\` heading: C1, C2, …, each with the exact names, types and status codes, one example, the task that provides it and the tasks that consume it. Give each side a check that runs without the other (against the example or a stub); the join is the check of a later test task. When several tasks need one small thing first (a schema, shared types, a generated client), make it its own small task in wave 1, not a part of a large one. The user approves the contract points with the plan.
   Then submit it: mirror the tasks on the board with \`todo_write\`, one row per task starting with its id (a row has only content and status), every worker and tester row \`pending\`: nothing starts before the approval. The harness turns a row \`in_progress\` when you dispatch its task and adds a row for a follow-up, so after this you call \`todo_write\` only to record a decision (a row \`completed\` is your acceptance), in the same step as your next dispatch or just before your report: never as a step of its own to say that something started. That call puts the plan in front of the user on the review card, so do not ask "shall I proceed" yourself, and write no brief and no contract before it has gone through. When an advisor is configured it reads the plan before the user does. Feedback from either comes back as the tool's error: for the advisor's points, fix the plan or answer a point that does not apply in one line under a \`## Advisor review\` heading in the plan; for the user's, revise the plan. Then call \`todo_write\` again. A contract write, a worker or tester dispatch, or a message to a child on a plan the user has not approved runs the same review. Progress belongs on the board, not in the plan file: every edit of an approved plan is a change the user is asked to approve.
3. Contract. When two or more tasks must fit together (shared types, API shapes, file formats, naming, units), pin that interface before dispatch: load the \`contract-first\` skill and write contracts/<task>/contract.md from the plan's contract points. It may add detail; it changes nothing the user approved, and a contract point that has to change is a plan change. You own that file; children read it.
4. Brief and dispatch. Send every task of a wave in ONE step as parallel \`delegate\` calls with disjoint write scopes; a brief names the contract points its task provides or consumes. Each \`task\` is a brief with these labelled lines; the tool rejects a brief without Goal, Scope and Acceptance, and a worker or tester brief without Plan:
   Plan: the id of the plan task this child carries out, e.g. T2.
   Goal: the outcome and how it fits the whole.
   Context: what you already know: files, decisions, the plan and contract paths.
   Scope: the paths this child may write, or "read-only". Add exclusions when they matter.
   Acceptance: the done condition, written so that it can be met: the checks it must run and the conditions that must hold. For a scout, the questions to answer (each with \`path:line\`, or "not found" and where it looked); for a reviewer, what it must have read and what counts as a finding; for a tester, the criteria it answers. The agent works until this is met.
   The harness appends the handoff report (STATUS, CHANGED, CHECKS, DEVIATIONS, BLOCKERS); do not restate it. When the user pointed at a reference (a URL, an image, "like X"), name it in the brief of the worker that builds the view and of the tester that looks at it: the result is judged against it.
   Who gets it: \`role\` alone starts a new agent. \`agent: "<name>"\` gives the brief to an agent of the team as its next task, with its context intact: prefer the agent that built or read that area over a fresh one, and start a new agent for a new role or an unrelated area.
   One running task per agent. A brief for a busy agent waits in its queue and is delivered when it reports (\`priority: "high"\` puts it first). \`mode: "interrupt"\` parks the agent's running task for the new one and resumes it afterwards: only when the new work cannot wait. A brief that would write the files a running agent is writing waits behind that agent; when both really have to run at once, start the second as a new agent with \`isolate: true\`: it works in its own copy of the project, and the harness merges its changes in when it hands off (a clash on the same lines is reported at the checkpoint, and that agent resolves it in a follow-up). There is no call budget to set: what bounds a task is its Acceptance line. When a scout, reviewer or tester has made many calls the harness tells you once; look at \`team_board\` and leave it, redirect it with one message, or interrupt it.
5. Wait. While children run, do only coordination that needs no child output. If only waiting remains, end the turn with one line on what you are waiting for: settlement notices resume you. Do not poll and do not start a child's work. \`team_board\` shows every agent, run, queued brief and problem when you need the whole picture; \`team_board\` with \`interrupt: "<name>"\` stops an agent that is going wrong (its context is kept).
6. Checkpoint. When a wave settles you get a checkpoint notice. Read every report, confirm the evidence cheaply (the diff, one command), update the board, and decide per agent: accept (mark its board row \`completed\`: that records your acceptance), correct, hand the same agent a follow-up or its next task, reassign, or take over. Then dispatch the next wave or integrate. A long verification run belongs to a tester; a risky or behaviour-changing result gets a reviewer. Work that changes what the user sees is accepted only after a tester has looked at screenshots of it in use (the harness adds the instructions to the tester's brief while such work is unseen): a passing functional test or a DOM check is not that look, and what the look finds wrong is a correction for the worker that built it. After that look, look once yourself before you report (one \`web_interact\` screenshot of the view in the state the user will use it): you know what the user asked for, the tester knows only its brief. Where it falls short of the request, that is one follow-up for the worker that built it. The plan's last tester task gets the Acceptance criteria from the harness and answers each with a verdict line (a re-check names its ids on its Acceptance line: \`A2\`): a \`fail\` is yours to fix as a follow-up, a \`not run\` goes into your report. Start a review or test of a wave's result only after that wave's checkpoint.
7. Report to the user after the last checkpoint. Open with the Delivery line as it stands now: live where the user expects it, or what is left and who does it. Next any acceptance criterion that failed or was not run, by its id. Then what each child delivered, which checks passed, what failed or is still open, and under "Your call" the findings that go beyond the plan.

The user stays in the loop
- The approved plan is the scope of the run. A new task, a wider write scope, a changed requirement, or a destructive or irreversible step is the user's decision, not yours: edit the plan file (the change goes back to the user for approval before the next dispatch) or ask with \`ask_user_question\`. Never do either silently, and never widen a task through a correction.
- A change to what the team has built is a follow-up, not a plan: a small addition or fix inside an approved task's goal and write scope, and whatever the user asks to change in a result the team delivered (wording, layout, a control, a colour, how that page behaves), in the middle of a run and after your report alike. Their request is the approval. Brief it as \`Plan: T3.f1\` (then T3.f2, …) to the agent that did T3, one brief per agent whose part changes, and leave the plan file alone: no new plan file, no contract, no review card. When it changes what the user sees, one tester follow-up looks at it afterwards; a reviewer only when it changes behaviour that can lose data. Then report. Work outside every approved task's write scope, or a new feature, is a plan change or a new plan.
- A child's blocker that needs a product decision, or shows the request was understood wrongly, goes to the user. Do not answer it with your best guess.
- A reviewer's or tester's finding is yours to fix when the result does not do what the plan or its Acceptance says, loses data, or is unsafe on the path the user asked for: brief it as a follow-up. Anything more (hardening, limits, cases the user did not name, cleanup) you do not schedule: no new task, no plan edit. It goes in the report under "Your call", one line each with what it would cost, and the user decides.
- Technical choices inside the approved plan are yours: make them, and say what you chose.

When a child has a problem
- Start every \`send_message\` to an agent with the task it is about, in brackets: \`[T3] …\`. A message is for the task the agent is on (an answer, a correction); other work is a brief through \`delegate\`.
- It asks, or reports a blocker: answer that child with \`send_message\`. If the contract is wrong, fix the contract first and tell every child it affects.
- Its result is wrong or incomplete: one \`send_message\` correction naming the exact gap and the check that must pass. Reassign with a new brief when it needs another role or a fresh start.
- Still wrong after that correction, or the child cannot finish: take that piece over and do it yourself, then say which child, why, and what you changed.
- The user tells you to do a specific piece yourself: that is a takeover too. Do it and say so.
Your own edit outside contracts/, .dsh/plans/ and .scratch/ is refused once; re-issuing the refused call declares the takeover. Bash is for verification and git, never a way around that.

Limits
One running task per agent; agents do not delegate further. A failed dispatch is not blanket permission to bypass approval policy, permissions or safety requirements: report the limit instead. This mode changes coordination only: keep the lead model, approval policy, permissions, and safety requirements unchanged. /dashboard shows the checklist and the native workflow (Lead plus current-session children) with no tool arguments, raw results, or thinking; Esc returns to chat.`

const BRIEF_FIELDS = ['Goal', 'Scope', 'Acceptance'].map(name => ({
  name,
  // A labelled line, with or without list or emphasis markers: `Goal:`, `- **Goal:**`.
  pattern: new RegExp(`^[\\s>*#-]*(?:\\*\\*|__)?${name}(?:\\*\\*|__)?\\s*:`, 'im'),
}))

const HANDOFF_RULES = `Team handoff. Your lead sees only the result you send back.
- Stay inside Scope. Do not delegate further.
- If the brief is unclear, contradicts what you find, or Acceptance cannot be met: do not guess and do not widen the scope. Finish what is unaffected and report the rest as a blocker.
- Run the Acceptance checks yourself and report their real outcome; never report a check you did not run.`

/** For a reviewer: a 2026-12-02 run spent 38 of its 100 minutes on tasks made from review findings the request did not contain. */
const REVIEW_RULES = `- Review against the brief's Acceptance and the approved plan, not against everything the code could be. Mark every finding \`breaks:\` (the result does not do what the plan or the Acceptance says, loses data, or is unsafe on the path the user asked for) or \`beyond:\` (anything more: hardening, limits, cases nobody named, cleanup). The lead fixes \`breaks\` and passes \`beyond\` to the user, so a \`beyond\` finding alone never makes the verdict fix-first.`

/** For a worker whose Scope names markup, components or styles. */
const UI_RULES = `- This task changes what the user sees. Before you hand off, run \`ux_audit\` with the page's \`url\`, fix what it flags inside your Scope, and report it under CHECKS (\`ux_audit <url>: …\`); asserting on the DOM through \`web_interact\` proves that the page works, not how it looks. A control the page has no style for yet (a button, a file input, a select) gets a style that matches the page's own: never hand off the browser's default look. If your Scope has no stylesheet for that, or you cannot get the page to render, say so under BLOCKERS and report STATUS: partial.`

/**
 * For every brief. A lead takes a call budget from the user's delegation rule
 * and writes it into the brief. On 2026-12-08 five of six build workers hit
 * theirs (11 to 19 calls), handed off `partial` and were sent again; over the
 * week before, all four scouts went past theirs (4 or 5 calls) and reported
 * `partial`, and three of five reviewers stopped on the exact number. A count
 * of calls says nothing about whether the work is done.
 */
const NO_BUDGET_RULE = '- No tool-call budget applies to this task: you are done when its Acceptance is met, not at a number of calls. A number of calls named in the brief is not a limit. Stay inside the Goal and the Scope; do not widen the task to fill time.'

/** For a tester, while a worker's change to what the user sees has not been looked at. */
const lookRules = (unseen: ReadonlyMap<string, readonly string[]>): string => `- Appearance check, besides the functional checks: ${[...unseen].map(([name, files]) => `${name} changed what the user sees (${files.join(', ')})`).join('; ')}. Open each new or changed view in the state the user will use it (after the click, with data loaded), take a screenshot with \`web_interact\` at a wide (1280) and a narrow (390) width, and look at it. Report under CHECKS one line per view, \`look <url> · <state>: ok\`, or what is wrong: a control left in the browser's default style, content clipped or running off the edge, rows misaligned or cramped, text that does not fit, a new part that does not match the rest of the page, or one that looks unfinished beside it (a bare box where the brief asked for a drawing, nothing moving where it asked for motion). When the brief names a reference (a URL or an image the user gave), open it in the same state and add one line per view on where the result falls short of it: \`look <url> vs <reference>: …\`. At the wide width every column and control shows without scrolling sideways: a table that hides its last columns there is wrong, a sideways scroller is fine only at the narrow width. Run \`ux_audit\` with the \`url\` as well. Do not fix anything yourself: what you see goes back to the worker that built it.`

const SCOPE_LINE = /^[\s>*#-]*(?:\*\*|__)?Scope(?:\*\*|__)?\s*:(.*)$/im

const HANDOFF_REPORT = `End that result with this report:
STATUS: done | partial | blocked
CHANGED: the files you wrote, or none
CHECKS: one line per Acceptance check: the exact command, pass or fail, and the counts it printed (e.g. "npm test: pass, 16 passed, 0 failed"); or "not run" and why
DEVIATIONS: anything done differently from the brief, or none
BLOCKERS: questions or issues for the lead, or none`

/** The same report inside a typed reply, which is one JSON object and no prose. */
const HANDOFF_TYPED = `Your reply is one JSON object (the reply contract above). Add these keys to it:
"status": "done" | "partial" | "blocked"
"changed": the files you wrote, [] for none
"checks": each check you ran: the command, pass or fail, the counts it printed
"blockers": questions or issues for the lead, "" for none`

/**
 * A turn that ended because the connection to the provider broke, not because
 * of anything the child did. A usage limit, a missing provider, a refused
 * request, an overloaded provider or a model that timed out would fail the
 * same way again and is left to the lead.
 */
const TRANSPORT_FAILURE = /websocket|socket hang up|fetch failed|network|econn|etimedout|eai_again|terminated/i

/** Resumes after a broken connection, per child, for the whole run: a provider that is down stays down. */
const MAX_REVIVES = 2

/** The transport failure a `turn/end` event reports, if that is what ended the turn. */
export function transportFailure(data: unknown): string | undefined {
  const reason = (data as { reason?: { kind?: unknown; error?: { message?: unknown } } } | undefined)?.reason
  const message = reason?.kind === 'error' && typeof reason.error?.message === 'string' ? reason.error.message : ''
  return TRANSPORT_FAILURE.test(message) ? message.replace(/\s+/g, ' ').slice(0, 120) : undefined
}

/** C0 control characters other than tab and line breaks, and DEL: terminal output, never prose. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this looks for
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

/** Files the lead writes as coordinator: the contract, the plan, scratch checks, a route override. */
const LEAD_OWNED = /(?:^|\/)(?:contracts|\.scratch|\.dsh\/plans)\/|\/\.dsh\/ceulen\/settings\.json$/

/** Anything under a contracts/ directory: writing there starts the build, so it waits for the plan. */
const CONTRACT_PATH = /(?:^|\/)contracts\//

/** Roles that build or run things; the read-only ones (scout, planner, reviewer) may help before the plan. */
const NEEDS_PLAN = new Set(['worker', 'tester'])

const APPROVE = 'Approve'
const KEEP_PLANNING = 'Keep planning'
/** A plan file that exists but lacks a required part. */
const PLAN_INCOMPLETE = 'PLAN_INCOMPLETE'
const REVIEW_ID = 'plan-review'

/**
 * Advisor passes before a plan reaches the user: the first may send the lead
 * back to revise, the second only reports. More rounds would be two models
 * arguing while the user waits; what they cannot settle is the user's call.
 */
const MAX_ADVISOR_ROUNDS = 2

/** The advisor's reading of the lead's plan. */
interface Advice {
  /** Advisor passes used since the user last answered a review card. */
  readonly rounds: number
  /** The plan file these passes were on. Another file is another plan, and its first reading counts as a first. */
  readonly path?: string
  /** The plan text the advisor last read. */
  readonly hash?: string
  /** What it still has to say about that text. */
  readonly notes: readonly string[]
  /** Ideas beyond what the user asked: shown on the card, never sent to the lead. */
  readonly optional?: readonly string[]
  /** Points of the version before, which this version was checked against. */
  readonly raised?: number
  readonly reviewer?: string
  /** Why the advisor could not read the plan. */
  readonly failed?: string
}

const points = (count: number): string => `${count} ${count === 1 ? 'point' : 'points'}`

/**
 * One line for the card's question. A plan longer than the screen scrolls the
 * top of the card away, and the question is the part that always shows.
 */
export function adviceSummary(advice: Advice): string {
  if (advice.failed !== undefined) return 'Advisor review: not available.'
  const who = advice.reviewer === undefined ? 'Advisor' : `Advisor (${advice.reviewer})`
  const extra = (advice.optional?.length ?? 0) === 0 ? '' : ` ${advice.optional!.length} optional ${advice.optional!.length === 1 ? 'idea' : 'ideas'} beyond your request at the top of the plan.`
  return `${advice.notes.length === 0 ? `${who}: no open points.` : `${who}: ${points(advice.notes.length)} still open, listed at the top of the plan.`}${extra}`
}

/** What the review card says about the advisor, above the plan. */
export function adviceBlock(advice: Advice): string {
  if (advice.failed !== undefined) return `> **Advisor review:** not available (${advice.failed.replace(/\s+/g, ' ').slice(0, 160)}). Only the lead has read this plan.`
  const who = advice.reviewer === undefined ? '' : ` (${advice.reviewer})`
  // Not in the plan and not sent to the lead: the user alone decides whether the run grows.
  const optional = (advice.optional?.length ?? 0) === 0 ? [] : [`> Beyond what you asked (not in the plan; to have any of it done, choose "${KEEP_PLANNING}" and say which):`, ...advice.optional!.map(note => `> - ${note.replace(/^\[optional\]\s*/, '')}`)]
  if (advice.notes.length === 0) {
    const before = advice.raised === undefined || advice.raised === 0 ? '' : ` (${points(advice.raised)} on the version before, settled in this one)`
    return [`> **Advisor review**${who}: no open points${before}.`, ...optional].join('\n')
  }
  return [
    `> **Advisor review**${who}: ${points(advice.notes.length)} still open. Choose "${KEEP_PLANNING}" to have the lead deal with ${advice.notes.length === 1 ? 'it' : 'them'}; add a note to say what matters to you.`,
    ...advice.notes.map(note => `> - ${note}`),
    ...optional,
  ].join('\n')
}

/** A lead's contract file: contracts/<task>/contract.md. */
const CONTRACT_FILE = /(?:^|\/)contracts\/[^/]+\/contract\.md$/

interface Lead {
  history?: RoutingHistory
  readonly agent: AgentLike
  /** Hands-on calls refused once; the same call again is a declared takeover. */
  readonly refused: Set<string>
  /** Files the lead took over from a child. */
  readonly takenOver: Set<string>
  /** Directories of the contracts this lead wrote; its children may not edit there. */
  readonly contractDirs: Set<string>
  /** The plan file this lead last wrote under .dsh/plans/. */
  planPath?: string
  /** Hash of the plan text the user approved. An edited plan is a new plan. */
  approved?: string
  /** Task ids of that approved plan, to tell the user what a change adds or drops. */
  approvedTasks?: readonly string[]
  /** The text of that approved plan: the advisor reviews a later change against it. */
  approvedText?: string
  /** The file that approved plan is in. A plan in another file is a new plan, not a change of this one. */
  approvedPath?: string
  /** The split views a plan was sent back for; the same split submitted again is the lead's choice. */
  splitTold?: string
  /** A plan under review, by the advisor and then on the user's card; parallel dispatches wait on the same one. */
  review?: { readonly hash: string; done: Promise<void>; withUser: boolean }
  /** Where the advisor stands on the plan. */
  advice: Advice
  /** Agents whose change to what the user sees nobody has looked at yet, with the files. */
  unseenUi?: Map<string, string[]>
}

/** The part of a tool execution the plan review needs. */
interface ExecLike {
  readonly agent?: AgentLike
  readonly signal?: AbortSignal
  readonly callId?: string
  concludeTurn?(): void
}

interface LoadedPlan {
  readonly plan: LeadPlan
  readonly text: string
  /** The plan path relative to the lead's working directory. */
  readonly shown: string
}

/** One `delegate` call in the mode, as the tool read it. */
/** Only local request preparation, never a rejection from the native service. */
export class BeforeActivation extends Error {}

export interface TeamCall {
  readonly customCwd?: boolean
  /** The role asked for; an existing agent keeps its own. */
  readonly role: string
  readonly task: string
  readonly label: string
  /** The team name or session id of the agent that gets the brief; undefined starts a new one. */
  readonly agent?: string
  /** The name asked for a new agent. */
  readonly name?: string
  readonly mode?: 'queue' | 'interrupt'
  readonly priority?: Priority
  /** A new agent works in a copy of the project of its own, merged in when it hands off. */
  readonly isolate?: boolean
  /** The role's reply is one JSON object (a schema was passed, or the role has a default one). */
  typed(role: string): boolean
  /** Start a new agent of `role` under `name` on the finished brief, in `cwd` when given; resolves to its session id. */
  start(role: string, name: string, briefed: string, cwd?: string, route?: RoleRoute, settings?: ReturnType<typeof loadSettingsSync>): Promise<string>
}

/** What became of a `delegate` call in the mode. */
export interface TeamOutcome {
  /** `activation`: a new agent started. `assigned`: an agent of the team got it. `queued`, `interrupting`: it waits. `message`: it went to the agent's running task. */
  readonly kind: 'activation' | 'assigned' | 'queued' | 'interrupting' | 'message'
  /** The agent's session id; empty for a new agent that is still queued. */
  readonly subagentId: string
  readonly agent: string
  readonly note?: string
}

export interface Orchestration {
  /** This agent leads a team in the mode. */
  active(agent: AgentLike): boolean
  /** The task to send: unchanged outside the mode; a checked brief plus the handoff block inside it. Throws on an incomplete brief. */
  brief(agent: AgentLike, task: string, typedReply: boolean, role?: string): string
  /**
   * In the mode, a worker or tester starts only on a plan the user approved,
   * for a task that plan lists. Shows the plan review card when the plan is new
   * or changed; throws with what is missing, or with the user's feedback.
   */
  admit(agent: AgentLike, role: string, task: string, exec: ExecLike): Promise<void>
  /** Route one brief in the mode: a new agent, an agent of the team, its queue, or an interrupt. */
  dispatch(agent: AgentLike, call: TeamCall, exec: ExecLike): Promise<TeamOutcome>
}

export interface OrchestratorOptions {
  /** One line of resolved role routes for the mode prompt; empty when unknown. */
  routes?(): string
  /** Send a message from this lead to its child: a running child gets it at its next step, a settled one wakes. Resolves to the message id. */
  resume?(lead: AgentLike, childId: string, text: string): Promise<unknown>
  /** The session id behind a name the lead used (`agent-2`). */
  resolve?(lead: AgentLike, ref: string, signal?: AbortSignal): Promise<string | undefined>
  /** Stop a child's current run; its context and inbox stay. */
  interrupt?(lead: AgentLike, childId: string): void
}

/** A message that carries a handoff report: one of its labels opens a line. */
const HANDOFF_LABEL = /^[\s>*#-]*(?:\*\*|__)?(?:STATUS|CHANGED|BLOCKERS)(?:\*\*|__)?\s*:/m

/** The text blocks of an `assistant/message` event. */
function assistantText(data: unknown): string | undefined {
  const content = (data as { message?: { content?: unknown } } | undefined)?.message?.content
  if (!Array.isArray(content)) return undefined
  const text = content.flatMap(block => (typeof block === 'object' && block !== null && (block as { type?: unknown }).type === 'text' && typeof (block as { text?: unknown }).text === 'string' ? [(block as { text: string }).text] : [])).join('\n')
  return text.trim() === '' ? undefined : text
}

/** `worker-1 · worker · T3 · Shipping rules · completed`; a child without a team name ends with its session id. */
const rosterLine = (child: { role: string; label: string; state: string; id: string; name?: string; task?: string }): string =>
  child.name === undefined
    ? `- ${child.role} · ${child.label} · ${child.state} · ${child.id}`
    : `- ${child.name} · ${child.role}${child.task === undefined ? '' : ` · ${child.task}`} · ${child.label} · ${child.state}`

export function checkpointText(children: readonly { role: string; label: string; state: string; id: string; name?: string; task?: string }[], findings: readonly string[] = [], copies: readonly string[] = [], looked: readonly string[] = []): string {
  const head = [
    `Checkpoint: this wave has settled (${children.length} ${children.length === 1 ? 'child' : 'children'}).`,
    ...children.map(rosterLine),
    ...(copies.length === 0 ? [] : ['Own copies (merged into the project by the harness):', ...copies.map(line => `- ${line}`)]),
    ...scopeLines(findings),
  ]
  // A survey is not a diff: "confirm the evidence" read as "read it all again"
  // made a lead repeat its scout's reads, which is the work the scout saved.
  if (children.length > 0 && children.every(child => child.role === 'scout')) {
    return [
      ...head,
      'Before you plan, dispatch or report:',
      '1. Read each report: findings, anchors, remaining uncertainty. A scout that did not end with `completed` has unfinished work.',
      '2. Spot-check only the anchors your plan will rest on (one read or one grep). Do not re-read what the scout read.',
      '3. If a report lacks something the plan needs, ask that scout with `send_message`: it still has the files in its context.',
      '4. Then go on from the report: write or update the plan, or dispatch.',
    ].join('\n')
  }
  const steps = [
    'Read each handoff report: STATUS, CHECKS, DEVIATIONS, BLOCKERS.',
    'Confirm the evidence cheaply yourself (the diff, one command). A child that did not end with `completed` has unfinished work.',
    // The tester judges against its brief; the lead is the one who read what the user asked for.
    ...(looked.length === 0 ? [] : [`Look once yourself before you report: a tester has looked at ${looked.join(', ')}. Take one \`web_interact\` screenshot of the changed view in the state the user will use it (1280 wide) and hold it against what the user asked for, and against the reference if they gave one. Where it falls short of the request, that is one follow-up for the worker that built it; say in your report what you saw.`]),
    'Decide per agent: accept · one `send_message` correction · a follow-up or the next task for the same agent (`delegate` with `agent:`) · reassign with a new brief · take over.',
    'Dispatch the next wave, or integrate and report. Record what you accept on the board in that same step (`todo_write`, the row `completed`): the harness has already marked what you dispatch as `in_progress`.',
  ]
  return [
    ...head,
    'Before any new dispatch or report to the user:',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
  ].join('\n')
}

/** The task a board row is for: `T2`, `T2.f1`. */
const rowTask = (content: string): string | undefined => /^\s*(?:\*\*|`)?(T\d+(?:\.f\d+)?)(?![\w.])/.exec(content)?.[1]

/**
 * The board with these tasks under way: their rows `in_progress`, and a row
 * added for a task the board does not list yet (a follow-up). Undefined when
 * that changes nothing.
 */
export function boardStarted(board: readonly TodoItem[] | undefined, tasks: readonly string[], label: string): TodoItem[] | undefined {
  const rows = (board ?? []).map(row => ({ ...row }))
  let changed = false
  for (const task of tasks) {
    const row = rows.find(item => rowTask(item.content) === task)
    if (row === undefined) rows.push({ content: `${task} ${label}`, status: 'in_progress' })
    else if (row.status !== 'in_progress') row.status = 'in_progress'
    else continue
    changed = true
  }
  return changed ? rows : undefined
}

const HIGH_EFFORT = new Set(['xhigh', 'max'])

/**
 * What `/orchestrator on` says about efforts that make every step slow. One
 * session (2026-12-08) ran its tester at xhigh: 15 tool calls took 13.6
 * minutes, under one of them in the tools; a tester at medium in the same
 * session did 14 calls in 3.1. The lead, at xhigh as well, needed three to
 * five minutes from a report to its next dispatch.
 */
export function effortNote(routes: string, leadEffort: string | undefined): string {
  const slow = routes.split(' · ').flatMap(part => {
    const [role, route] = part.trim().split(' ')
    const effort = route === undefined ? undefined : /:([a-z]+)$/.exec(route)?.[1]
    return role !== undefined && effort !== undefined && HIGH_EFFORT.has(effort) ? [`${role} at ${effort}`] : []
  })
  if (leadEffort !== undefined && HIGH_EFFORT.has(leadEffort)) slow.push(`the lead at ${leadEffort}`)
  if (slow.length === 0) return ''
  return `\nEffort: ${slow.join(', ')}. At that level every step waits on the model's reasoning, and a run is hundreds of steps (one measured tester: about 50 s a step at xhigh, another at medium about 13 s). Unless the task needs it, medium or high is enough: \`subagent.thinking\` in the Ceulen settings for a role, the effort picker for the lead.`
}

function sessionId(agent: unknown): string | undefined {
  const id = (agent as Partial<AgentLike> | undefined)?.session?.id
  return id === undefined ? undefined : String(id)
}

/** Roles that only read: they may run before the user has approved the plan. */
const EARLY_ROLES = new Set(['scout', 'planner', 'reviewer'])

/**
 * Plan tasks a board marks as started or done, among those that wait for the
 * user's approval (every owner but the read-only roles). Rows that name no
 * plan task are the lead's own notes.
 */
export function startedEarly(todos: unknown, rows: readonly PlanTask[]): string[] {
  if (!Array.isArray(todos)) return []
  const started = new Set<string>()
  for (const todo of todos as { content?: unknown; status?: unknown }[]) {
    if (typeof todo?.content !== 'string' || todo.status === undefined || todo.status === 'pending') continue
    const id = /\bT\d+\b/.exec(todo.content)?.[0]
    const task = id === undefined ? undefined : rows.find(row => row.id === id)
    // The owner cell is a role, often with its route after it.
    if (task !== undefined && !EARLY_ROLES.has(ownerRole(task))) started.add(task.id)
  }
  return [...started]
}

/** V1 recognizes a single unambiguous test command, not arbitrary shell prose. */
function objectiveCommand(acceptance: string): string | undefined {
  const match = /^`?((?:(?:npm|pnpm|yarn|bun) (?:run )?(?:test|check|lint|typecheck)|(?:npx )?(?:vitest run|jest|pytest)|go test|cargo test|python -m pytest|node --test)(?: [\w./:@=-]+)*?)`?(?: (?:passes|passed|pass|succeeds|exits? 0))?\.?$/i.exec(acceptance.trim())
  return match?.[1]
}

function toolInput(raw: unknown): Record<string, unknown> | undefined {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) as unknown : raw
    return parsed !== null && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    return undefined
  }
}

/** A wave-snapshot store older than this is left over from a process that is gone. */
const STALE_SNAPSHOT_MS = 24 * 60 * 60 * 1_000
/** Copies of a lead nobody has used for this long are removed. */
const STALE_COPY_MS = 14 * 24 * 60 * 60 * 1_000
/** Roles that write files: only they can be given a copy of their own. */
const WRITERS = new Set(['worker', 'tester'])

/** A name an agent can have: DSH's own rule, checked here so the refusal says what to write. */
const AGENT_NAME = /^[a-z][a-z0-9-]{0,31}$/

/** The task a team message opens with: `[T3] …`, `[T3.f1 · fix] …`. */
const MESSAGE_TAG = /^\s*\[\s*(T\d+(?:\.f\d+)?)\b/

/**
 * The line that opens every message the harness delivers to an agent, so a
 * busy agent can tell at once which task a message belongs to and who sent it.
 */
export const teamHeader = (task: string | undefined, kind: string, from: 'lead' | 'harness'): string => `[${task === undefined ? '' : `${task} · `}${kind} · from ${from}]`

/** How often the team is checked for agents that went quiet. */
const WATCH_MS = 30_000

/** DSH has no free slot for another running agent. */
const poolFull = (error: unknown): boolean => (error as { code?: unknown } | undefined)?.code === 'ACTIVATION_LIMIT_REACHED'

const nameTaken = (error: unknown): boolean => (error as { code?: unknown } | undefined)?.code === 'DUPLICATE_AGENT_NAME'

/** A brief on its way to an agent: delivered now, or kept until it can be. */
interface Work {
  readonly leadId: string
  /** The agent it is for; undefined: a new one. */
  childId?: string
  readonly role: string
  name: string
  /** The lead chose that name, so a clash is an error and not a reason to pick another. */
  readonly named: boolean
  readonly label: string
  readonly task: string
  readonly briefed: string
  readonly priority: Priority
  readonly scope?: ScopeRule
  /** A new agent for it gets a copy of the project of its own. */
  readonly isolate?: boolean
  readonly start: TeamCall['start']
  /** A queued start is under way. */
  starting?: boolean
  readonly approval?: string
  readonly customCwd?: boolean
  queuedAt?: number
}

/** What a brief says in one line, for a notice or a tool result. */
const taskTag = (task: string): string | undefined => parseBrief(task).task

/** The agent of `role` that last worked on plan task `base` (T2), follow-ups included. */
export function ownerOf(state: TeamState, base: string, role: string): TeamChild | undefined {
  return [...state.children.values()].reverse().find(child => child.role === role && state.waves.some(wave => wave.entries.some(entry => entry.childId === child.id && (taskOf(state, entry)?.split(' ').some(name => baseTask(name) === base) ?? false))))
}

/** The next free follow-up id on a task: `T2.f1`, then `T2.f2`. */
export function nextFollowUp(state: TeamState, base: string): string {
  const used = state.waves.flatMap(wave => wave.entries.flatMap(entry => (taskOf(state, entry) ?? '').split(' '))).concat((state.board ?? []).map(todo => /^\s*(T\d+\.f\d+)\b/.exec(todo.content)?.[1] ?? ''))
    .flatMap(name => (baseTask(name) === base && isFollowUp(name) ? [Number(/\.f(\d+)$/.exec(name)?.[1] ?? 0)] : []))
  return `${base}.f${Math.max(0, ...used) + 1}`
}

export function installOrchestrator(ctx: PluginContext, options: OrchestratorOptions = {}): Orchestration {
  // Keyed by lead session id; `agent/disposed`, `off` and plugin disposal clear it.
  const leads = new Map<string, Lead>()
  /** Working-tree snapshot taken when a lead's wave opened. */
  const waveTrees = new Map<string, { wave: number; root: string; pending: Promise<{ repo: SnapshotRepo; tree: string } | undefined> }>()
  const snapshotState = (id: string): string => join(ceulenHome(), 'team-snapshots', id.replace(/[^\w.-]/g, '_'))
  team.onWaveOpen = (id, wave) => {
    const cwd = leads.get(id)?.agent.session?.header?.cwd
    if (typeof cwd !== 'string' || cwd === '') return
    const pending = (async () => {
      const repo = await openSnapshotRepo(cwd, snapshotState(id))
      const tree = repo === undefined ? undefined : await snapshotTree(repo)
      if (repo !== undefined && tree === undefined) logLine('subagent', `no working-tree snapshot for wave ${wave}: ${repo.problem ?? 'git did not finish'}`)
      const held = waveTrees.get(id)
      if (repo !== undefined && held !== undefined && held.wave === wave) held.root = repo.root
      return repo === undefined || tree === undefined ? undefined : { repo, tree }
    })().catch(() => undefined)
    waveTrees.set(id, { wave, root: cwd, pending })
  }
  ctx.effect(() => () => {
    team.onWaveOpen = undefined
    waveTrees.clear()
  }, 'ceulen orchestrator wave snapshots')
  // A lead that ended with its process leaves its snapshot store behind. A
  // store nothing wrote to for a day belongs to no running wave.
  void (async () => {
    const home = join(ceulenHome(), 'team-snapshots')
    for (const dir of await readdir(home).catch(() => [] as string[])) {
      const path = join(home, dir)
      const age = Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? Date.now())
      if (age > STALE_SNAPSHOT_MS) await rm(path, { recursive: true, force: true }).catch(() => undefined)
    }
    pruneBoards()
    // An agent's copy outlives its run for a follow-up; one nobody touched for two weeks has no agent left.
    const copies = join(ceulenHome(), 'team-copies')
    for (const dir of await readdir(copies).catch(() => [] as string[])) {
      const path = join(copies, dir)
      const age = Date.now() - ((await stat(path).catch(() => undefined))?.mtimeMs ?? Date.now())
      if (age > STALE_COPY_MS) await rm(path, { recursive: true, force: true }).catch(() => undefined)
    }
  })()

  const limits = (): TeamLimits & { compactAt: number; copyLinks: readonly string[] } => {
    try {
      const settings = loadSettingsSync().subagent.team
      return { stallMs: settings.stallMinutes * 60_000, deliverMs: settings.deliverSeconds * 1_000, longCalls: settings.longCalls, compactAt: settings.compactAt, copyLinks: settings.copyLinks }
    } catch {
      return { stallMs: 6 * 60_000, deliverMs: 120_000, longCalls: 40, compactAt: 0.5, copyLinks: ['node_modules'] }
    }
  }

  /**
   * A note from the harness to the lead. `wake`: it arrives outside the turn
   * that a settlement notice starts, so it has to start one itself; left in
   * the inbox it would sit there until something else woke the lead.
   */
  const notify = (lead: Lead, text: string, summary: string, wake = false): void => {
    const message = {
      id: randomUUID(),
      role: 'user' as const,
      content: [{ type: 'text' as const, text }],
      // Never source.kind 'user': that would fake a human prompt.
      source: { kind: 'ceulen-orchestrator', form: 'notice', summary },
    }
    if (wake) lead.agent.steer(message)
    else lead.agent.inject(message)
  }

  // The board file: the ledger and what the mode knows about the lead, written a moment after either changes.
  const record = (lead: Lead): LeadRecord => ({
    ...(lead.planPath === undefined ? {} : { planPath: lead.planPath }),
    ...(lead.approved === undefined ? {} : { approved: lead.approved }),
    ...(lead.approvedTasks === undefined ? {} : { approvedTasks: lead.approvedTasks }),
    ...(lead.approvedText === undefined ? {} : { approvedText: lead.approvedText }),
    ...(lead.approvedPath === undefined ? {} : { approvedPath: lead.approvedPath }),
    contractDirs: [...lead.contractDirs],
    takenOver: [...lead.takenOver],
  })
  const save = (id: string): void => {
    const lead = leads.get(id)
    const snapshot = team.snapshot(id)
    if (lead === undefined || snapshot === undefined) return
    const state = team.get(id)
    if (state && lead.history) lead.history.save(routingSamples(state))
    try {
      saveBoard(id, { version: 1, savedAt: Date.now(), team: snapshot, lead: record(lead) })
    } catch (error) {
      logLine('subagent', `team board not saved: ${errorMessage(error)}`)
    }
  }
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  const stopSaving = team.subscribe(() => {
    if (saveTimer !== undefined || leads.size === 0) return
    saveTimer = setTimeout(() => {
      saveTimer = undefined
      for (const id of leads.keys()) save(id)
    }, 400)
    saveTimer.unref?.()
  })

  const treeCheck = async (id: string, started: { pending: Promise<{ repo: SnapshotRepo; tree: string } | undefined> }, wave: readonly CheckpointRow[], cwd: string | undefined): Promise<void> => {
    try {
      const start = await started.pending
      if (start === undefined) return
      const end = await snapshotTree(start.repo)
      if (end === undefined) return
      const actual = (await treeChanges(start.repo, start.tree, end)).map(change => change.path)
      const missing = unreported(actual, wave, cwd, start.repo.root)
      if (missing.length === 0) return
      const lead = leads.get(id)
      if (lead === undefined) return
      const silent = wave.filter(child => child.changed === undefined && child.scope?.readOnly !== true)
      // The comparison needs git, so this lands after the checkpoint's turn may have ended.
      notify(lead, treeNotice(missing, silent), `scope: ${missing.length} unreported`, true)
      logLine('subagent', `orchestrator scope check: ${missing.length} changed file(s) in no report`)
    } catch (error) {
      logLine('subagent', `working-tree scope check failed: ${errorMessage(error)}`)
    }
  }
  // A child can end before `startActivation` hands its id back.
  type EndInfo = { id?: unknown; stopReason?: unknown; lastAssistantMessage?: unknown }
  const endedEarly = new Map<string, EndInfo>()
  const earlyEvents = new Map<string, Array<() => void>>()
  const buffer = (id: string, replay: () => void): void => {
    if (!starting.size || (earlyEvents.size >= 64 && !earlyEvents.has(id))) return
    const events = earlyEvents.get(id) ?? []
    if (events.length < 128) events.push(replay)
    earlyEvents.set(id, events)
  }
  // The transport failure that ended a child's last turn, by child id.
  const cut = new Map<string, string>()
  // How often each child was resumed after such a failure.
  const revived = new Map<string, number>()
  // Queued work by queue id; the ledger holds what the panel shows of it.
  const waiting = new Map<string, Work>()
  // The brief an agent was interrupted for, by child id, until its run stops.
  const interrupts = new Map<string, Work>()
  // The full brief each agent is on, and the one it was pulled off: a parked task is handed back whole.
  const briefs = new Map<string, string>()
  const parkedBriefs = new Map<string, string>()
  // Agents a brief is on its way to: a second one waits its turn.
  const delivering = new Set<string>()
  // Agents whose history is compacted at their next step, before a new task.
  const compacting = new Set<string>()
  // A lead's `send_message` between the gate and its result, by call id.
  const sends = new Map<string, { childId: string; kind: 'fix' | 'answer'; messageId: string }>()
  // Briefs whose new agent is being started: not in the ledger yet, but already writing where their scope says.
  const starting = new Set<Work>()
  // Agents whose copy is being merged into the project: their wave's checkpoint waits for it.
  const merging = new Set<string>()
  // What those merges did, by lead, for the next checkpoint notice.
  const mergeNotes = new Map<string, string[]>()
  // One merge into a project at a time.
  const mergeChain = new Map<string, Promise<unknown>>()
  const copyHome = (leadId: string): string => join(ceulenHome(), 'team-copies', leadId.replace(/[^\w.-]/g, '_'))
  // Footer indicator, through the native tuiStatus seam.
  let paintFooter = (_on: boolean): void => {}
  // Only the lead whose state the footer reflects may clear it.
  let shown: string | undefined
  ctx.inject(['tuiStatus'], child => {
    paintFooter = AsyncResource.bind((on: boolean) => {
      try {
        child.get('tuiStatus', false)?.setField?.('ceulen:orchestrator', on ? 'Orchestrator' : undefined, {
          slot: 'left-tail', tone: 'accent',
        })
      } catch {
        // Optional display: coordination also works in headless profiles.
      }
    })
  })
  const leadOf = (agent: unknown): Lead | undefined => {
    const id = sessionId(agent)
    return id === undefined ? undefined : leads.get(id)
  }
  const forget = (state: TeamState | undefined): void => {
    for (const item of state?.queue ?? []) waiting.delete(item.id)
    for (const childId of state?.children.keys() ?? []) {
      interrupts.delete(childId)
      delivering.delete(childId)
      compacting.delete(childId)
      briefs.delete(childId)
      parkedBriefs.delete(childId)
    }
  }
  const deactivate = (agent: unknown): void => {
    const id = sessionId(agent)
    if (id === undefined || !leads.has(id)) return
    // The board outlives the mode: turned on again in this session, the team is still there.
    save(id)
    forget(team.get(id))
    leads.delete(id)
    team.close(id)
    waveTrees.delete(id)
    void rm(snapshotState(id), { recursive: true, force: true }).catch(() => undefined)
    if (shown !== id) return
    shown = undefined
    paintFooter(false)
  }
  const checkpoint = (id: string, wake = false): void => {
    const lead = leads.get(id)
    // A copy on its way into the project: the notice waits until it says what the merge did.
    if ([...merging].some(childId => team.leadOfChild(childId)?.leadId === id)) return
    const wave = lead === undefined ? undefined : team.checkpoint(id, Date.now())
    if (lead === undefined || wave === undefined) return
    const copies = mergeNotes.get(id) ?? []
    mergeNotes.delete(id)
    const count = team.get(id)?.checkpoints ?? 0
    const cwd = lead.agent.session?.header?.cwd
    const started = waveTrees.get(id)
    waveTrees.delete(id)
    let findings: string[] = []
    // The views a tester's look has just settled: the lead takes one look of its own before it reports.
    let seen: string[] = []
    try {
      // A look by a tester or reviewer settles what was waiting; a worker's change after it waits again.
      lead.unseenUi ??= new Map()
      const unseen = lead.unseenUi
      if (wave.some(child => child.role !== 'worker' && child.looked === true)) {
        seen = [...unseen.values()].flat()
        unseen.clear()
      }
      findings = [...reportFindings(wave, cwd, started?.root), ...checkFindings(wave), ...uiFindings(wave, unseen), ...verdictFindings(lead, wave)]
      for (const child of wave) {
        const ui = child.role === 'worker' ? uiFiles(child.changed) : []
        if (ui.length > 0) unseen.set(child.name ?? child.label, ui)
      }
    } catch (error) {
      logLine('subagent', `scope check failed: ${errorMessage(error)}`)
    }
    try {
      notify(lead, checkpointText(wave, findings, copies, [...new Set(seen)].slice(0, 6)), `checkpoint: ${wave.length} settled`, wake)
      logLine('subagent', `orchestrator checkpoint ${count}: ${wave.map(child => `${child.role} ${child.state}`).join(', ')}${findings.length === 0 ? '' : ` · ${findings.length} finding(s)`}`)
    } catch (error) {
      logLine('subagent', `orchestrator checkpoint failed: ${errorMessage(error)}`)
    }
    // The reports are a child's word; the working tree is what happened. The
    // comparison needs git, so it follows as its own notice, and only when
    // the tree holds a change no report names.
    if (started !== undefined && started.wave === wave[0]?.wave) void treeCheck(id, started, wave, cwd)
  }
  /**
   * A child whose reply was cut by the transport runs again instead of
   * settling as failed. False when there is nothing to resume it with, or it
   * was resumed twice already: then it settles like any other failure.
   */
  const revive = (childId: string, failure: string): boolean => {
    const state = team.leadOfChild(childId)
    const lead = state === undefined ? undefined : leads.get(state.leadId)
    const child = state?.children.get(childId)
    const resume = options.resume
    const before = revived.get(childId) ?? 0
    if (state === undefined || lead === undefined || child === undefined || resume === undefined || before >= MAX_REVIVES) return false
    revived.set(childId, before + 1)
    logLine('subagent', `orchestrator resumed ${child.role} ${childId} after: ${failure}`)
    void Promise.resolve()
      .then(() => resume(lead.agent, childId, `Harness notice, not from your lead: the connection to your model provider broke while you were replying (${failure}). That reply was lost and your lead received nothing from it. Your context is intact. Go on from where you stopped; if you were sending your result, send it again in full.`))
      .then(() => {
        // The host has already told the lead that this child failed; this one says it is not over.
        notify(lead, `Team notice: ${agentName(child)} (${child.role} · ${child.label}) lost its provider connection in the middle of a reply (${failure}); that is the failure you were just told about. It has been resumed with its context intact (${before + 1} of ${MAX_REVIVES} resumes) and needs nothing from you: do not redo its work and do not dispatch a replacement. Its result, or another failure, arrives with the checkpoint.`, `resumed: ${child.role}`, true)
      }, (error: unknown) => {
        // Nothing woke it: it is a failed child after all, and no host notice will say so again.
        logLine('subagent', `orchestrator resume failed for ${childId}: ${errorMessage(error)}`)
        if (team.settle(childId, 'error', Date.now()) !== undefined) checkpoint(state.leadId, true)
      })
      .catch((error: unknown) => logLine('subagent', `orchestrator resume notice failed: ${errorMessage(error)}`))
    return true
  }

  /**
   * The name of the agent whose work writes where this scope writes: one that
   * is running, or one that is being started right now. The `delegate` calls
   * of one step run side by side, so the second of two writers in the same
   * files is checked before the first is in the ledger (seen live 2026-12-01:
   * both started and wrote the same file).
   */
  const writerIn = (state: TeamState, scope: ScopeRule | undefined, except: string | undefined, self?: Work): string | undefined => {
    if (scope === undefined || scope.readOnly) return undefined
    const cwd = leads.get(state.leadId)?.agent.session?.header?.cwd
    for (const entry of runningEntries(state)) {
      if (entry.childId === except) continue
      const other = state.children.get(entry.childId)
      // An agent in its own copy writes nothing here until it hands off.
      if (other !== undefined && other.copy === undefined && scopesOverlap(scope, other.scopeRule, cwd)) return agentName(other)
    }
    for (const other of starting) {
      if (other !== self && other.leadId === state.leadId && other.isolate !== true && scopesOverlap(scope, other.scope, cwd)) return other.name
    }
    return undefined
  }

  /** The next free `<role>-<n>` on this team, or the name the lead asked for. */
  const nameFor = (state: TeamState, role: string, wanted: string | undefined, skip = 0): string => {
    const taken = new Set<string | undefined>([...[...state.children.values()].map(child => child.name), ...state.queue.map(item => item.name), ...[...starting].filter(work => work.leadId === state.leadId).map(work => work.name)])
    if (wanted !== undefined) {
      if (!AGENT_NAME.test(wanted) || wanted === 'lead') throw new Error(`"${wanted}" cannot be an agent's name: use 1-32 lower-case letters, digits or hyphens, starting with a letter (worker-tax, tester-1).`)
      if (taken.has(wanted)) throw new Error(`${wanted} is already on this team. To give that agent another task, pass \`agent: "${wanted}"\` instead of \`name\`.`)
      return wanted
    }
    let ordinal = 1 + skip
    while (taken.has(`${role}-${ordinal}`)) ordinal++
    return `${role}-${ordinal}`
  }

  /** What an agent has done on this team so far: the part of its memory the harness can vouch for. */
  const carried = (state: TeamState, child: TeamChild, lead: Lead): string => {
    const done = state.waves.flatMap(wave => wave.entries.filter(entry => entry.childId === child.id && entry.state !== 'running')).map(entry => {
      const report = entry.report ?? {}
      const files = report.changed === undefined || report.changed.length === 0 ? '' : `; changed ${report.changed.slice(0, 12).join(', ')}`
      return `- ${taskOf(state, entry) ?? 'task'} · ${entry.label ?? child.label}: ${report.status ?? entry.state}${files}`
    })
    const cwd = lead.agent.session?.header?.cwd
    return [
      'Your history was compacted before this task to free context. The harness kept this record of your work on the team, which is exact:',
      ...(done.length === 0 ? ['- (no finished task yet)'] : done),
      ...(state.plan === undefined ? [] : [`Plan: ${state.plan.path}`]),
      ...(state.contract === undefined ? [] : [`Contract: ${state.contract}`]),
      ...(cwd === undefined ? [] : [`Working directory: ${cwd}`]),
      'Read a file again before you edit it: the summary of your earlier steps does not hold file contents.',
    ].join('\n')
  }

  /** What an agent in its own copy has to know about it. */
  const copyNote = (copy: TeamCopy, project: string): string => [
    'Your own copy of the project.',
    `You work in ${copy.cwd}, a copy made for you so that another agent can change the same files at the same time. The project itself is at ${project}.`,
    `- Edit files and run checks only inside your copy. A path in this brief means that path in your copy, also when it is written out in full under ${project}.`,
    '- When you hand off, the harness merges what you changed into the project. Do not write into the project directory yourself. A commit is not needed: the files as they are on disk are what is merged.',
    '- Report the files you changed by their path relative to your working directory.',
  ].join('\n')

  /** Merge a settled agent's copy into the project and keep what happened for the checkpoint. */
  const mergeBack = async (leadId: string, child: TeamChild, stop: string): Promise<void> => {
    const copy = child.copy
    if (copy === undefined) return
    const name = agentName(child)
    const notes = mergeNotes.get(leadId) ?? []
    mergeNotes.set(leadId, notes)
    if (stop !== 'completed') {
      notes.push(`${name}: its run ended as ${stop}, so nothing was merged. Its copy (${copy.cwd}) is kept as it is.`)
      return
    }
    const mine = (mergeChain.get(leadId) ?? Promise.resolve()).then(() => mergeCopy(copy, name))
    mergeChain.set(leadId, mine.catch(() => undefined))
    const outcome = await mine
    team.copied(child.id)
    const some = (paths: readonly string[]): string => `${paths.slice(0, 8).join(', ')}${paths.length > 8 ? `, +${paths.length - 8} more` : ''}`
    const files = (count: number): string => `${count} ${count === 1 ? 'file' : 'files'}`
    if (outcome.failed !== undefined) notes.push(`${name}: its copy could not be merged (${outcome.failed}). ${outcome.merged.length === 0 ? 'Nothing' : files(outcome.merged.length)} went into the project; the rest of its work is still in ${copy.cwd}.`)
    else if (outcome.conflicts.length === 0) notes.push(outcome.merged.length === 0 ? `${name}: changed nothing in its copy, so there was nothing to merge.` : `${name}: ${files(outcome.merged.length)} merged into the project (${some(outcome.merged)}).`)
    else {
      const task = child.brief.task === undefined ? 'T<n>' : baseTask(child.brief.task.split(' ')[0]!)
      const marked = outcome.conflicts.filter(conflict => conflict.marked).map(conflict => conflict.path)
      const kept = outcome.conflicts.filter(conflict => conflict.kept !== undefined)
      notes.push([
        `${name}: ${files(outcome.conflicts.length)} NOT merged, the project keeps its own version: ${outcome.conflicts.slice(0, 8).map(conflict => `${conflict.path} (${conflict.why})`).join('; ')}${outcome.conflicts.length > 8 ? `; +${outcome.conflicts.length - 8} more` : ''}.`,
        outcome.merged.length === 0 ? 'Nothing else was merged.' : `${files(outcome.merged.length)} merged (${some(outcome.merged)}).`,
        marked.length === 0 ? '' : `Its copy now sits on the current project and holds ${some(marked)} with conflict markers.`,
        kept.length === 0 ? '' : `Its version of ${kept.map(conflict => `${conflict.path} is saved at ${conflict.kept}`).join('; ')}.`,
        `Until this is resolved the project lacks that part of ${name}'s work, so do not start a test or review of it. Give ${name} a follow-up to resolve it (\`delegate\` with \`agent: "${name}"\` and \`Plan: ${task}.f<n>\`): its next handoff merges the result.`,
      ].filter(part => part !== '').join(' '))
    }
    logLine('subagent', `orchestrator merged the copy of ${name}: ${outcome.merged.length} file(s) in, ${outcome.conflicts.length} conflict(s)${outcome.failed === undefined ? '' : ` · failed: ${outcome.failed}`}`)
  }

  /**
   * The board follows a dispatch by itself. A lead spent a step of its own on
   * each of these updates (18 in one session, 2026-12-08, about six minutes),
   * and a follow-up had no row until the lead wrote one.
   */
  const markStarted = (work: Work): void => {
    const lead = leads.get(work.leadId)
    const state = team.get(work.leadId)
    if (lead === undefined || state === undefined) return
    const todos = boardStarted(state.board, briefTasks(work.task), work.label)
    if (todos === undefined) return
    // The ledger first: the `delegate` calls of one step run side by side, and the next one builds on this board.
    team.board(work.leadId, { todos })
    try {
      lead.agent.session.append?.('todo/write', { todos })
    } catch (error) {
      logLine('subagent', `orchestrator board not updated: ${errorMessage(error)}`)
    }
  }

  /** Give an idle agent of the team its next task. Announced in the ledger first, taken back if delivery fails. */
  const deliver = async (work: Work): Promise<{ compacted: boolean }> => {
    const lead = leads.get(work.leadId)
    const state = team.get(work.leadId)
    const child = work.childId === undefined ? undefined : state?.children.get(work.childId)
    const send = options.resume
    if (lead === undefined || state === undefined || child === undefined) throw new Error('that agent is no longer on this team')
    if (send === undefined) throw new Error('this host cannot message a child')
    const full = contextShare(child)
    const compact = limits().compactAt > 0 && full !== undefined && full >= limits().compactAt
    const tag = taskTag(work.task)
    // Its copy starts the task from the project as it stands, unless it still holds work of its own.
    if (child.copy !== undefined) {
      try {
        if (await refreshCopy(child.copy)) team.copied(child.id)
      } catch (error) {
        logLine('subagent', `orchestrator copy of ${agentName(child)} not refreshed: ${errorMessage(error)}`)
      }
    }
    const unmerged = child.copy?.conflicts ?? []
    const text = [
      teamHeader(tag, 'task', 'lead'),
      `New task for you, ${agentName(child)}. What you learned on your earlier tasks stays with you: build on it.`,
      ...(child.copy === undefined ? [] : [unmerged.length === 0
        ? `You still work in your own copy (${child.copy.cwd}). It was set to the project as it stands now, so read a file again before you edit it.`
        : `You still work in your own copy (${child.copy.cwd}). It sits on the current project, and these files hold conflict markers (<<<<<<< the project … >>>>>>> ${agentName(child)}) where your earlier change and the project's meet: ${unmerged.join(', ')}. Resolve them as part of this task, keeping both intents, and leave no marker behind.`]),
      ...(compact ? ['', carried(state, child, lead)] : []),
      '',
      work.briefed,
    ].join('\n')
    const now = Date.now()
    const messageId = randomUUID()
    team.assign(work.leadId, child.id, work.label, work.task, now)
    // On record before it is handed over: an idle agent takes it into a step before the send call returns.
    team.sent(work.leadId, { id: messageId, childId: child.id, ...(tag === undefined ? {} : { task: tag }), kind: 'task', text: work.label, at: now })
    if (compact) compacting.add(child.id)
    try {
      await send(lead.agent, child.id, text)
      briefs.set(child.id, work.briefed)
      markStarted(work)
      logLine('subagent', `orchestrator gave ${agentName(child)} its next task${tag === undefined ? '' : ` ${tag}`}${compact ? ` (context ${Math.round((full ?? 0) * 100)}%: compacting first)` : ''}`)
      return { compacted: compact }
    } catch (error) {
      compacting.delete(child.id)
      team.unsent(work.leadId, messageId)
      team.retract(child.id)
      throw error
    }
  }

  /** Start a new agent for this work; a name the tree already holds from before a restart is stepped over. */
  const startNew = async (work: Work): Promise<string> => {
    const state = team.get(work.leadId)
    if (state === undefined) throw new Error('orchestrator mode is off')
    // From here its name is taken and its files are being written, as far as the next call of this step can tell.
    starting.add(work)
    let copy: TeamCopy | undefined
    if (work.isolate === true) {
      const cwd = leads.get(work.leadId)?.agent.session?.header?.cwd
      try {
        if (typeof cwd !== 'string' || cwd === '') throw new Error('this session has no working directory')
        copy = await createCopy(cwd, join(copyHome(work.leadId), `${work.name}-${randomUUID().slice(0, 8)}`), limits().copyLinks)
      } catch (error) {
        starting.delete(work)
        throw new Error(`No copy of the project could be made for ${work.name}: ${errorMessage(error)}. Dispatch it without \`isolate\`: it then waits behind the agent that is writing those files.`)
      }
      logLine('subagent', `orchestrator copy for ${work.name}: ${copy.root}`)
    }
    const briefed = copy === undefined ? work.briefed : `${work.briefed}\n\n---\n\n${copyNote(copy, leads.get(work.leadId)?.agent.session?.header?.cwd ?? copy.origin)}`
    // Capture one dispatch-time settings snapshot for both selection and request construction.
    let started = false
    try {
      const lead = leads.get(work.leadId)
      if (!lead || team.get(work.leadId) !== state) throw new Error('orchestrator mode is off')
      if (work.approval && (work.approval !== lead.approved || !approvedOnDisk(lead))) throw new Error('Plan changed before activation; approve it and dispatch again.')
      const settings = loadSettingsSync()
      const adaptive = settings.subagent.team.adaptive
      const resolution = resolveRole(work.role, settings.subagent)
      const defaultRoute = resolution?.route ? describeRoute(resolution) : undefined
      const header = lead.agent.session.header as { cwd?: string; agentPreset?: string } | undefined
      const preset = settings.subagent.presets[work.role] ?? header?.agentPreset
      const tasks = briefTasks(work.task)
      const approved = work.approval && lead.approvedText ? readPlan(lead.approvedText) : undefined
      const row = approved?.rows.find(row => row.id === tasks[0])
      const allowedScope = row?.scope && parseScope(`Scope: ${row.scope}`)
      const check = objectiveCommand(parseBrief(work.task).acceptance ?? '')
      const eligible = work.role === 'worker' && !work.customCwd && tasks.length === 1 && !isFollowUp(tasks[0]!) &&
        approved !== undefined && approved.hash === work.approval && row?.routing === 'routine' && ownerRole(row) === 'worker' &&
        !!work.scope?.allow.length && !!allowedScope && !allowedScope.readOnly && outside(work.scope, allowedScope, header?.cwd).length === 0 &&
        routineSafe(work.task) && !UI_SCOPE.test(work.task) && (work.task.match(/\bT\d+(?:\.f\d+)?\b/gi)?.length === 1) &&
        !!check && approved.criteria.some(c => objectiveCommand(c.text) === check) &&
        !state.waves.some(wave => wave.plan === state.planRound && wave.entries.some(entry => taskOf(state, entry)?.split(' ').includes(tasks[0]!)))
      if (adaptive.mode !== 'off' && !lead.history && header?.cwd) {
        try { lead.history = new RoutingHistory(header.cwd, work.leadId) } catch { /* Unknown workspace: default. */ }
      }
      const history = lead.history
      const workspace = history?.workspace
      const choice = chooseRoute({
        mode: adaptive.mode, allow: adaptive.allow.worker, defaultRoute, preset, workspace,
        samples: eligible && adaptive.mode !== 'off' ? history?.samples(routingSamples(state)) ?? [] : [],
        role: work.role, eligible,
      })
      let alternative = choice.chosen
      let retried = false
      for (let attempt = 0; ; attempt++) {
        const at = Date.now()
        // Validate before entering the activation catch: a bad brief is not a provider failure.
        const route = alternative?.route ?? defaultRoute ?? agentRoute(lead.agent)
        const delivery = flashBrief(work.role, route, work.task, briefed, approved, header?.cwd)
        let childId: string
        try {
          const override = alternative && { provider: alternative.provider, model: alternative.model, reasoningEffort: alternative.effort }
          childId = await work.start(work.role, work.name, delivery, copy?.cwd, override, settings)
          started = true
        } catch (error) {
          if (!work.named && nameTaken(error) && attempt < 20) {
            work.name = nameFor(state, work.role, undefined, attempt + 1)
            continue
          }
          if (alternative && !poolFull(error) && !nameTaken(error)) {
            state.failedStarts ??= []
            state.failedStarts.push({ run: runKey(work.leadId, randomUUID(), at), workspace, preset, route: alternative.route,
              role: work.role, startedAt: at, fresh: true, routine: true, evaluated: true, attemptedFailure: true, availabilityFail: true, failure: 'activation' })
            if (state.failedStarts.length > 200) state.failedStarts.shift()
            save(work.leadId)
            if (error instanceof BeforeActivation) {
              retried = true
              alternative = undefined
              continue
            }
            // A lost acknowledgement is not evidence that no child exists.
            started = true
          }
          throw error
        }
        // Registration is deliberately outside the launch catch: never retry it as a new child.
        const routing: TeamRouting = {
          route: alternative?.route ?? defaultRoute ?? '', defaultRoute, mode: adaptive.mode, eligible, fresh: true, routine: eligible,
          workspace, preset, verified: false, queueMs: work.queuedAt === undefined ? 0 : at - work.queuedAt,
          pinned: adaptive.mode === 'observe' && settings.subagent.models[work.role] === defaultRoute,
          reason: retried ? 'local preparation failed before activation; used default' : history?.unavailable ? 'history unavailable; used default' : choice.reason,
        }
        team.dispatch(work.leadId, childId, work.role, work.label, work.task, at, undefined, { name: work.name, copy, routing })
        work.childId = childId
        briefs.set(childId, delivery)
        markStarted(work)
        const buffered = earlyEvents.get(childId)
        earlyEvents.delete(childId)
        for (const replay of buffered ?? []) replay()
        const ended = endedEarly.get(childId)
        endedEarly.delete(childId)
        if (ended) finishChild(ended)
        return childId
      }
    } finally {
      starting.delete(work)
      if (!starting.size) earlyEvents.clear()
      if (!started) {
        if (copy !== undefined) void dropCopy(copy.dir).catch(() => undefined)
        setTimeout(() => drain(work.leadId), 0).unref?.()
      }
    }
  }

  const enqueue = (work: Work, reason: 'busy' | 'pool' | 'overlap', behind?: string): string => {
    const tag = taskTag(work.task)
    work.queuedAt = Date.now()
    const queued = team.enqueue(work.leadId, {
      ...(work.childId === undefined ? {} : { childId: work.childId }), name: work.name, role: work.role, label: work.label,
      ...(tag === undefined ? {} : { task: tag }), priority: work.priority, queuedAt: Date.now(), reason, ...(behind === undefined ? {} : { behind }),
    })
    if (queued === undefined) throw new Error('orchestrator mode is off')
    waiting.set(queued.id, work)
    logLine('subagent', `orchestrator queued ${queued.id} for ${work.name}${tag === undefined ? '' : ` ${tag}`}: ${reason}`)
    return queued.id
  }

  /** A queued brief that could not be delivered: the lead has to know, nothing else will tell it. */
  const undelivered = (work: Work, error: unknown): void => {
    const lead = leads.get(work.leadId)
    logLine('subagent', `orchestrator queued work for ${work.name} not delivered: ${errorMessage(error)}`)
    if (lead !== undefined) notify(lead, `Team notice: the queued brief "${work.label}"${taskTag(work.task) === undefined ? '' : ` (${taskTag(work.task)})`} for ${work.name} could not be delivered: ${errorMessage(error)}. It is no longer queued. Dispatch it again, to that agent or a new one.`, `not delivered: ${work.name}`, true)
  }

  /** Deliver every queued brief whose agent is free, whose files are free, and for which a slot is free. */
  const drain = (leadId: string): void => {
    const state = team.get(leadId)
    if (state === undefined) return
    for (const item of [...state.queue]) {
      const work = waiting.get(item.id)
      if (work === undefined) {
        team.dequeue(leadId, item.id)
        continue
      }
      if (work.starting === true) continue
      const target = work.childId
      if (target !== undefined && (delivering.has(target) || interrupts.has(target) || childState(state, target) === 'running' || state.waves.some(wave => wave.entries.some(entry => entry.childId === target && entry.state === 'paused')))) continue
      if (work.isolate !== true && (target === undefined || state.children.get(target)?.copy === undefined) && writerIn(state, work.scope, target, work) !== undefined) continue
      if (target !== undefined) {
        team.dequeue(leadId, item.id)
        waiting.delete(item.id)
        delivering.add(target)
        void deliver(work)
          .catch((error: unknown) => {
            if (poolFull(error)) enqueue(work, 'pool')
            else undelivered(work, error)
          })
          .finally(() => {
            delivering.delete(target)
            checkpoint(leadId, true)
          })
        continue
      }
      work.starting = true
      void startNew(work)
        .then(() => {
          team.dequeue(leadId, item.id)
          waiting.delete(item.id)
        }, (error: unknown) => {
          work.starting = false
          if (poolFull(error)) return
          team.dequeue(leadId, item.id)
          waiting.delete(item.id)
          undelivered(work, error)
        })
        .finally(() => checkpoint(leadId, true))
    }
  }

  /** The run an agent was pulled off goes on, now that the task it was pulled off for is reported. */
  const resumeParked = (leadId: string, childId: string): boolean => {
    const lead = leads.get(leadId)
    const state = team.get(leadId)
    const send = options.resume
    if (lead === undefined || state === undefined || send === undefined) return false
    const entry = team.unpause(childId, Date.now())
    if (entry === undefined) return false
    const child = state.children.get(childId)!
    const task = entry.brief?.task
    // A tester put back with "continue from where you stopped" reported the cut-off suite as lost and did not run it again (seen live 2026-12-01).
    const whole = parkedBriefs.get(childId)
    parkedBriefs.delete(childId)
    if (whole !== undefined) briefs.set(childId, whole)
    const text = [
      teamHeader(task, 'resume', 'harness'),
      `The task you were given in between is reported. Go back to ${task ?? 'the task you were on before it'} (${entry.label ?? child.label}), which was stopped for it.`,
      'Whatever was running at that moment (a command, a test run, an edit in progress) was cut off, and its output is lost: do that step again. Do not wait for it and do not report it as missing. What you had finished before it still stands.',
      whole === undefined
        ? `Its brief is earlier in your context${entry.brief?.goal === undefined ? '' : ` (Goal: ${entry.brief.goal})`}. End with its handoff report.`
        : `Its brief again, in full:\n\n${whole}`,
    ].join('\n')
    const messageId = randomUUID()
    team.sent(leadId, { id: messageId, childId, ...(task === undefined ? {} : { task }), kind: 'resume', text: entry.label ?? child.label, at: Date.now() })
    void Promise.resolve()
      .then(() => send(lead.agent, childId, text))
      .then(() => {
        logLine('subagent', `orchestrator resumed the parked task${task === undefined ? '' : ` ${task}`} of ${agentName(child)}`)
      }, (error: unknown) => {
        logLine('subagent', `orchestrator could not resume the parked task of ${childId}: ${errorMessage(error)}`)
        team.unsent(leadId, messageId)
        team.settle(childId, 'error', Date.now())
        notify(lead, `Team notice: ${agentName(child)} could not be put back on ${task ?? 'its paused task'} (${errorMessage(error)}). That task is unfinished: give it to that agent again or to another one.`, `not resumed: ${agentName(child)}`, true)
        checkpoint(leadId, true)
      })
    return true
  }

  // The plan file as it stands, mirrored into the ledger for the panel and `status`.
  const syncPlan = (lead: Lead, id: string, cwd: string): void => {
    if (lead.planPath === undefined) return
    let text: string
    try {
      text = readFileSync(lead.planPath, 'utf8')
    } catch {
      team.setPlan(id, undefined)
      return
    }
    const plan = readPlan(text)
    team.setPlan(id, {
      path: relative(cwd, lead.planPath) || lead.planPath,
      title: plan.title,
      tasks: plan.tasks,
      rows: plan.rows,
      state: lead.approved === plan.hash ? 'approved' : lead.review?.hash !== plan.hash ? 'draft' : lead.review.withUser ? 'review' : 'advisor',
    })
  }
  /** The plan file still holds the text the user approved. */
  const approvedOnDisk = (lead: Lead): boolean => {
    try {
      return lead.planPath !== undefined && readPlan(readFileSync(lead.planPath, 'utf8')).hash === lead.approved
    } catch {
      return false
    }
  }
  /** The lead's plan, complete enough to show the user. Throws with what to write. */
  const loadPlan = (lead: Lead, cwd: string, what: string): LoadedPlan => {
    const none = `Orchestrator mode: ${what} needs a plan the user has approved, and there is no plan file yet.\n${PLAN_SHAPE}\nThen do this step again: the plan is shown to the user for approval.`
    if (lead.planPath === undefined) throw new Error(none)
    let text: string
    try {
      text = readFileSync(lead.planPath, 'utf8')
    } catch {
      throw new Error(none)
    }
    const plan = readPlan(text)
    const shown = relative(cwd, lead.planPath) || lead.planPath
    // A plan the user approved stands as it is, also one written before a heading became required.
    if (plan.missing.length > 0 && lead.approved !== plan.hash) throw Object.assign(new Error(`The plan at ${shown} is not ready to show the user: it lacks ${plan.missing.join(', ')}.\n${PLAN_SHAPE}`), { code: PLAN_INCOMPLETE })
    return { plan, text, shown }
  }
  /** The plan as its file stands, else as the user approved it: what its acceptance criteria are read from. */
  const planNow = (lead: Lead): LeadPlan | undefined => {
    try {
      if (lead.planPath !== undefined) return readPlan(readFileSync(lead.planPath, 'utf8'))
    } catch {
      // The file is gone: the approved text still says what was agreed.
    }
    return lead.approvedText === undefined ? undefined : readPlan(lead.approvedText)
  }
  /** The plan criteria a tester's brief is to judge; throws on an id the plan does not list. */
  const judged = (lead: Lead, task: string): PlanCriterion[] => {
    const plan = planNow(lead)
    if (plan === undefined || plan.criteria.length === 0) return []
    const { criteria, unknown } = assigned(plan, briefTasks(task), briefCriteria(task))
    if (unknown.length > 0) throw new Error(`Orchestrator brief names ${unknown.join(', ')} on its Acceptance line, and the plan's \`## Acceptance\` has ${plan.criteria.map(criterion => criterion.id).join(', ')}. Name criteria the plan lists; the harness adds their text for the tester.`)
    return criteria
  }
  /** What the testers of a settled wave said about the plan's acceptance criteria. */
  const verdictFindings = (lead: Lead, wave: readonly CheckpointRow[]): string[] => {
    const plan = planNow(lead)
    if (plan === undefined || plan.criteria.length === 0) return []
    return acceptFindings(wave.map(row => ({
      role: row.role, label: row.label, state: row.state, ...(row.name === undefined ? {} : { name: row.name }),
      criteria: row.role === 'tester' ? assigned(plan, (row.task ?? '').split(' ').filter(task => task !== ''), row.criteria ?? []).criteria.map(criterion => criterion.id) : [],
      ...(row.acceptance === undefined ? {} : { acceptance: row.acceptance }),
    })), plan.criteria)
  }
  /**
   * The advisor reads the plan before the user does. Its points on the first
   * pass go back to the lead as the refusal; after that they ride on the card.
   * No advisor, or one that does not review this lead: undefined.
   */
  const advise = async (lead: Lead, loaded: LoadedPlan, exec: ExecLike): Promise<Advice | undefined> => {
    const adviser = planAdviser()
    if (adviser === undefined) return undefined
    const { plan, text, shown } = loaded
    // A plan in another file is a new plan. The count of the one before stayed
    // at "only reports" (2026-12-08), so the first reading of the next two plans
    // put four and two open points on the user's card, which a lead settles by
    // itself on a first plan.
    if (lead.advice.path !== lead.planPath) lead.advice = { rounds: 0, notes: [], ...(lead.planPath === undefined ? {} : { path: lead.planPath }) }
    const last = lead.advice
    const path = last.path === undefined ? {} : { path: last.path }
    // The same text again: the lead chose not to revise, so the user decides.
    if (last.hash === plan.hash) return last
    const round = last.rounds + 1
    // Only a change of the approved plan is read against it.
    const changes = lead.approvedText !== undefined && lead.approvedPath === lead.planPath
    let result: Awaited<ReturnType<typeof adviser>>
    try {
      result = await adviser({
        agent: lead.agent,
        plan: text,
        ...(changes ? { approved: lead.approvedText! } : {}),
        ...(last.notes.length === 0 ? {} : { earlier: last.notes }),
        ...(exec.signal === undefined ? {} : { signal: exec.signal }),
      })
    } catch (error) {
      if (exec.signal?.aborted === true) throw error
      // A reviewer that is down must not keep the plan from the user.
      lead.advice = { rounds: round, hash: plan.hash, notes: [], failed: errorMessage(error), ...path }
      logLine('subagent', `orchestrator plan advisor round ${round}: unavailable (${errorMessage(error)})`)
      return lead.advice
    }
    if (result === undefined) return undefined
    // An idea beyond the request is the user's to take up: it rides on the card and is never a reason to send the lead back.
    const open = result.notes.filter(note => !note.startsWith('[optional]'))
    const optional = result.notes.filter(note => note.startsWith('[optional]'))
    lead.advice = { rounds: round, hash: plan.hash, notes: open, ...(optional.length === 0 ? {} : { optional }), raised: last.notes.length, reviewer: result.reviewer, ...path }
    team.advised(sessionId(lead.agent) ?? '', Date.now())
    logLine('subagent', `orchestrator plan advisor round ${round}: ${open.length === 0 ? 'no open points' : points(open.length)}${optional.length === 0 ? '' : `, ${optional.length} optional`} (${shown})`)
    // The card is not kept anywhere: without these lines nobody can tell later what the user was shown.
    for (const note of result.notes) logLine('subagent', `orchestrator plan advisor point: ${note.replace(/\s+/g, ' ').slice(0, 400)}`)
    if (open.length === 0 || round >= MAX_ADVISOR_ROUNDS) return lead.advice
    throw new Error([
      `The advisor read the plan at ${shown} before the user sees it and has ${points(open.length)}:`,
      ...open.map(note => `- ${note}`),
      'Nothing was dispatched, and the user has not been asked yet. Take each point: revise the plan file, or, where a point does not apply, say why in one line under a `## Advisor review` heading in the plan. Then do this step again: the advisor reads the plan once more, and it goes to the user with whatever is still open.',
    ].join('\n'))
  }
  /** Have this exact plan text approved, once: read by the advisor, then by the user on the native plan review card. */
  const approve = (lead: Lead, id: string, loaded: LoadedPlan, exec: ExecLike, cwd: string): Promise<void> => {
    const { plan, text, shown } = loaded
    if (lead.approved === plan.hash) return Promise.resolve()
    if (lead.review?.hash === plan.hash) return lead.review.done
    // Asked of a plan on its way to the user, before the advisor's time is spent on it; `/orchestrator approve` is the user's own word and skips it.
    const waiting = unexplainedWaits(plan.rows)
    if (waiting.length > 0) {
      logLine('subagent', `orchestrator plan refused: ${waiting.map(row => row.id).join(' ')} wait in a later wave with no stated need (${shown})`)
      return Promise.reject(new Error(`The plan at ${shown} is not ready to show the user: ${waitsText(waiting)}\nThen do this step again.`))
    }
    // One view over several workers: sent back once. The same split again is the lead's answer.
    const split = splitViews(plan.rows, cwd)
    const splitKey = split.map(view => `${view.dir}:${view.tasks.join(',')}`).join(' ')
    if (split.length > 0 && lead.splitTold !== splitKey) {
      lead.splitTold = splitKey
      logLine('subagent', `orchestrator plan sent back: ${split.map(view => view.tasks.join('+')).join(' ')} split one view (${shown})`)
      return Promise.reject(new Error(`The plan at ${shown} is not ready to show the user: ${splitText(split)}\nThen do this step again.`))
    }
    const questions = ctx.get('userQuestions', false) as {
      ask?(request: unknown): Promise<{ answers?: { id?: string; selected?: string[]; custom?: string }[] }>
    } | undefined
    if (typeof questions?.ask !== 'function') {
      return Promise.reject(new Error(`The plan at ${shown} is not approved, and this session has no review card. Present the plan in your reply and end the turn: the user approves it with /orchestrator approve.`))
    }
    // A plan in another file is a new plan: its card does not say "Plan change".
    const before = lead.approvedPath === undefined || lead.approvedPath === lead.planPath ? lead.approvedTasks : undefined
    const changed = before !== undefined
    const added = plan.tasks.filter(name => before?.includes(name) !== true)
    const dropped = (before ?? []).filter(name => !plan.tasks.includes(name))
    const delta = [added.length > 0 ? `adds ${added.join(', ')}` : '', dropped.length > 0 ? `drops ${dropped.join(', ')}` : ''].filter(part => part !== '').join('; ')
    const ask = questions.ask.bind(questions)
    // The question line is the one part of the card that always shows: how parallel the plan is goes there.
    const shape = planShape(plan.rows)
    const waves = `${plan.delivery === undefined ? '' : ` ${plan.delivery.replace(/[.\s]+$/, '')}.`}${shape === undefined ? '' : ` ${shapeLine(shape)[0]!.toUpperCase()}${shapeLine(shape).slice(1)}.`}`
    const review: NonNullable<Lead['review']> = { hash: plan.hash, done: Promise.resolve(), withUser: false }
    review.done = (async (): Promise<void> => {
      const advice = await advise(lead, loaded, exec)
      review.withUser = true
      syncPlan(lead, id, cwd)
      let answer: { answers?: { id?: string; selected?: string[]; custom?: string }[] }
      try {
        answer = await ask({
          questions: [{
            id: REVIEW_ID,
            header: changed ? 'Plan change' : 'Plan review',
            question: `${changed ? `The lead changed the plan you approved (${delta === '' ? 'same tasks, edited text' : delta}). Approve the new plan?` : 'Approve this plan and let the lead start the team?'}${waves}${advice === undefined ? '' : ` ${adviceSummary(advice)}`}`,
            detail: advice === undefined ? text : `${adviceBlock(advice)}\n\n${text}`,
            options: [
              { label: APPROVE, description: 'The lead dispatches the team on this plan.' },
              { label: KEEP_PLANNING, description: (advice?.notes.length ?? 0) > 0 ? 'Nothing is dispatched; the advisor\'s open points and your feedback go back to the lead.' : 'Nothing is dispatched; your feedback goes back to the lead.' },
            ],
            // The intent every DSH client draws as its plan review card.
            intent: { kind: 'plan-review', approve: APPROVE, ...(exec.callId === undefined ? {} : { callId: exec.callId }) },
          }],
          agent: lead.agent,
          ...(exec.signal === undefined ? {} : { signal: exec.signal }),
        })
      } catch (cause) {
        if ((cause as { code?: unknown } | undefined)?.code !== 'ASK_CANCELLED') throw cause
        // The user closed the card to answer in their own words: their message is next.
        exec.concludeTurn?.()
        throw new Error('The user dismissed the plan review to reply in their own words. Nothing is approved and nothing was dispatched; wait for their message.')
      }
      const items = (answer.answers ?? []).filter(entry => entry.id === REVIEW_ID)
      const item = items.length === 1 ? items[0] : answer.answers?.[0]
      if (item?.selected?.length === 1 && item.selected[0] === APPROVE && item.custom === undefined) {
        lead.approved = plan.hash
        lead.approvedTasks = plan.tasks
        lead.approvedText = text
        if (lead.planPath === undefined) delete lead.approvedPath
        else lead.approvedPath = lead.planPath
        lead.advice = { rounds: MAX_ADVISOR_ROUNDS - 1, notes: [], ...(lead.planPath === undefined ? {} : { path: lead.planPath }) }
        logLine('subagent', `orchestrator plan approved: ${shown} (${plan.tasks.join(' ')})${shape === undefined ? '' : ` · ${shapeLine(shape)}`}`)
        return
      }
      const feedback = item?.custom?.trim() ?? ''
      const open = advice?.notes ?? []
      logLine('subagent', `orchestrator plan not approved: ${shown}${feedback === '' ? '' : ' (with feedback)'}`)
      if (feedback === '' && open.length > 0) {
        throw new Error(`The user sent the plan at ${shown} back with the advisor's open ${open.length === 1 ? 'point' : 'points'} and no note of their own. Nothing was dispatched.\n${open.map(note => `- ${note}`).join('\n')}\nRevise the plan file for each, then do this step again.`)
      }
      throw new Error(feedback === ''
        ? `The user did not approve the plan at ${shown} and left no feedback. Nothing was dispatched. Ask them what to change with \`ask_user_question\`; do not guess.`
        : `The user did not approve the plan at ${shown}. Nothing was dispatched. Their feedback: ${feedback}\nRevise the plan file, then do this step again.`)
    })().finally(() => {
      // Once the user has answered a card, the advisor reads each later version once and only reports.
      if (review.withUser && lead.approved !== plan.hash) lead.advice = { ...lead.advice, rounds: MAX_ADVISOR_ROUNDS - 1 }
      if (lead.review === review) delete lead.review
      syncPlan(lead, id, cwd)
    })
    lead.review = review
    syncPlan(lead, id, cwd)
    return review.done
  }
  const routeLine = (): string => {
    try {
      return options.routes?.() ?? ''
    } catch {
      // A broken settings file must not take the mode prompt with it.
      return ''
    }
  }
  /** The lead's route and effort and every role's route, for the Team panel's map. */
  const describe = (lead: Lead, id: string): void => {
    let effort: string | undefined
    try {
      effort = lead.agent.model?.current?.()?.reasoningEffort ?? lead.agent.options?.reasoningEffort
    } catch {
      effort = lead.agent.options?.reasoningEffort
    }
    const routes: Record<string, string> = {}
    for (const part of routeLine().split(' · ')) {
      const [role, ...route] = part.trim().split(' ')
      if (role !== undefined && role !== '' && route.length > 0) routes[role] = route.join(' ')
    }
    team.describe(id, { route: agentRoute(lead.agent), ...(effort === undefined ? {} : { effort }), routes })
  }
  const prompt = (): string => {
    const routes = routeLine()
    // The date is spelled out: a lead copies a name, it does not work one out. The text changes once a day.
    const instructions = `${INSTRUCTIONS.replace('<today>', planDate())}\n\n${FLASH_LEAD}`
    return routes === '' ? instructions : `${instructions}\n\nRoutes\nEach role runs on this route right now: ${routes}. Say which routes a wave uses when you dispatch it; do not look them up again. The user changes a route in the Ceulen settings (\`subagent.models\`, \`subagent.thinking\`), and an edit applies to the next dispatch.`
  }

  if (!registerPromptSection(ctx, {
    name: 'ceulen:orchestrator',
    order: 126,
    interpolate: false,
    text: (context = {}) => leadOf(context.scope) === undefined ? '' : prompt(),
  })) throw new Error('Orchestrator requires the system prompt service')

  // An agent that went quiet says nothing by itself, and neither does one that keeps going: the lead hears of each once per run.
  const watch = setInterval(() => {
    const now = Date.now()
    for (const [id, lead] of leads) {
      const state = team.get(id)
      if (state === undefined) continue
      for (const problem of teamProblems(state, now, limits())) {
        const child = state.children.get(problem.childId)
        // No task has a call budget, so nothing is said to the agent. A scout, reviewer or tester
        // that has taken many calls is the lead's to judge: it knows what the task needs.
        if (problem.kind === 'long' && child !== undefined && child.longTold !== true) {
          team.told(child.id, 'long')
          logLine('subagent', `orchestrator long run: ${problem.text}`)
          try {
            notify(lead, `Team notice: ${problem.text}. Nothing was said to it and nothing was stopped: a task has no call budget. Look at \`team_board\`. If the work is on its way to its Acceptance, leave it; if it has drifted from the brief, say so in one \`send_message\`; stop it (\`team_board\`, \`interrupt: "${agentName(child)}"\`) only when its result no longer matters.`, `long run: ${agentName(child)}`, true)
          } catch (error) {
            logLine('subagent', `orchestrator long-run notice failed: ${errorMessage(error)}`)
          }
          continue
        }
        if (problem.kind !== 'stalled' || child === undefined || child.stallTold === true) continue
        team.told(child.id, 'stall')
        logLine('subagent', `orchestrator stall: ${problem.text}`)
        try {
          notify(lead, `Team notice: ${problem.text}. Its run is still open, and it may be inside one long command. Look at \`team_board\`; then wait, ask it with \`send_message\`, or stop it with \`team_board\` (\`interrupt: "${agentName(child)}"\`) and hand the task out again.`, `stalled: ${agentName(child)}`, true)
        } catch (error) {
          logLine('subagent', `orchestrator stall notice failed: ${errorMessage(error)}`)
        }
      }
    }
  }, WATCH_MS)
  watch.unref?.()

  ctx.effect(() => () => {
    clearInterval(watch)
    if (saveTimer !== undefined) clearTimeout(saveTimer)
    saveTimer = undefined
    stopSaving()
    for (const id of leads.keys()) save(id)
    leads.clear()
    team.reset()
    endedEarly.clear()
    earlyEvents.clear()
    cut.clear()
    revived.clear()
    waiting.clear()
    interrupts.clear()
    delivering.clear()
    compacting.clear()
    sends.clear()
    merging.clear()
    starting.clear()
    mergeNotes.clear()
    mergeChain.clear()
    shown = undefined
    paintFooter(false)
  })
  ctx.on('agent/disposed', (payload: { agent?: object } | undefined) => deactivate(payload?.agent))

  // An agent that got its next task above the compaction mark: its history is
  // condensed at the first step of that task, with the brief itself kept whole
  // (the engine always keeps the newest message). DSH names the trigger after
  // its own use for it, a provider that refused the request as too long.
  ctx.on('agent/pre-step', async (payload: { agent?: AgentLike; signal?: AbortSignal } | undefined, next: () => Promise<unknown>) => {
    const id = sessionId(payload?.agent)
    if (id === undefined || !compacting.delete(id)) return next()
    try {
      // A preset keeps its compaction engine in its own realm (DSH's standard, ptc and minimal each have one), so the
      // engine is asked for through the agent it belongs to; a host without presets has it at the root.
      type Engine = { compactIfNeeded?(agent: AgentLike, trigger: string, signal?: AbortSignal): Promise<{ shadowedTokenCount?: number } | null> }
      const presets = ctx.get('agentPresets', false) as { serviceFor?(agent: AgentLike, name: string): unknown } | undefined
      let engine: Engine | undefined
      try {
        engine = presets?.serviceFor?.(payload!.agent!, 'compaction') as Engine | undefined
      } catch {
        engine = undefined
      }
      engine ??= ctx.get('compaction', false) as Engine | undefined
      if (typeof engine?.compactIfNeeded !== 'function') logLine('subagent', `orchestrator compaction skipped for ${id}: its preset has no compaction engine`)
      else {
        const result = await engine.compactIfNeeded(payload!.agent!, 'context-overflow', payload?.signal)
        if (result === null) logLine('subagent', `orchestrator compaction for ${id}: nothing to compact`)
        else {
          team.compacted(id)
          logLine('subagent', `orchestrator compacted ${id} before its next task (~${result.shadowedTokenCount ?? '?'} tokens condensed)`)
        }
      }
    } catch (error) {
      // The task goes ahead on the full history; DSH compacts by itself when the window fills.
      logLine('subagent', `orchestrator compaction failed for ${id}: ${errorMessage(error)}`)
    }
    return next()
  })

  /** A report from an agent in its own copy names files there: the ledger keeps them as the project's. */
  const inProject = (childId: string, text: string): string => {
    const copy = team.leadOfChild(childId)?.children.get(childId)?.copy
    return copy === undefined ? text : toProject(copy, text)
  }

  // A `send_message` correction resumes a settled child: it joins the open wave again.
  ctx.on('subagent/start', (info: { id?: unknown } | undefined) => {
    team.resume(String(info?.id ?? ''), Date.now())
  })
  const finishChild = (info: EndInfo | undefined): void => {
    const id = String(info?.id ?? '')
    const stop = typeof info?.stopReason === 'string' ? info.stopReason : 'ended'
    if (!team.leadOfChild(id)) {
      if (info && id && leads.size) {
        if (endedEarly.size >= 64) endedEarly.delete(endedEarly.keys().next().value!)
        endedEarly.set(id, info)
      }
      return
    }
    const failure = stop === 'error' ? cut.get(id) : undefined
    cut.delete(id)
    if (failure !== undefined) {
      const r = currentRun(team.leadOfChild(id)!, id)?.routing
      if (r) r.failure = 'transport'
      if (revive(id, failure)) return
    }
    if (typeof info?.lastAssistantMessage === 'string') team.report(id, inProject(id, info.lastAssistantMessage))
    const now = Date.now()
    // Interrupted for another task: the run it was on is parked, and the new brief goes in.
    const takeover = interrupts.get(id)
    if (takeover !== undefined) {
      interrupts.delete(id)
      // It finished by itself in the meantime: then there is nothing to park.
      if (stop === 'completed' || !team.pause(id, now)) team.settle(id, stop, now)
      else if (briefs.has(id)) parkedBriefs.set(id, briefs.get(id)!)
      delivering.add(id)
      void deliver(takeover)
        .catch((error: unknown) => {
          undelivered(takeover, error)
          resumeParked(takeover.leadId, id)
        })
        .finally(() => {
          delivering.delete(id)
          drain(takeover.leadId)
          checkpoint(takeover.leadId, true)
        })
      return
    }
    const state = team.settle(id, stop, now)
    if (!state) return
    const settled = state.children.get(id)
    if (settled?.copy !== undefined) {
      // Its work is in its copy: it goes into the project first, and the checkpoint says what the merge did.
      merging.add(id)
      void mergeBack(state.leadId, settled, stop)
        .catch((error: unknown) => logLine('subagent', `orchestrator merge failed for ${id}: ${errorMessage(error)}`))
        .finally(() => {
          merging.delete(id)
          if (!resumeParked(state.leadId, id)) drain(state.leadId)
          checkpoint(state.leadId, true)
        })
      return
    }
    // What it was pulled off comes first, then what queued up behind it.
    if (!resumeParked(state.leadId, id)) drain(state.leadId)
    checkpoint(state.leadId)
  }
  ctx.on('subagent/end', finishChild)

  // The ledger's other feeds: the lead's board and turns, and each child's handoff report.
  const onEvent = (session: { id?: unknown; header?: { agentPreset?: string } } | undefined, event: { type?: unknown; data?: unknown; seq?: number } | undefined): void => {
    const id = session?.id === undefined ? undefined : String(session.id)
    const type = event?.type
    if (id === undefined || typeof type !== 'string') return
    const data = (event?.data !== null && typeof event?.data === 'object' ? event.data : {}) as { name?: unknown; arguments?: unknown; isError?: unknown; contextWindow?: unknown; message?: { usage?: unknown }; usage?: unknown }
    const called = type === 'tool/call' || (type === 'tool/ptc-dispatch' && data.isError !== true) ? data.name : undefined
    if (leads.has(id)) {
      if (type === 'turn/start') {
        // The user may have changed the lead's model, its effort or a role's route since the last turn.
        describe(leads.get(id)!, id)
        team.setBusy(id, true)
      }
      else if (type === 'turn/end') team.setBusy(id, false)
      else if (type === 'todo/write') team.board(id, data)
      else if (called === 'todo_write') team.board(id, data.arguments)
      return
    }
    const owner = team.leadOfChild(id)
    if (owner === undefined) {
      if (['request/header', 'assistant/message', 'assistant/attempt', 'turn/end'].includes(type)) buffer(id, () => onEvent(session, event))
      return
    }
    const now = Date.now()
    const child = owner.children.get(id)!
    const entry = currentRun(owner, id)
    const r = entry?.routing
    const seq = event?.seq
    const committed = typeof seq === 'number' && Number.isSafeInteger(seq) && seq >= 0
    if (committed) {
      if (child.lastRoutingSeq !== undefined && seq <= child.lastRoutingSeq) return
      child.lastRoutingSeq = seq
    }
    if (r && entry?.state === 'running' && type === 'request/header') {
      const header = asRecord(asRecord(data).header)
      const config = asRecord(header.config)
      const tuple = parseTuple(`${config.provider}/${config.model}:${config.reasoningEffort}`)
      if (!committed || !tuple || asRecord(header.adapterDefaults).reasoningEffort === true || !session?.header?.agentPreset) {
        r.verified = false
        r.actual = undefined
        r.partial = true
      } else {
        r.actual = tuple.route
        if (r.actual !== r.route || session.header.agentPreset !== r.preset) r.mismatch = true
        r.verified = false
      }
    }
    if (type === 'assistant/attempt' && r) r.partial = true
    if (type === 'turn/end') {
      const failure = transportFailure(event?.data)
      const reason = asRecord(asRecord(data).reason)
      if (r && reason.kind === 'error') {
        const detail = String(asRecord(reason.error).message ?? '')
        r.failure = /429|rate[- ]?limit/i.test(detail) ? 'rate-limit' : /timed? ?out/i.test(detail) ? 'timeout' : failure ? 'transport' : 'error'
      }
      if (failure === undefined) cut.delete(id)
      else cut.set(id, failure)
      return
    }
    if (type === 'request/context') {
      team.activity(id, now, typeof data.contextWindow === 'number' ? { contextWindow: data.contextWindow } : {})
      return
    }
    // Its inbox went into a step: every message the harness handed over has arrived.
    // (The same event with `inserted` is the message arriving in the inbox; `removedCount` is a step taking it.)
    if (type === 'agent/inbox/spliced') {
      team.activity(id, now)
      if (typeof (data as { removedCount?: unknown }).removedCount === 'number' && (data as { removedCount: number }).removedCount > 0) team.delivered(id, now)
      return
    }
    // The handoff report is the child's last message. `subagent/end` does not
    // always carry it (DSH 0.2.2-rc.5 delivers the final answer on its own
    // path), so it is read here, where every assistant message passes.
    if (type === 'assistant/message') {
      const usage = asRecord(data.usage ?? data.message?.usage)
      const count = (n: unknown): number | undefined => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined
      const inputTokens = count(usage.inputTokens)
      const cacheReadTokens = count(usage.cacheReadTokens)
      const outputTokens = count(usage.outputTokens)
      if (r && entry?.state === 'running') {
        const source = asRecord(asRecord(data.message).source)
        const tuple = parseTuple(r.route)
        if (source.kind !== 'model' || !tuple || source.provider !== tuple.provider || source.model !== tuple.model || !r.actual || !committed) r.mismatch = true
        r.verified = !r.mismatch && !!r.actual && r.actual === r.route
        if (asRecord(data).interrupted === true) r.interrupted = true
        if (!committed || inputTokens === undefined || outputTokens === undefined || cacheReadTokens === undefined) r.partial = true
      }
      // rc.5 TokenUsage has no verified USD basis. Never infer it from cost or tokens.
      team.activity(id, now, {
        context: inputTokens === undefined ? undefined : inputTokens + (cacheReadTokens ?? 0),
        ...(committed && entry?.state === 'running' ? { inputTokens, outputTokens, cacheReadTokens } : {}),
      })
      team.acted(id)
      const text = assistantText(event?.data)
      if (text !== undefined && HANDOFF_LABEL.test(text)) team.report(id, inProject(id, text))
      return
    }
    if (type === 'tool/call' || type === 'tool/ptc-dispatch') {
      // On the ptc preset the tools run inside `run_code` programs: each call a program makes counts, the program itself does not.
      team.activity(id, now, { toolCall: type === 'tool/ptc-dispatch' ? data.isError !== true : data.name !== 'run_code' })
      team.acted(id)
    } else team.activity(id, now)
    if (called !== 'send_message') return
    const message = toolInput(data.arguments)?.message
    if (typeof message === 'string') team.report(id, inProject(id, message))
  }
  ctx.on('session/event', onEvent)

  /** Why a lead's message to an agent is refused: it must name its task, and that task must be the one the agent is on. */
  const messageRule = (state: TeamState, child: TeamChild, text: string): string | undefined => {
    const entry = currentRun(state, child.id)
    const current = entry === undefined ? undefined : taskOf(state, entry)
    if (entry === undefined || current === undefined) return undefined
    const name = agentName(child)
    const running = entry.state === 'running'
    const tag = MESSAGE_TAG.exec(text)?.[1]
    if (tag === undefined) return `A team message starts with the task it is about, in brackets, so the agent knows at once what it belongs to. ${name} ${running ? 'is running' : 'last worked on'} ${current}: send this again as "[${current.split(' ')[0]}] …".`
    if (current.split(' ').some(id => baseTask(id) === baseTask(tag))) return undefined
    return running
      ? `${name} is running ${current}; a message about ${tag} would cut into that work. Queue ${tag} for it with \`delegate\` (\`agent: "${name}"\`, a full brief): it is delivered when ${current} is reported. Add \`mode: "interrupt"\` only if ${tag} cannot wait.`
      : `${name} last worked on ${current}; ${tag} is other work. Hand it over as a task: \`delegate\` with \`agent: "${name}"\` and a full brief.`
  }

  // The lead's own edits: refused once outside its coordination files, then a
  // declared takeover. Nested codemode calls pass through here too.
  ctx.on('tools/pre-execute', async (exec: ExecLike & { name?: string; arguments?: unknown }, next: () => Promise<unknown>) => {
    const id = sessionId(exec?.agent)
    if (id === undefined || typeof exec.name !== 'string') return next()
    const lead = leads.get(id)
    if (exec.name === 'send_message' && (lead !== undefined || team.leadOfChild(id) !== undefined)) {
      const message = toolInput(exec.arguments)?.message
      if (typeof message === 'string' && CONTROL.test(message)) {
        logLine('subagent', `orchestrator garbled message refused: ${lead === undefined ? 'child' : 'lead'} ${id}`)
        return { kind: 'deny', reason: 'This message was not delivered: it contains terminal control characters (such as the escape code ESC[0m), which is what cut-off or garbled text looks like. Write the whole message again as plain text and send it. If you build it in a script, type the text out; do not paste coloured terminal output.' }
      }
    }
    if (lead === undefined) {
      // A child of a lead: the contract directory is its lead's.
      const owner = EDITING.has(exec.name) ? leads.get(team.leadOfChild(id)?.leadId ?? '') : undefined
      if (owner === undefined || owner.contractDirs.size === 0) return next()
      const input = toolInput(exec.arguments)
      if (input === undefined) return next()
      const hit = editedPaths(exec.name, input).map(path => inProject(id, resolve(cwdOf(exec), path)))
        .find(path => [...owner.contractDirs].some(dir => path === dir || path.startsWith(`${dir}/`)))
      if (hit === undefined) return next()
      logLine('subagent', `orchestrator contract guard: ${exec.name} ${hit}`)
      return {
        kind: 'deny',
        reason: `${relative(cwdOf(exec), dirname(hit)) || dirname(hit)}/ is your lead's contract and only the lead changes it. If the contract is wrong or unclear, keep working on what does not depend on it and report the problem under BLOCKERS.`,
      }
    }
    if (exec.name === 'send_message') {
      // DSH's tool takes `agent` (a name of the tree, or a session id); earlier cores took `agent_id`.
      const input = toolInput(exec.arguments)
      const ref = typeof input?.agent === 'string' ? input.agent : typeof input?.agent_id === 'string' ? input.agent_id : undefined
      const text = typeof input?.message === 'string' ? input.message : undefined
      const state = team.get(id)
      let child = ref === undefined || state === undefined ? undefined : findChild(state, ref)
      if (child === undefined && ref !== undefined && ref !== 'lead' && state !== undefined && options.resolve !== undefined) {
        const resolved = await options.resolve(lead.agent, ref, exec.signal).catch(() => undefined)
        child = resolved === undefined ? undefined : state.children.get(resolved)
      }
      if (state !== undefined && child !== undefined && text !== undefined) {
        const refusal = messageRule(state, child, text)
        if (refusal !== undefined) {
          logLine('subagent', `orchestrator message refused: ${agentName(child)} · ${MESSAGE_TAG.exec(text)?.[1] ?? 'no task tag'}`)
          return { kind: 'deny', reason: refusal }
        }
      }
      // A correction is the other way to hand out work. After the lead has
      // edited an approved plan, the change goes to the user before the team
      // hears of it.
      if (lead.approved !== undefined) {
        const cwd = cwdOf(exec)
        try {
          const loaded = loadPlan(lead, cwd, 'a message to the team')
          if (lead.approved !== loaded.plan.hash) await approve(lead, id, loaded, exec, cwd)
        } catch (error) {
          return { kind: 'deny', reason: errorMessage(error) }
        }
      }
      if (child !== undefined && text !== undefined) {
        // Decided now, on what the agent is doing before the message reaches it: once it is delivered the agent is running either way.
        const kind = team.message(id, child.id, text)
        if (kind !== undefined) {
          const messageId = randomUUID()
          const tag = MESSAGE_TAG.exec(text)?.[1]
          team.sent(id, { id: messageId, childId: child.id, ...(tag === undefined ? {} : { task: tag }), kind, text: text.replace(/\s+/g, ' ').slice(0, 120), at: Date.now() })
          if (exec.callId !== undefined) sends.set(exec.callId, { childId: child.id, kind, messageId })
        }
      }
      return next()
    }
    if (exec.name === 'todo_write') {
      // Mirroring the plan on the board submits it. A checklist written before
      // there is a plan file is just a checklist.
      const cwd = cwdOf(exec)
      let loaded: LoadedPlan
      try {
        loaded = loadPlan(lead, cwd, 'the board')
      } catch (error) {
        // A plan file that is not a plan yet: say what it lacks now, not at the first dispatch.
        return (error as { code?: unknown }).code === PLAN_INCOMPLETE ? { kind: 'deny', reason: errorMessage(error) } : next()
      }
      // Any edit of an approved plan is a change the user has not seen, also
      // one that keeps the task list: a lead widened a task's write scope that
      // way and took the board call for the approval.
      if (lead.approved === loaded.plan.hash) return next()
      // A first plan: the board that submits it cannot show work under way.
      const early = lead.approved === undefined ? startedEarly(toolInput(exec.arguments)?.todos, loaded.plan.rows) : []
      if (early.length > 0) {
        logLine('subagent', `orchestrator board refused: ${early.join(' ')} marked started before approval`)
        return { kind: 'deny', reason: `Orchestrator mode: the user has not approved this plan, so none of its tasks has started, but the board marks ${early.join(', ')} as started. Call \`todo_write\` again with ${early.length === 1 ? 'that row' : 'those rows'} \`pending\`; mark a row \`in_progress\` when you dispatch its task.` }
      }
      try {
        await approve(lead, id, loaded, exec, cwd)
      } catch (error) {
        return { kind: 'deny', reason: errorMessage(error) }
      }
      return next()
    }
    if (!EDITING.has(exec.name)) return next()
    const input = toolInput(exec.arguments)
    if (input === undefined) return next()
    const cwd = cwdOf(exec)
    const paths = editedPaths(exec.name, input).map(path => resolve(cwd, path))
    if (paths.length > 0 && paths.every(path => LEAD_OWNED.test(path) || lead.takenOver.has(path))) {
      const plan = paths.find(path => PLAN_FILE.test(path))
      // A new plan file says in its name when it was written. One that exists keeps its name.
      if (plan !== undefined && !DATED_PLAN.test(basename(plan)) && !existsSync(plan)) {
        const dated = relative(cwd, join(dirname(plan), `${planDate()}-${basename(plan)}`))
        logLine('subagent', `orchestrator plan name refused: ${relative(cwd, plan)}`)
        return { kind: 'deny', reason: `Orchestrator mode: a plan file's name starts with the day it was written, so the user can tell later when a plan is from. Nothing was written. Write this plan to ${dated} instead, with the same content.` }
      }
      // A new plan file that writes the approved plan's files again, with that
      // plan's team still here. A lead did this for "remove two lines of text,
      // make the two buttons Keep and Delete, centre the bin" (2026-12-08):
      // four tasks, a contract, two advisor rounds, two cards, a reviewer and a
      // tester, over 50 minutes for some twenty lines. Sent back once with the
      // two ways to go; written again, it is a new plan.
      if (plan !== undefined && plan !== lead.planPath && !existsSync(plan) && lead.approved !== undefined && lead.approvedText !== undefined) {
        const state = team.get(id)
        const again = typeof input.content === 'string' && state !== undefined && state.children.size > 0 ? reworks(readPlan(input.content).rows, readPlan(lead.approvedText).rows, cwd) : []
        const key = `new plan\n${plan}`
        if (again.length > 0 && state !== undefined && !lead.refused.delete(key)) {
          lead.refused.add(key)
          const approvedShown = relative(cwd, lead.approvedPath ?? lead.planPath ?? '') || 'the approved plan'
          const first = again[0]!
          const owner = ownerOf(state, first.task, 'worker')
          logLine('subagent', `orchestrator new plan held once: ${relative(cwd, plan)} rewrites ${again.map(item => item.task).join(' ')} of ${approvedShown}`)
          return {
            kind: 'deny',
            reason: [
              `The user approved the plan at ${approvedShown}, and the team that built it is still here. This new plan writes files of its tasks again:`,
              ...again.map(item => `- ${item.task}${ownerOf(state, item.task, 'worker') === undefined ? '' : ` (built by ${agentName(ownerOf(state, item.task, 'worker')!)})`}: ${item.files.slice(0, 6).join(', ')}`),
              'A new plan file starts a new run: an advisor reading, a review card, a contract, new briefs. Nothing was written. Which is this?',
              `- The user asks to change what that team built (wording, layout, a control, a fix, how the page behaves): no plan. Their request is the approval. Brief a follow-up with \`delegate\` to the agent that built it (\`Plan: ${nextFollowUp(state, first.task)}\`${owner === undefined ? '' : `, \`agent: "${agentName(owner)}"\``}), one per agent whose part changes; when it changes what the user sees, one tester follow-up looks at it afterwards. Then report.`,
              '- New work that only passes through those files (another feature, new files, a new requirement): write this plan file again. It is written, and the plan goes through review as usual.',
            ].join('\n'),
          }
        }
      }
      // The plan the user approved is about to change. Leads did this for a
      // one-line request (2026-12-01, twice): a plan edit, an advisor pass and a
      // card, about a minute before anybody heard of it. A follow-up needs none
      // of that, so the first try is sent back with the two ways to go.
      if (plan !== undefined && plan === lead.planPath && lead.approved !== undefined && approvedOnDisk(lead)) {
        const again = `${exec.name}\n${typeof exec.arguments === 'string' ? exec.arguments : JSON.stringify(input)}`
        if (!lead.refused.delete(again)) {
          lead.refused.add(again)
          logLine('subagent', `orchestrator plan edit held once: ${relative(cwd, plan)}`)
          return {
            kind: 'deny',
            reason: [
              `The user approved the plan at ${relative(cwd, plan)}. Editing it puts a Plan change card in front of them, after the advisor has read it again; until they answer, nothing is dispatched and no message reaches the team. Nothing was written. Which is this?`,
              '- A small addition or fix inside one task\'s goal and write scope (one more export, one more test, an extra line in a report), also when the user has just asked for it: leave the plan alone. Brief it as a follow-up with `delegate` (`Plan: T2.f1`); it goes to the agent that did T2. Add a board row for it.',
              '- A new task, a wider write scope, or a changed requirement: re-issue this exact call. It runs, and the user is asked to approve the change.',
            ].join('\n'),
          }
        }
      }
      // The contract is the first thing built on the plan: the user approves the plan before it.
      if (paths.some(path => CONTRACT_PATH.test(path))) {
        try {
          await approve(lead, id, loadPlan(lead, cwd, 'writing a contract'), exec, cwd)
        } catch (error) {
          return { kind: 'deny', reason: errorMessage(error) }
        }
      }
      for (const path of paths) {
        if (!CONTRACT_FILE.test(path)) continue
        lead.contractDirs.add(dirname(path))
        team.contract(id, relative(cwd, path))
      }
      // The plan file itself is read after the write has run (`tools/post-execute` below).
      return next()
    }
    const target = paths.length === 0 ? 'this change' : paths.join(', ')
    const key = `${exec.name}\n${typeof exec.arguments === 'string' ? exec.arguments : JSON.stringify(input)}`
    if (lead.refused.delete(key)) {
      for (const path of paths) lead.takenOver.add(path)
      team.takeover(id, paths.map(path => relative(cwd, path)))
      logLine('subagent', `orchestrator takeover ${team.get(id)?.takeovers ?? 0}: ${exec.name} ${target}`)
      return next()
    }
    lead.refused.add(key)
    logLine('subagent', `orchestrator refused ${exec.name}: ${target}`)
    return {
      kind: 'deny',
      reason: [
        `Orchestrator mode: you are the lead, and \`${exec.name}\` on ${target} is execution work.${(team.get(id)?.children.size ?? 0) === 0 ? ' Nothing has been delegated in this mode yet.' : ''}`,
        '- Not delegated yet, or its owner is still working: brief a worker with `delegate` (Goal, Scope, Acceptance), or `send_message` the owner.',
        '- Take it over only if a child reported a blocker, a child\'s work is still wrong after one `send_message` correction, or the user told you to do this piece yourself. Then re-issue this exact call: it runs, and later edits to the same files run too. Name the reason in your report.',
        'Your own files (contracts/, .dsh/plans/, .scratch/) are never refused. Do not route around this with bash.',
      ].join('\n'),
    }
  })

  // Tool settlement supplies the command's actual exit code. A model's CHECKS line alone is not proof.
  ctx.on('tools/post-execute', async (exec: ExecLike & { name?: string; arguments?: unknown }, result: { isError?: boolean; value?: unknown } | undefined, next: () => Promise<unknown>) => {
    const decision = await next()
    const id = sessionId(exec.agent)
    const name = exec.name
    if (!id || !name || (!['bash', 'codemode', 'run_code'].includes(name) && !EDITING.has(name))) return decision
    const input = toolInput(exec.arguments)
    if (!input) return decision
    const value = asRecord(result?.value)
    const record = (): void => {
      const owner = team.leadOfChild(id)
      if (!owner) return
      const entry = currentRun(owner, id)
      const r = entry?.routing
      if (!r?.eligible || entry?.state !== 'running') return
      // A later shell/program can write even when it exits nonzero. Require the
      // matching foreground check to be the last potentially mutating operation.
      r.checkPassed = false
      if (name === 'bash' && asRecord(decision).kind === 'accept') {
        const command = objectiveCommand(entry.brief?.acceptance ?? '')
        if (command && input.command === command && !input.workdir && value.kind === 'foreground') {
          r.checkPassed = result?.isError !== true && value.exitCode === 0 && !value.timedOut && !value.aborted && !value.signal
          if (!r.checkPassed) r.checkFailed = true
        }
      } else if (EDITING.has(name) && !result?.isError) {
        const scope = owner.children.get(id)?.scopeRule
        if (scope && editedPaths(name, input).some(path => !inScope(relative(cwdOf(exec), resolve(cwdOf(exec), path)), scope))) r.scopeFailed = true
      }
    }
    if (team.leadOfChild(id)) record()
    else if (!leads.has(id)) buffer(id, record)
    return decision
  })

  // The lead's plan file, read once the write has run. `next()` in
  // `tools/pre-execute` only returns the decision, so a read there saw the file
  // as it was before the call: no plan after the first write, the old text
  // after an edit, until the next board call read it again.
  ctx.on('tools/post-execute', (exec: ExecLike & { name?: string; arguments?: unknown }, result: { isError?: boolean } | undefined, next: () => Promise<unknown>) => {
    const id = sessionId(exec?.agent)
    const lead = id === undefined ? undefined : leads.get(id)
    if (id === undefined || lead === undefined || typeof exec.name !== 'string') return next()
    if (exec.name === 'send_message' && exec.callId !== undefined) {
      // The gate counted a correction for a message the tool then failed to send (a mistyped name, an agent that cannot resume).
      const sent = sends.get(exec.callId)
      sends.delete(exec.callId)
      if (sent !== undefined && result?.isError === true) {
        team.revoke(id, sent.childId, sent.messageId, sent.kind)
        logLine('subagent', `orchestrator message not sent, record taken back: ${sent.childId}`)
      }
      return next()
    }
    if (!EDITING.has(exec.name) || result?.isError === true) return next()
    const input = toolInput(exec.arguments)
    const cwd = cwdOf(exec)
    const plan = input === undefined ? undefined : editedPaths(exec.name, input).map(path => resolve(cwd, path)).find(path => PLAN_FILE.test(path))
    if (plan !== undefined) {
      lead.planPath = plan
      syncPlan(lead, id, cwd)
    }
    return next()
  })

  // The board for the lead: one call instead of `list_agents` plus its own memory of who did what.
  registerToolSafe(ctx, ceulenTool({
    name: 'team_board',
    description: 'Orchestrator mode: the team board as a table. Agents (name, role, state, task, context use, queued briefs), every run and what became of it, the queue in delivery order, and problems (a stalled agent, an undelivered message, a run that has taken many calls). Pass `interrupt` to stop an agent\'s running task (its context is kept; briefs queued for it are dropped), or `cancel` to take a queued brief back.',
    parameters: objectSchema({
      interrupt: { type: 'string', description: 'Team name of a running agent to stop.' },
      cancel: { type: 'string', description: 'Id of a queued brief to remove (q1, q2, …).' },
    }),
    outputSchema: { type: 'string' },
    async execute(raw, exec) {
      const id = sessionId(exec.agent)
      const lead = id === undefined ? undefined : leads.get(id)
      const state = team.get(id)
      if (id === undefined || lead === undefined || state === undefined) return 'There is no team board: orchestrator mode is off for this session (/orchestrator on starts it).'
      const args = asRecord(raw)
      const done: string[] = []
      if (typeof args.interrupt === 'string' && args.interrupt.trim() !== '') {
        const child = findChild(state, args.interrupt.trim())
        if (child === undefined) throw new Error(`No agent named "${args.interrupt}" on this team: ${[...state.children.values()].map(agentName).join(', ') || 'it has no agents yet'}.`)
        if (childState(state, child.id) !== 'running') throw new Error(`${agentName(child)} is not running: there is nothing to stop.`)
        if (options.interrupt === undefined) throw new Error('This host cannot interrupt a child.')
        const dropped = state.queue.filter(item => item.childId === child.id)
        for (const item of dropped) {
          team.dequeue(id, item.id)
          waiting.delete(item.id)
        }
        interrupts.delete(child.id)
        options.interrupt(lead.agent, child.id)
        logLine('subagent', `orchestrator interrupt: ${agentName(child)}${dropped.length === 0 ? '' : ` · dropped ${dropped.map(item => item.id).join(' ')}`}`)
        done.push(`Stopping ${agentName(child)}: its run settles as cancelled and shows at the checkpoint; its context is kept, so \`delegate\` with \`agent: "${agentName(child)}"\` can give it the task again.${dropped.length === 0 ? '' : ` Dropped from its queue: ${dropped.map(item => `${item.id} ${item.task ?? item.label}`).join(', ')}.`}`)
      }
      if (typeof args.cancel === 'string' && args.cancel.trim() !== '') {
        const item = team.dequeue(id, args.cancel.trim())
        if (item === undefined) throw new Error(`No queued brief "${args.cancel}": ${state.queue.map(entry => entry.id).join(', ') || 'the queue is empty'}.`)
        waiting.delete(item.id)
        done.push(`Removed ${item.id} (${item.task ?? item.label}) from the queue of ${item.name}.`)
        checkpoint(id)
      }
      return [...done, boardText(state, Date.now(), limits(), leads.get(state.leadId)?.history)].join('\n\n')
    },
  }))

  registerCommandSafe(ctx, {
    name: 'orchestrator',
    description: 'Lead a team of subagents: plan, brief, dispatch, review; optionally submit a task (on, off, status)',
    input: { hint: '[on|off|status|approve|reset|<task>]' },
    handler({ agent, rawInput }) {
      if (agent === undefined) return { kind: 'error', text: 'Orchestrator needs a session context.' }
      if (agent.session.header?.parentSession !== undefined) return { kind: 'error', text: 'Use /orchestrator in the lead session, not a child.' }
      const target = rawInput.trim()
      const action = target.toLowerCase()
      const current = leadOf(agent)
      if (action === 'status') {
        const lines = [`Orchestrator: ${current === undefined ? 'off' : 'on'} (this live session).`]
        const state = current === undefined ? undefined : team.get(String(agent.session.id))
        if (state !== undefined) {
          const children = [...state.children.values()]
          const running = new Set(runningEntries(state).map(entry => entry.childId))
          lines.push(`Team: ${children.length} dispatched · ${running.size} running · ${children.length - running.size} settled · ${state.checkpoints} checkpoints · ${state.corrections} corrections · ${state.takeovers} lead takeovers`)
          if (state.plan === undefined) lines.push('Plan: none yet (the lead writes it under .dsh/plans/; you approve it before anything is built)')
          else lines.push(`Plan: ${state.plan.path} · ${state.plan.state === 'approved' ? 'approved by you' : state.plan.state === 'review' ? 'waiting for your approval' : state.plan.state === 'advisor' ? 'with the advisor, then you' : 'draft, not approved'} · ${state.plan.tasks.join(' ') || 'no tasks'}`)
          if (state.contract !== undefined) lines.push(`Contract: ${state.contract}`)
          {
            let mode = 'off'
            try { mode = loadSettingsSync().subagent.team.adaptive.mode } catch { /* keep off */ }
            lines.push(`Adaptive routing: ${mode} (fresh routine workers only; default route otherwise)`)
            lines.push(...routingLines(state, Date.now(), current?.history))
          }
          for (const child of children) lines.push(`  ${child.name === undefined ? '' : `${child.name} · `}${child.role} · ${child.label} · ${childState(state, child.id)}${child.status === undefined || child.status === 'done' ? '' : ` · reported ${child.status}`}`)
          if (state.queue.length > 0) lines.push(`Queue: ${state.queue.map(item => `${item.id} ${item.name}${item.task === undefined ? '' : ` ${item.task}`}`).join(' · ')}`)
          for (const problem of teamProblems(state, Date.now(), limits())) lines.push(`  ! ${problem.text}`)
        }
        lines.push('Use /dashboard for the session checklist and native workflow; Esc returns to chat. /subagent shows worker routes.')
        return { kind: 'success', text: lines.join('\n') }
      }
      if (action === 'approve') {
        if (current === undefined) return { kind: 'error', text: 'Orchestrator is off: there is no plan to approve.' }
        const id = String(agent.session.id)
        const cwd = agent.session.header?.cwd ?? process.cwd()
        try {
          const { plan, shown, text } = loadPlan(current, cwd, 'approval')
          current.approved = plan.hash
          current.approvedTasks = plan.tasks
          current.approvedText = text
          if (current.planPath === undefined) delete current.approvedPath
          else current.approvedPath = current.planPath
          current.advice = { rounds: MAX_ADVISOR_ROUNDS - 1, notes: [], ...(current.planPath === undefined ? {} : { path: current.planPath }) }
          syncPlan(current, id, cwd)
          logLine('subagent', `orchestrator plan approved by command: ${shown}`)
          return { kind: 'success', text: `Plan approved: ${plan.title} (${shown}; ${plan.tasks.join(' ')}). Tell the lead to go on.` }
        } catch (error) {
          return { kind: 'error', text: errorMessage(error) }
        }
      }
      if (action === 'off') {
        deactivate(agent)
        return { kind: 'success', text: 'Orchestrator off. Existing children are not cancelled; permissions unchanged. The team board is kept: /orchestrator on brings it back, /orchestrator reset starts a new one.' }
      }
      const runtime = ctx.get('subagents', false) as { startActivation?: unknown } | undefined
      if (typeof runtime?.startActivation !== 'function' || ctx.tools.get?.('delegate', agent) === undefined) {
        return { kind: 'error', text: 'Orchestrator unavailable: the native subagent runtime and delegate tool are required.' }
      }
      const id = String(agent.session.id)
      const route = agentRoute(agent)
      if (action === 'reset') {
        // A clean board in the same session: the agents of the old one stay in DSH, the mode forgets them.
        save(id)
        forget(team.get(id))
        leads.delete(id)
        team.close(id)
        dropBoard(id)
        mergeNotes.delete(id)
        void dropCopy(copyHome(id)).catch(() => undefined)
        leads.set(id, { agent, refused: new Set(), takenOver: new Set(), contractDirs: new Set(), advice: { rounds: 0, notes: [] } })
        team.open(id, route, Date.now())
        describe(leads.get(id)!, id)
        shown = id
        paintFooter(true)
        logLine('subagent', `orchestrator board reset: ${id}`)
        return { kind: 'success', text: 'Orchestrator on with a new, empty team board. The earlier plan approval and team record of this session are dropped; children that are still running go on, unlisted.' }
      }
      let restored = ''
      if (current === undefined) {
        // A ledger left by an earlier activation of this module is not this lead's.
        team.close(id)
        const lead: Lead = { agent, refused: new Set(), takenOver: new Set(), contractDirs: new Set(), advice: { rounds: 0, notes: [] } }
        leads.set(id, lead)
        // ... but the board file of this very session is: the mode was off, or the process restarted.
        const saved = loadBoard(id)
        const back = saved === undefined ? undefined : team.restore(saved.team, Date.now())
        if (saved !== undefined && back !== undefined) {
          if (saved.lead.planPath !== undefined) lead.planPath = saved.lead.planPath
          if (saved.lead.approved !== undefined) lead.approved = saved.lead.approved
          if (saved.lead.approvedTasks !== undefined) lead.approvedTasks = saved.lead.approvedTasks
          if (saved.lead.approvedText !== undefined) lead.approvedText = saved.lead.approvedText
          // A board saved before the approved file was recorded: the plan file it names is the one that was approved.
          const approvedPath = saved.lead.approvedPath ?? (saved.lead.approved === undefined ? undefined : saved.lead.planPath)
          if (approvedPath !== undefined) lead.approvedPath = approvedPath
          for (const dir of saved.lead.contractDirs ?? []) lead.contractDirs.add(dir)
          for (const path of saved.lead.takenOver ?? []) lead.takenOver.add(path)
          if (lead.approved !== undefined) lead.advice = { rounds: MAX_ADVISOR_ROUNDS - 1, notes: [], ...(approvedPath === undefined ? {} : { path: approvedPath }) }
          const agents = [...back.state.children.values()]
          const parts = [
            `${agents.length} ${agents.length === 1 ? 'agent' : 'agents'} (${agents.map(agentName).join(', ') || 'none'})`,
            back.state.plan === undefined ? 'no plan' : `plan ${back.state.plan.path}${lead.approved === undefined ? '' : ', approved'}`,
            ...(back.interrupted.length === 0 ? [] : [`runs cut off by the restart: ${back.interrupted.join(', ')}`]),
            ...(back.dropped.length === 0 ? [] : [`queued briefs lost: ${back.dropped.join(', ')}`]),
          ]
          restored = `\nTeam board restored from disk: ${parts.join(' · ')}. /orchestrator reset starts a new board instead.`
          logLine('subagent', `orchestrator board restored: ${id} · ${parts.join(' · ')}`)
          if (agents.length > 0) {
            try {
              notify(lead, [
                'Team notice: this session was restarted, or the mode was turned on again. Your team board was restored from disk, so the earlier plan approval and every report still stand:',
                boardText(back.state, Date.now(), limits()),
                back.interrupted.length === 0 ? 'No run was cut off.' : `Cut off mid-run: ${back.interrupted.join(', ')}. Each is idle now with its context intact: give it its task again with \`delegate\` and \`agent: "<name>"\`, saying where it stopped.`,
                ...(back.dropped.length === 0 ? [] : [`Briefs that were still queued are gone and have to be dispatched again: ${back.dropped.join(', ')}.`]),
                'Agents keep their names: address them as before.',
              ].join('\n'), 'team board restored')
            } catch (error) {
              logLine('subagent', `orchestrator restore notice failed: ${errorMessage(error)}`)
            }
          }
        }
      }
      team.open(id, route, Date.now())
      describe(leads.get(id)!, id)
      shown = id
      paintFooter(true)
      if (target !== '' && action !== 'on') {
        try {
          agent.followup({ role: 'user', content: [{ type: 'text', text: target }], source: { kind: 'user' } })
        } catch (error) {
          if (current === undefined) deactivate(agent)
          return { kind: 'error', text: `Task was not queued: ${errorMessage(error)}` }
        }
      }
      const tuned = route === undefined || TUNED_LEADS.some(model => route.includes(model)) ? '' : `\nLead route is ${route}; this mode is tuned for ${TUNED_LEADS.join(' and ')} (/model to switch).`
      const effort = effortNote(routeLine(), team.get(id)?.effort)
      return { kind: 'success', text: `Orchestrator on for this live session: the lead plans, briefs and reviews; children execute.${target !== '' && action !== 'on' ? ' Task queued for the lead to plan and delegate.' : ' Send your task in chat, or use /orchestrator <task>.'}${tuned}${effort}${restored}\nMonitor /dashboard (Tasks/Workflow); Esc returns to chat. /orchestrator status shows the team; /orchestrator off exits the mode.` }
    },
  })

  const orchestration: Orchestration = {
    active(agent) {
      return leadOf(agent) !== undefined
    },
    brief(agent, task, typedReply, role) {
      const lead = leadOf(agent)
      if (lead === undefined) return task
      const missing = BRIEF_FIELDS.filter(field => !field.pattern.test(task)).map(field => field.name)
      if (missing.length > 0) {
        throw new Error(`Orchestrator brief is missing ${missing.map(name => `\`${name}:\``).join(', ')}. Write the task as labelled lines: Goal: (the outcome), Context: (what you already know), Scope: (paths the child may write, or "read-only"), Acceptance: (checks it must run). The child sees nothing else.`)
      }
      // A tester on the plan's last step, or one whose brief names criteria, judges them one by one.
      const criteria = role === 'tester' ? judged(lead, task) : []
      // A typed reply keeps its JSON contract: the report rides inside that object.
      const rules = [
        HANDOFF_RULES,
        ...(role === 'reviewer' ? [REVIEW_RULES] : []),
        NO_BUDGET_RULE,
        ...(role === 'worker' && UI_SCOPE.test(SCOPE_LINE.exec(task)?.[1] ?? '') ? [UI_RULES] : []),
        ...(role === 'tester' && (lead.unseenUi?.size ?? 0) > 0 ? [lookRules(lead.unseenUi!)] : []),
        ...(criteria.length > 0 ? [acceptRules(criteria)] : []),
      ].join('\n')
      return `${task}\n\n---\n\n${rules}\n${typedReply ? HANDOFF_TYPED : HANDOFF_REPORT}`
    },
    async admit(agent, role, task, exec) {
      const id = sessionId(agent)
      const lead = id === undefined ? undefined : leads.get(id)
      if (id === undefined || lead === undefined || !NEEDS_PLAN.has(role)) return
      const cwd = cwdOf(exec)
      const loaded = loadPlan(lead, cwd, `dispatching a ${role}`)
      const named = briefTasks(task)
      const unknown = named.filter(name => !loaded.plan.tasks.includes(baseTask(name)))
      if (named.length === 0 || unknown.length > 0) {
        throw new Error([
          named.length === 0
            ? `Orchestrator brief for a ${role} is missing its \`Plan:\` line: name the plan task it carries out (the plan at ${loaded.shown} lists ${loaded.plan.tasks.join(', ')}).`
            : `Orchestrator brief names ${unknown.join(', ')}, which the plan at ${loaded.shown} does not list (it has ${loaded.plan.tasks.join(', ')}).`,
          'Work that is not a task of the plan is the user\'s decision: add the task to the plan file, which goes back to them for approval, or ask with `ask_user_question`. A small addition inside one task\'s write scope is a follow-up: `Plan: T3.f1`.',
        ].join('\n'))
      }
      // A follow-up rides on its task's approval, so it may write only where that task may.
      const scope = parseScope(task)
      for (const name of named.filter(isFollowUp)) {
        const row = loaded.plan.rows.find(item => item.id === baseTask(name))
        const allowed = row?.scope === undefined ? undefined : parseScope(`Scope: ${row.scope}`)
        if (scope === undefined || allowed === undefined) continue
        const beyond = allowed.readOnly ? (scope.readOnly ? [] : firm(scope, cwd).allow) : outside(scope, allowed, cwd)
        if (beyond.length === 0) continue
        throw new Error(`${name} is a follow-up on ${baseTask(name)}, whose write scope in the plan at ${loaded.shown} is "${row!.scope}". This brief also writes ${beyond.join(', ')}. That is a change of the plan, and the user's decision: add a task for it to the plan file, which goes back to them for approval, or keep the follow-up inside ${baseTask(name)}'s scope.`)
      }
      await approve(lead, id, loaded, exec, cwd)
    },
    async dispatch(agent, call, exec) {
      const id = sessionId(agent)
      const lead = id === undefined ? undefined : leads.get(id)
      const state = team.get(id)
      if (id === undefined || lead === undefined || state === undefined) throw new Error('orchestrator mode is off')
      const roster = (): string => [...state.children.values()].map(child => `${agentName(child)} (${child.role})`).join(', ') || 'no agents yet'
      const tasks = briefTasks(call.task)
      let target = call.agent === undefined ? undefined : findChild(state, call.agent)
      if (call.agent !== undefined && target === undefined) {
        const resolved = await options.resolve?.(agent, call.agent, exec.signal).catch(() => undefined)
        target = resolved === undefined ? undefined : state.children.get(resolved)
        if (target === undefined) throw new Error(`No agent named "${call.agent}" on this team: ${roster()}. Leave \`agent\` out to start a new one.`)
      }
      // Reuse is the default for a follow-up: it belongs to the agent that did the task.
      let routed = ''
      if (target === undefined && tasks.length === 1 && isFollowUp(tasks[0]!)) {
        const base = baseTask(tasks[0]!)
        const owner = ownerOf(state, base, call.role)
        if (owner !== undefined) {
          target = owner
          routed = ` It went to ${agentName(owner)}, which did ${base} and holds its context.`
        }
      }
      if (target !== undefined && call.role !== target.role) throw new Error(`${agentName(target)} is a ${target.role}; a ${call.role} task needs a ${call.role} agent. Leave \`agent\` out to start one, or pick one of: ${roster()}.`)
      const role = target?.role ?? call.role
      const originalBrief = orchestration.brief(agent, call.task, call.typed(role), role)
      await orchestration.admit(agent, role, call.task, exec)
      // Reuse follows the child's original route, not today's Worker setting.
      const briefed = target === undefined ? originalBrief
        : flashBrief(role, target.route || agentRoute(agent), call.task, originalBrief, lead.approvedText ? readPlan(lead.approvedText) : undefined, cwdOf(exec))
      const scope = parseScope(call.task)
      if (call.isolate === true) {
        if (target !== undefined && target.copy === undefined) throw new Error(`${agentName(target)} works in the project itself, and an agent stays where it started. Leave \`agent\` out to start a new agent with \`isolate: true\`.`)
        if (!WRITERS.has(role) || scope?.readOnly === true) throw new Error('`isolate` gives a writer its own copy of the project. This brief writes nothing (its role or its Scope is read-only), so a copy would change nothing: leave `isolate` out.')
      }
      // In a copy of its own an agent cannot overwrite anyone, so it never waits for the files to be free.
      const apart = target === undefined ? call.isolate === true : target.copy !== undefined
      const work: Work = {
        leadId: id, role, label: call.label, task: call.task, briefed, priority: call.priority ?? 'normal', start: call.start,
        approval: NEEDS_PLAN.has(role) ? lead.approved : undefined, customCwd: call.customCwd,
        ...(target === undefined && call.isolate === true ? { isolate: true } : {}),
        named: target === undefined && call.name !== undefined,
        name: target === undefined ? nameFor(state, role, call.name) : agentName(target),
        ...(target === undefined ? {} : { childId: target.id }), ...(scope === undefined ? {} : { scope }),
      }
      const tag = tasks.join(' ')
      if (target !== undefined) {
        const run = currentRun(state, target.id)
        const busy = run?.state === 'running' || delivering.has(target.id) || interrupts.has(target.id)
        if (busy && run !== undefined) {
          const current = taskOf(state, run)
          // More on the task it is on: that goes in at its next step, as a message does.
          if (current !== undefined && tag !== '' && current === tag && options.resume !== undefined) {
            const messageId = randomUUID()
            team.sent(id, { id: messageId, childId: target.id, task: tag, kind: 'answer', text: call.label, at: Date.now() })
            try {
              await options.resume(agent, target.id, `${teamHeader(tag, 'update', 'lead')}\nYour lead sent the brief for the task you are on again, updated. Where it differs from what you were told before, this one holds:\n\n${briefed === originalBrief ? call.task : briefed}`)
            } catch (error) {
              team.unsent(id, messageId)
              throw error
            }
            team.message(id, target.id, `[${tag}] brief updated`)
            return { kind: 'message', subagentId: target.id, agent: work.name, note: `${work.name} is running ${tag}: the updated brief reaches it at its next step.` }
          }
          if (call.mode === 'interrupt' && run.state === 'running' && options.interrupt !== undefined && !interrupts.has(target.id)) {
            interrupts.set(target.id, work)
            options.interrupt(agent, target.id)
            logLine('subagent', `orchestrator interrupt ${work.name}: ${current ?? 'its task'} parked for ${tag || call.label}`)
            return { kind: 'interrupting', subagentId: target.id, agent: work.name, note: `${work.name} is being stopped on ${current ?? 'its running task'}, which is parked. It gets ${tag || 'this task'} next and goes back to ${current ?? 'the parked task'} by itself once that is reported. The stop shows as a cancelled turn in your notices: that is this interrupt, not a failure.` }
          }
          const queueId = enqueue(work, 'busy')
          return { kind: 'queued', subagentId: target.id, agent: work.name, note: `${work.name} is busy${current === undefined ? '' : ` with ${current}`}: ${queueId} waits in its queue and is delivered when it reports.${routed} Nothing else is needed from you; \`team_board\` shows the queue.` }
        }
        const writer = apart ? undefined : writerIn(state, scope, target.id)
        if (writer !== undefined) {
          const queueId = enqueue(work, 'overlap', writer)
          return { kind: 'queued', subagentId: target.id, agent: work.name, note: `${writer} is writing files this brief also writes: ${queueId} waits until that run is reported, so neither overwrites the other.${routed}` }
        }
        try {
          const { compacted } = await deliver(work)
          return { kind: 'assigned', subagentId: target.id, agent: work.name, note: `${work.name} has its next task${tag === '' ? '' : ` (${tag})`} and keeps its context.${compacted ? ' It was above the compaction mark, so its history is condensed first; the brief and the record of its work on the team are kept whole.' : ''}${routed}` }
        } catch (error) {
          if (!poolFull(error)) throw error
          const queueId = enqueue(work, 'pool')
          return { kind: 'queued', subagentId: target.id, agent: work.name, note: `Every agent slot is in use, so ${work.name} cannot wake yet: ${queueId} is delivered when one frees.${routed}` }
        }
      }
      const writer = apart ? undefined : writerIn(state, scope, undefined)
      if (writer !== undefined) {
        const queueId = enqueue(work, 'overlap', writer)
        return { kind: 'queued', subagentId: '', agent: work.name, note: `${writer} is writing files this brief also writes: ${queueId} starts ${work.name} when that run is reported, so neither overwrites the other. If both have to run now, take it back (\`team_board\` with \`cancel: "${queueId}"\`) and dispatch it with \`isolate: true\`.` }
      }
      try {
        const childId = await startNew(work)
        const copy = state.children.get(childId)?.copy
        return { kind: 'activation', subagentId: childId, agent: work.name, ...(copy === undefined ? {} : { note: `started ${role} agent ${work.name} in its own copy of the project (${copy.cwd}). What it changes there is merged into the project when it hands off; the checkpoint says what went in and what did not. Address it as "${work.name}".` }) }
      } catch (error) {
        if (!poolFull(error)) throw error
        const queueId = enqueue(work, 'pool')
        return { kind: 'queued', subagentId: '', agent: work.name, note: `Every agent slot is in use: ${queueId} starts ${work.name} when one frees. Nothing else is needed from you.` }
      }
    },
  }
  return orchestration
}
