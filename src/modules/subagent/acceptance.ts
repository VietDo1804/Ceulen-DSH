/**
 * A verdict per acceptance criterion. The plan's `## Acceptance` lists the
 * checks for the whole result (./leadplan.ts numbers them A1, A2, …, plus
 * `LIVE` for a Delivery line that ends live); the tester that runs the plan's
 * last step gets them in its brief and answers each with one line: pass, fail
 * or not run, and what it did. The checkpoint notice names what failed, what
 * was not run and what got no verdict.
 *
 * Nothing here blocks. Three real runs were replayed before this was built
 * (2026-12-07): in each a tester already checked the result where the user
 * would meet it, with commands and counts, so a gate would have changed
 * nothing. What was lost was a thing a tester saw and nobody had to judge.
 *
 * Pure text in, text out; ./orchestrator.ts wires it in.
 */
import { lastTesters, type LeadPlan, type PlanCriterion } from './leadplan.js'

export type Verdict = 'pass' | 'fail' | 'not run'

/** One verdict line of a tester's report. */
export interface CriterionLine {
  readonly id: string
  readonly verdict: Verdict
  /** What the tester did and saw, as it wrote it; empty when the line stops at the verdict. */
  readonly evidence: string
}

/** A criterion id named in a brief: `A2`, `LIVE`. A cell range (`A1:BM2`) is not one. */
const NAMED = /(?<![\w:$.])(?:A\d+(?![\w]|:\S)|LIVE\b)/g
const ACCEPTANCE_FIELD = /^[\s>*#-]*(?:\*\*|__)?Acceptance(?:\*\*|__)?\s*:(?:\*\*|__)?[ \t]*(.*)$/im
/** The line that opens the next labelled field of a brief. */
const NEXT_FIELD = /^[\s>*#-]*(?:\*\*|__)?(?!LIVE\b)[A-Z][A-Za-z]{2,14}(?:\*\*|__)?\s*:/

/** The criterion ids a brief names in its `Acceptance:` field, in the order written. */
export function briefCriteria(task: string): string[] {
  const match = ACCEPTANCE_FIELD.exec(task)
  if (match === null) return []
  const rest = task.slice(match.index + match[0].length).split('\n').slice(1)
  const end = rest.findIndex(line => NEXT_FIELD.test(line) || /^\s*---\s*$/.test(line))
  const field = [match[1] ?? '', ...(end === -1 ? rest : rest.slice(0, end))].join('\n')
  return [...new Set(field.match(NAMED) ?? [])]
}

/**
 * The criteria one tester brief is to judge: the ones its `Acceptance:` field
 * names, else every criterion when its plan task is the plan's last tester
 * step. `unknown` holds named ids the plan does not have.
 */
export function assigned(plan: Pick<LeadPlan, 'criteria' | 'rows'>, tasks: readonly string[], named: readonly string[]): { criteria: PlanCriterion[]; unknown: string[] } {
  const known = new Map(plan.criteria.map(criterion => [criterion.id, criterion]))
  if (named.length > 0) {
    return { criteria: named.flatMap(id => (known.has(id) ? [known.get(id)!] : [])), unknown: named.filter(id => !known.has(id)) }
  }
  const last = lastTesters(plan.rows)
  return { criteria: tasks.some(task => last.includes(task)) ? [...plan.criteria] : [], unknown: [] }
}

/** What a tester is told when it gets criteria to judge. */
export function acceptRules(criteria: readonly PlanCriterion[]): string {
  return [
    '- Acceptance pass: judge the finished result against these criteria of the plan the user approved, on the project as it stands now. Do what the user will do: run the command, or open the address the criterion names and take the user\'s path through it.',
    ...criteria.map(criterion => `  ${criterion.id}: ${criterion.text}`),
    '- Open CHECKS with one line per criterion: `A1: pass — <the command, its exit code and counts; or the address, the steps and what you saw>`, `A2: fail — <what you did, what should have happened, what did>`, `A3: not run — <what stood in the way>`.',
    '- Something you saw that is wrong makes its criterion `fail`: a remark beside a `pass` is lost. A criterion you did not exercise yourself is `not run`, never `pass`. Do not fix what fails: it goes back to the worker that built it.',
    '- What you notice outside these criteria is one `beyond:` line under DEVIATIONS; the lead passes it to the user.',
  ].join('\n')
}

const VERDICT = /^[ \t>*"|-]*(?:\*\*|__|`)?(A\d+|LIVE)(?:\*\*|__|`)?[ \t]*(?:\([^)\n]{0,80}\)[ \t]*)?(?:[:·—–|-][ \t]*)?(?:\*\*|__|`)?(pass(?:ed)?|fail(?:ed|s)?|not[ -]run)\b(?:\*\*|__|`)?[ \t:;,.·—–|-]*(.*)$/gim
const EVIDENCE_CHARS = 300

/** The verdict lines of a report; a criterion judged twice keeps its last line. */
export function parseAcceptance(text: string): CriterionLine[] {
  const lines = new Map<string, CriterionLine>()
  for (const match of text.matchAll(VERDICT)) {
    const word = match[2]!.toLowerCase()
    const verdict: Verdict = word.startsWith('pass') ? 'pass' : word.startsWith('fail') ? 'fail' : 'not run'
    const id = match[1]!.toUpperCase()
    const evidence = (match[3] ?? '').replace(/["',|\s]+$/, '').replace(/\s+/g, ' ').trim().slice(0, EVIDENCE_CHARS)
    lines.delete(id)
    lines.set(id, { id, verdict, evidence })
  }
  return [...lines.values()]
}

/** One settled run, as far as the verdicts need it. */
export interface JudgedRun {
  readonly role: string
  readonly label: string
  readonly state: string
  readonly name?: string
  /** The criteria this run was to judge. */
  readonly criteria?: readonly string[]
  readonly acceptance?: readonly CriterionLine[]
}

const SHOWN_CHARS = 160
const NAME_CHARS = 70
/** Shortened to fit a notice line, without the full stop the sentence around it adds. */
const cut = (text: string, chars: number): string => (text.length <= chars ? text.replace(/\.+$/, '') : `${text.slice(0, chars - 1).trimEnd()}…`)

/**
 * What the verdicts of one wave ask of the lead. Only a tester's lines count:
 * a worker's `A1: pass` is the builder's own word.
 */
export function acceptFindings(runs: readonly JudgedRun[], criteria: readonly PlanCriterion[]): string[] {
  const texts = new Map(criteria.map(criterion => [criterion.id, criterion.text]))
  // The lead wrote the plan's checks as bullets and may not know which one the harness numbered A3.
  const named = (id: string): string => (texts.has(id) && id !== 'LIVE' ? `${id} (${cut(texts.get(id)!, NAME_CHARS)})` : id)
  const findings: string[] = []
  for (const run of runs) {
    if (run.role !== 'tester') continue
    const who = run.name ?? `${run.role} · ${run.label}`
    const lines = run.acceptance ?? []
    for (const line of lines) {
      if (line.verdict === 'fail') findings.push(`${named(line.id)} failed (${who}): ${cut(line.evidence, SHOWN_CHARS) || 'no detail given'}. It breaks the plan: a follow-up for the worker that built it, then the same tester checks ${line.id} again`)
      else if (line.verdict === 'not run') findings.push(`${named(line.id)} was not run (${who}): ${cut(line.evidence, SHOWN_CHARS) || 'no reason given'}. Your report to the user names it under the Delivery line`)
      else if (line.evidence === '') findings.push(`${named(line.id)} says pass with no evidence: ask ${who} what it ran`)
    }
    // A run that did not finish is named as unfinished already.
    const silent = run.state === 'completed' ? (run.criteria ?? []).filter(id => !lines.some(line => line.id === id)) : []
    if (silent.length > 0) findings.push(`${who} gave no verdict for ${silent.map(named).join(', ')}: ask it with \`send_message\`; it still has what it saw`)
  }
  return findings
}
