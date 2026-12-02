// ponytail: vendored from @bacnh85/pi-web 0.17.8
// Minimal Chrome DevTools Protocol client over Node's native WebSocket —
// zero dependencies. Powers web_interact (trusted click/type/eval/wait/
// screenshot) and honest sub-500px viewport capture: headless Chrome clamps
// --window-size to 500px, but Emulation.setDeviceMetricsOverride is a real
// device-metrics emulation and immune to the clamp.
//
// Traps owned here (incidents from live UX-verify sessions):
// - Runtime.evaluate nests the value at {result:{result:{value}}} — single
//   unwrapping yields undefined and makes the page LOOK broken.
// - Synthetic element.click() grants no user activation, so clipboard writes
//   and other activation-gated APIs fail — clicks go through
//   Input.dispatchMouseEvent at the element's center instead.
// - Targets are created over the websocket (Target.createTarget), never the
//   /json/new HTTP endpoint (PUT-vs-GET drift across Chrome versions).
// - Native JS dialogs (confirm/alert/prompt/beforeunload) block the renderer
//   forever unless answered — javascriptDialogOpening is auto-answered
//   (dismiss by default, a {dialog} step arms the answer once) so a
//   confirm()-triggering click can never hang the run (issue 2026-09-18).
// - `load` is not "the page is ready". React streams Suspense content (a
//   Next.js loading.tsx page) into `<div hidden id="S:0">` and moves it into
//   place 200–400 ms AFTER load. Until then the page shows its fallback and
//   every matching element is zero-size: clicks failed as "not visible",
//   wait_for passed on the hidden copy, evaluate read the skeleton (22% of
//   sol's web_interact calls failed, 2026-11-18..12-02). So a navigation and
//   each step first wait for that reveal (settlePage), lookups skip the
//   hidden copy, and click/hover/type wait for a visible element at rest.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { assertCaptureUrl, CAPTURE_HOST_RULES_ARG, findChromeBinary } from "./chrome.js";

const DEVTOOLS_WAIT_MS = 15_000;
const NAVIGATE_TIMEOUT_MS = 15_000;
const WAIT_FOR_TIMEOUT_MS = 5_000;
const DEFAULT_STEP_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 100;
/** How long click, hover and type wait for their element to be there, visible and at rest. */
const ACTION_TIMEOUT_MS = 5_000;
const ACTION_POLL_MS = 50;
/** How long a navigation or a step waits for streamed content to be revealed. */
const SETTLE_TIMEOUT_MS = 3_000;

// ── Connection ────────────────────────────────────────────────────────────

export interface CdpFrame {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { message: string; data?: string };
  /** Sibling-of-result protocol error report (e.g. Runtime domains): kept so unwrapEvaluate can fail loudly. */
  exceptionDetails?: { text?: string; exception?: { description?: string; value?: unknown } };
  sessionId?: string;
}

export interface WsLike {
  addEventListener(type: string, fn: (ev?: { data?: unknown }) => void): void;
  removeEventListener(type: string, fn: (ev?: { data?: unknown }) => void): void;
  send(data: string): void;
  close(): void;
}

export type WsFactory = (url: string) => WsLike;

const defaultWsFactory: WsFactory = (url) => new WebSocket(url) as unknown as WsLike;

export class CdpConnection {
  private ws: WsLike;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  private listeners = new Map<string, Array<(params: Record<string, unknown>, sessionId?: string) => void>>();
  private closed = false;

  private constructor(ws: WsLike) {
    this.ws = ws;
  }

  static connect(url: string, wsFactory: WsFactory = defaultWsFactory): Promise<CdpConnection> {
    const ws = wsFactory(url);
    return new Promise<CdpConnection>((resolve, reject) => {
      const onOpen = () => {
        cleanup();
        const conn = new CdpConnection(ws);
        ws.addEventListener("message", (ev) => conn.handleMessage(String(ev?.data ?? "")));
        ws.addEventListener("close", () => conn.handleClose());
        resolve(conn);
      };
      const onErr = () => {
        cleanup();
        reject(new Error(`Chrome DevTools websocket connection failed (${url})`));
      };
      const cleanup = () => {
        ws.removeEventListener("open", onOpen);
        ws.removeEventListener("error", onErr);
      };
      ws.addEventListener("open", onOpen);
      ws.addEventListener("error", onErr);
    });
  }

  private handleClose() {
    this.closed = true;
    for (const [id, p] of this.pending) {
      p.reject(new Error(`Chrome DevTools websocket closed (pending call id ${id})`));
    }
    this.pending.clear();
  }

  private handleMessage(data: string) {
    let msg: CdpFrame;
    try {
      msg = JSON.parse(data) as CdpFrame;
    } catch {
      return;
    }
    if (typeof msg.id === "number") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        p.reject(new Error(`${msg.error.message}${msg.error.data ? `: ${msg.error.data}` : ""}`));
      } else if (msg.exceptionDetails) {
        // Shape-compatible: keep the result payload and surface the SIBLING
        // exceptionDetails so unwrapEvaluate can fail loudly. (The nested
        // Runtime.evaluate shape — exceptionDetails inside msg.result — was
        // already preserved by the plain branch; this covers domains that
        // report it beside result.)
        p.resolve({ ...(msg.result ?? {}), exceptionDetails: msg.exceptionDetails });
      } else {
        p.resolve(msg.result ?? {});
      }
      return;
    }
    if (msg.method) {
      for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params ?? {}, msg.sessionId);
    }
  }

  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>> {
    if (this.closed) return Promise.reject(new Error("Chrome DevTools connection closed"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.ws.send(JSON.stringify({ id, method, params: params ?? {}, ...(sessionId ? { sessionId } : {}) }));
      } catch (err) {
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  on(method: string, fn: (params: Record<string, unknown>, sessionId?: string) => void): void {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method)!.push(fn);
  }

  close(): void {
    this.closed = true;
    try {
      this.ws.close();
    } catch {
      // ponytail: best-effort close — Chrome gets SIGKILLed right after anyway
    }
  }
}

// ── Launch ────────────────────────────────────────────────────────────────

/** Parse <profile>/DevToolsActivePort: line 1 is the port, line 2 the browser ws path. */
export function readDevToolsPortFile(profile: string): { port: number; wsPath: string } | null {
  const file = path.join(profile, "DevToolsActivePort");
  if (!existsSync(file)) return null;
  const [portLine = "", wsPath = ""] = readFileSync(file, "utf8").trim().split("\n");
  const port = Number(portLine);
  if (!Number.isFinite(port) || port <= 0 || !wsPath) return null;
  return { port, wsPath: wsPath.trim() };
}

export interface CdpBrowser {
  connection: CdpConnection;
  /** Kill Chrome and remove the temp profile. Safe to call more than once. */
  cleanup: () => void;
}

export async function launchCdp(opts: { wsFactory?: WsFactory; devtoolsWaitMs?: number } = {}): Promise<CdpBrowser> {
  if (typeof WebSocket !== "function") {
    throw new Error(
      "Interaction needs Node >= 22 (native WebSocket). Fall back to the manual CDP recipe in the pi-ux ux-capture skill.",
    );
  }
  const chromePath = findChromeBinary();
  if (!chromePath) throw new Error("No local Chrome/Chromium found — install Chrome or set CHROME_PATH.");
  const dir = mkdtempSync(path.join(tmpdir(), "pi-web-cdp-"));
  const profile = path.join(dir, "profile");
  const child = spawn(
    chromePath,
    ["--headless", "--no-first-run", "--disable-gpu", `--user-data-dir=${profile}`, CAPTURE_HOST_RULES_ARG, "--remote-debugging-port=0", "about:blank"],
    { stdio: ["ignore", "ignore", "ignore"] },
  );
  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    // ponytail: SIGKILL without waiting for a clean Chrome exit — some
    // versions hang after writing (fresh --user-data-dir on macOS). Kill now,
    // not in the timer below: a process that exits first would never fire it,
    // and Chrome would outlive us as an orphan.
    try {
      child.kill("SIGKILL");
    } catch {
      // already gone
    }
    setTimeout(() => {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      } catch {
        // ponytail: SIGKILLed Chrome may still write profile files; leftover
        // temp state is cleaned by the OS — never fail the call over it
      }
    }, 300);
  };
  try {
    const wsUrl = await (async () => {
      const deadline = Date.now() + (opts.devtoolsWaitMs ?? DEVTOOLS_WAIT_MS);
      while (Date.now() < deadline) {
        const info = readDevToolsPortFile(profile);
        if (info) return `ws://127.0.0.1:${info.port}${info.wsPath}`;
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
      throw new Error(`Chrome did not expose a DevTools websocket within ${(opts.devtoolsWaitMs ?? DEVTOOLS_WAIT_MS) / 1000}s`);
    })();
    const connection = await CdpConnection.connect(wsUrl, opts.wsFactory);
    return { connection, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

// ── Steps ─────────────────────────────────────────────────────────────────

export type InteractStep =
  | { click: string }
  | { hover: string }
  | { type: { selector: string; text: string } }
  | { press: string }
  | { evaluate: string; label?: string }
  | { wait_for: string | number }
  | { dialog: "accept" | "dismiss" }
  | { screenshot: true };

const STEP_KEYS = ["click", "hover", "type", "press", "evaluate", "wait_for", "dialog", "screenshot"];
/** The step keys of the untuned web_interact (no hover), as before the flash tuning. */
export const PLAIN_STEP_KEYS = STEP_KEYS.filter((key) => key !== "hover");

/** Exactly one known action key per step, so bad input fails before Chrome launches.
 *  Returns the number of multi-action steps that were auto-split. */
export function validateSteps(steps: InteractStep[], stepKeys: readonly string[] = STEP_KEYS): number {
  const STEP_KEYS = stepKeys;
  let splitSteps = 0;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const keys = Object.keys(step).filter((k) => STEP_KEYS.includes(k));
    const unknown = Object.keys(step).filter((k) => !STEP_KEYS.includes(k) && k !== "label");
    // Session mining (2026-09): 42/51 web_interact failures were multi-action
    // steps (e.g. {click, screenshot}). Deterministic split: keep each action
    // key as its own step in the model's written order, sharing label/timeout.
    if (keys.length > 1 && unknown.length === 0) {
      const split = keys.map((k) => ({ [k]: (step as any)[k] }) as InteractStep);
      steps.splice(i, 1, ...split);
      splitSteps++;
      continue; // re-examine the spliced-in steps in place
    }
    if (keys.length !== 1 || unknown.length > 0) {
      throw new Error(
        `steps[${i}] must have exactly one action key (${STEP_KEYS.join(", ")}); got: ${JSON.stringify(step)}`,
      );
    }
    const key = keys[0];
    if (key === "type" && (typeof (step as any).type !== "object" || !(step as any).type?.selector)) {
      throw new Error(`type step needs { type: { selector, text } }; got: ${JSON.stringify(step)}`);
    }
    if ((key === "click" || key === "hover") && typeof (step as any)[key] !== "string") {
      throw new Error(`${key} step needs a selector string; got: ${JSON.stringify(step)}`);
    }
    if (key === "evaluate" && typeof (step as any).evaluate !== "string") {
      throw new Error(`evaluate step needs an expression string; got: ${JSON.stringify(step)}`);
    }
    if (key === "wait_for" && typeof (step as any).wait_for !== "string" && typeof (step as any).wait_for !== "number") {
      throw new Error(`wait_for step needs a selector string or a millisecond number; got: ${JSON.stringify(step)}`);
    }
    if (key === "dialog" && (step as any).dialog !== "accept" && (step as any).dialog !== "dismiss") {
      throw new Error(`dialog step needs "accept" or "dismiss"; got: ${JSON.stringify(step)}`);
    }
  }
  return splitSteps;
}

/** Unwrap Runtime.evaluate's {result:{result:{value}}} — and surface exceptions loudly. */
export function unwrapEvaluate(res: Record<string, unknown>): unknown {
  const inner = (res.result ?? {}) as { value?: unknown; description?: string; subtype?: string };
  const exc = res.exceptionDetails as { text?: string; exception?: { description?: string; value?: unknown } } | undefined;
  if (exc) {
    throw new Error(`evaluate failed: ${exc.exception?.description ?? exc.text ?? "unknown exception"}`);
  }
  return inner.value;
}

interface KeyEvent {
  code: string;
  key: string;
  windowsVirtualKeyCode: number;
  text?: string;
}

const KEY_MAP: Record<string, KeyEvent> = {
  Enter: { code: "Enter", key: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { code: "Tab", key: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { code: "Escape", key: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { code: "Backspace", key: "Backspace", windowsVirtualKeyCode: 8 },
  Delete: { code: "Delete", key: "Delete", windowsVirtualKeyCode: 46 },
  ArrowUp: { code: "ArrowUp", key: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { code: "ArrowDown", key: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowLeft: { code: "ArrowLeft", key: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { code: "ArrowRight", key: "ArrowRight", windowsVirtualKeyCode: 39 },
  " ": { code: "Space", key: " ", windowsVirtualKeyCode: 32, text: " " },
  Space: { code: "Space", key: " ", windowsVirtualKeyCode: 32, text: " " },
};

/** CDP's modifier bits, by the names models write. */
const MODIFIERS: Record<string, number> = { alt: 1, option: 1, control: 2, ctrl: 2, meta: 4, cmd: 4, command: 4, shift: 8 };

/**
 * Map a press step key to CDP keyDown/keyUp descriptors. A key is a named key,
 * a single character, or a chord such as `Control+k` or `Shift+Tab`
 * (sol and flash both sent chords; they used to fail as unsupported).
 */
export function buildPressEvents(key: string): { down: Record<string, unknown>; up: Record<string, unknown> } {
  const parts = key.length > 1 ? key.split("+") : [key];
  const chord = parts.length > 1 && parts.every((part) => part !== "");
  const main = chord ? parts[parts.length - 1] : key;
  let modifiers = 0;
  for (const part of chord ? parts.slice(0, -1) : []) {
    const bit = MODIFIERS[part.toLowerCase()];
    if (bit === undefined) throw new Error(`press: unsupported modifier "${part}" in "${key}" (Control, Shift, Alt, Meta)`);
    modifiers |= bit;
  }
  const shift = (modifiers & 8) !== 0;
  const mapped =
    KEY_MAP[main] ??
    (main.length === 1
      ? {
          code: /^[0-9]$/.test(main) ? `Digit${main}` : `Key${main.toUpperCase()}`,
          key: shift ? main.toUpperCase() : main,
          windowsVirtualKeyCode: main.toUpperCase().charCodeAt(0),
          text: shift ? main.toUpperCase() : main,
        }
      : null);
  if (!mapped) throw new Error(`press: unsupported key "${key}" (a named key, a single character, or a chord like Control+k)`);
  const { text: plain, ...rest } = mapped;
  // With Control, Alt or Meta held the key is a shortcut, not text to insert.
  const text = (modifiers & 7) === 0 ? plain : undefined;
  const held = modifiers === 0 ? {} : { modifiers };
  // Chrome leaves editing shortcuts to the embedder; select-all is the one pages rely on before typing.
  const commands = (modifiers === 2 || modifiers === 4) && main.toLowerCase() === "a" ? { commands: ["selectAll"] } : {};
  const down = text ? { type: "keyDown", ...rest, ...held, text } : { type: "rawKeyDown", ...rest, ...held, ...commands };
  const up = { type: "keyUp", ...rest, ...held };
  return { down, up };
}

export interface StepOutcome {
  label: string;
  ok: boolean;
  value?: unknown;
  error?: string;
  image?: string;
  /** Native dialogs (alert/confirm/prompt/beforeunload) that opened during this step. */
  dialogs?: string[];
}

function stepLabel(step: InteractStep): string {
  if ("click" in step) return `click ${step.click}`;
  if ("hover" in step) return `hover ${step.hover}`;
  if ("type" in step) return `type "${step.type.text.slice(0, 40)}" into ${step.type.selector}`;
  if ("press" in step) return `press ${step.press}`;
  if ("dialog" in step) return `dialog ${step.dialog}`;
  if ("evaluate" in step) return `evaluate${step.label ? ` (${step.label})` : ""}: ${step.evaluate.slice(0, 80)}`;
  if ("wait_for" in step) return `wait_for ${step.wait_for}`;
  return "screenshot";
}

/**
 * Bound any CDP await: a wedged renderer (hung evaluate, dialog race) must
 * fail loudly instead of hanging the call. Used for steps AND the post-loop
 * probe/auto-screenshot — without it a step timeout would still hang forever
 * on the unbounded probe that follows. Also bounds web_a11y's whole audit.
 */
export function raceBounded<T>(p: Promise<T>, ms: number, timeoutError: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutError)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

const stepTimeoutError = (ms: number) =>
  `timed out after ${Math.round(ms / 1000)}s — page likely blocked (native dialog?) or evaluate never resolved; raise timeout_ms for slower steps`;

// Non-async on purpose: `async` would wrap the return in a NEW promise whose
// rejection isn't covered by the mark-handled below.
export function waitForLoad(
  connection: CdpConnection,
  sessionId: string,
  timeoutMs: number = NAVIGATE_TIMEOUT_MS,
): Promise<void> {
  const promise = new Promise<void>((resolve, reject) => {
    // Register BEFORE navigate so the event can't race past us.
    const onLoaded = (_params: Record<string, unknown>, sid?: string) => {
      if (sid !== sessionId) return;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      reject(new Error(`Navigation timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    connection.on("Page.loadEventFired", onLoaded);
  });
  // Mark handled at the source: when Page.navigate rejects first (wedged Chrome
  // closes the ws), the caller never awaits this — an orphaned timer rejection
  // escalates to a fatal uncaughtException and kills pi (incident 2026-09-20).
  // Same idiom as raceGuard in gemini.ts. Awaiting still throws normally, so
  // navigation timeouts still surface as tool errors.
  promise.catch(() => {});
  return promise;
}

/** React's id for a streamed segment it has not moved into place yet: `<div hidden id="S:0">`. */
const STAGED_ID = "/S:[0-9a-f]+$/";

/**
 * Page-side element lookup for click/hover/type/wait_for. Returns every
 * match that is not inside a streamed segment React has yet to reveal (that
 * copy is in the DOM but hidden, and is moved, not cloned), how many were
 * dropped for that reason, and the helpers the callers share.
 *
 * A selector is CSS, or (tuned tool only) Playwright's `text=Label` form,
 * which models write from habit (a 2026-11-21 flash smoke sent
 * `{click:"text=Account"}`). `text=` picks the deepest visible element whose
 * text contains the label, preferring an exact match.
 */
const LOOKUP = `(s, extended) => {
  const staged = (e) => { for (let h = e.closest("div[hidden][id]"); h; h = h.parentElement && h.parentElement.closest("div[hidden][id]")) if (${STAGED_ID}.test(h.id)) return true; return false; };
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (n) => "<" + n.tagName.toLowerCase() + (n.id ? "#" + n.id : "") + (typeof n.className === "string" && n.className.trim() ? "." + n.className.trim().split(/\\s+/).slice(0, 2).join(".") : "") + ">";
  const why = (e) => { for (let n = e; n; n = n.parentElement) if (getComputedStyle(n).display === "none") return (n === e ? "it" : "its ancestor " + name(n)) + " is display:none"; return "it has no layout box"; };
  let found;
  if (extended && s.startsWith("text=")) {
    let t = s.slice(5).trim();
    if (/^(["']).*\\1$/.test(t)) t = t.slice(1, -1);
    const norm = (v) => (v || "").replace(/\\s+/g, " ").trim();
    const hits = [...document.querySelectorAll("body *")].filter((e) => norm(e.textContent).includes(t) && shown(e));
    const deepest = hits.filter((e) => ![...e.children].some((c) => norm(c.textContent).includes(t)));
    const pick = deepest.find((e) => norm(e.textContent) === t) || deepest[0];
    found = pick ? [pick] : [];
  } else found = [...document.querySelectorAll(s)];
  const all = found.filter((e) => !staged(e));
  return { all, staged: found.length - all.length, shown, why };
}`;

/** The lookup call for one selector; `extended` (the tuned web_interact) resolves `text=` too. */
function lookup(selector: string, extended: boolean): string {
  return `(${LOOKUP})(${JSON.stringify(selector)}, ${extended})`;
}

/** True while the document is still streaming in, or React holds streamed content it has not revealed. */
const STREAM_PENDING = `(() => { if (document.readyState === "loading") return true; for (const d of document.querySelectorAll("div[hidden][id]")) if (${STAGED_ID}.test(d.id)) return true; return false; })()`;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A CDP call that lost its document to a navigation; the same call on the new document can succeed. */
function navigatedAway(err: unknown): boolean {
  return /Execution context was destroyed|Cannot find context|Inspected target navigated/i.test(err instanceof Error ? err.message : String(err));
}

/**
 * Wait, bounded, until the page is past its streaming phase (see the trap
 * note at the top). Returns at once on a page that is already there, which
 * is every page that does not stream. Never throws: a closed or wedged page
 * is the following step's error to report.
 */
export async function settlePage(connection: CdpConnection, sessionId: string, timeoutMs: number = SETTLE_TIMEOUT_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    let pending: unknown;
    try {
      pending = unwrapEvaluate(await connection.send("Runtime.evaluate", { expression: STREAM_PENDING, returnByValue: true }, sessionId));
    } catch (err) {
      if (!navigatedAway(err)) return;
      pending = true;
    }
    if (!pending || Date.now() >= deadline) return;
    await sleep(ACTION_POLL_MS);
  }
}

type ActionProbe =
  | { state: "missing"; staged: number }
  | { state: "hidden"; count: number; why: string }
  | { state: "unfocusable" }
  | { state: "ready"; x: number; y: number; w: number; h: number };

/** One Runtime.evaluate of an action probe; a navigation under it reads as "not there yet". */
async function probeAction(connection: CdpConnection, sessionId: string, expression: string): Promise<ActionProbe> {
  try {
    return unwrapEvaluate(await connection.send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)) as ActionProbe;
  } catch (err) {
    if (navigatedAway(err)) return { state: "missing", staged: 0 };
    throw err;
  }
}

function actionError(probe: ActionProbe, selector: string): Error {
  if (probe.state === "hidden") {
    // A zero-size rect (display:none etc.) would put the trusted click at
    // the viewport origin — hitting whatever interactive element lives
    // there WITH user activation while reporting ok. Fail loudly instead.
    return new Error(`element not visible (zero size): ${selector} — ${probe.why}${probe.count > 1 ? ` (${probe.count} matches, none visible)` : ""}`);
  }
  if (probe.state === "unfocusable") return new Error(`element is not focusable: ${selector}`);
  return new Error(`no element matches ${selector}${probe.state === "missing" && probe.staged > 0 ? " (it is in content the page has not revealed yet)" : ""}`);
}

/**
 * The point to click or hover: the first VISIBLE match, scrolled into view,
 * once its box is the same on two looks in a row. Waits up to
 * ACTION_TIMEOUT_MS for that, because a page that has fired `load` may still
 * be hydrating, streaming, or running an entrance animation; a click at a
 * moving element's old position lands on nothing and still reports ok.
 * An element that never rests (a looping animation) is clicked where it is.
 */
async function actionPoint(connection: CdpConnection, sessionId: string, selector: string, extended: boolean): Promise<{ x: number; y: number }> {
  const expression = `(() => { const q = ${lookup(selector, extended)}; if (!q.all.length) return { state: "missing", staged: q.staged }; const el = q.all.find(q.shown); if (!el) return { state: "hidden", count: q.all.length, why: q.why(q.all[0]) }; el.scrollIntoView({ block: "center", behavior: "instant" }); const r = el.getBoundingClientRect(); return { state: "ready", x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; })()`;
  const deadline = Date.now() + ACTION_TIMEOUT_MS;
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  let last: ActionProbe | undefined;
  for (;;) {
    const probe = await probeAction(connection, sessionId, expression);
    if (probe.state === "ready" && last?.state === "ready" && near(last.x, probe.x) && near(last.y, probe.y) && near(last.w, probe.w) && near(last.h, probe.h)) return probe;
    last = probe;
    if (Date.now() >= deadline) break;
    await sleep(ACTION_POLL_MS);
  }
  if (last.state === "ready") return last;
  throw actionError(last, selector);
}

/**
 * Focus the element a type step writes into, waiting like {@link actionPoint}
 * does. A match with no box is still tried, as before: a zero-size input can
 * take focus, a display:none one cannot.
 */
async function focusForTyping(connection: CdpConnection, sessionId: string, selector: string, extended: boolean): Promise<void> {
  const expression = `(() => { const q = ${lookup(selector, extended)}; if (!q.all.length) return { state: "missing", staged: q.staged }; const el = q.all.find(q.shown) || q.all[0]; el.focus(); if (document.activeElement === el) return { state: "ready", x: 0, y: 0, w: 0, h: 0 }; return q.shown(el) ? { state: "unfocusable" } : { state: "hidden", count: q.all.length, why: q.why(el) }; })()`;
  const deadline = Date.now() + ACTION_TIMEOUT_MS;
  for (;;) {
    const probe = await probeAction(connection, sessionId, expression);
    if (probe.state === "ready") return;
    if (Date.now() >= deadline) {
      if (probe.state === "hidden") throw new Error(`element is not focusable: ${selector} — ${probe.why}`);
      throw actionError(probe, selector);
    }
    await sleep(ACTION_POLL_MS);
  }
}

async function runStep(
  connection: CdpConnection,
  sessionId: string,
  step: InteractStep,
  extended = false,
): Promise<StepOutcome> {
  const label = stepLabel(step);
  try {
    if ("click" in step || "hover" in step) {
      const selector = "click" in step ? step.click : step.hover;
      const point = await actionPoint(connection, sessionId, selector, extended);
      // Trusted pointer input: a real mouseMoved is what fires :hover,
      // mouseenter/mouseover and hover-revealed menus; el.dispatchEvent does not.
      // The tuned tool also moves before a click, as a user's pointer would.
      if (extended || "hover" in step) await connection.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y, button: "none", buttons: 0 }, sessionId);
      if ("hover" in step) return { label, ok: true };
      // Trusted input via CDP mouse events — synthetic el.click() grants no
      // user activation (clipboard writes etc. would fail).
      await connection.send(
        "Input.dispatchMouseEvent",
        { type: "mousePressed", x: point.x, y: point.y, button: "left", buttons: 1, clickCount: 1 },
        sessionId,
      );
      await connection.send(
        "Input.dispatchMouseEvent",
        { type: "mouseReleased", x: point.x, y: point.y, button: "left", buttons: 0, clickCount: 1 },
        sessionId,
      );
      return { label, ok: true };
    }
    if ("type" in step) {
      await focusForTyping(connection, sessionId, step.type.selector, extended);
      await connection.send("Input.insertText", { text: step.type.text }, sessionId);
      return { label, ok: true };
    }
    if ("press" in step) {
      const { down, up } = buildPressEvents(step.press);
      await connection.send("Input.dispatchKeyEvent", down, sessionId);
      await connection.send("Input.dispatchKeyEvent", up, sessionId);
      return { label, ok: true };
    }
    if ("evaluate" in step) {
      const value = unwrapEvaluate(
        await connection.send(
          "Runtime.evaluate",
          { expression: step.evaluate, returnByValue: true, awaitPromise: true },
          sessionId,
        ),
      );
      return { label, ok: true, value };
    }
    if ("wait_for" in step) {
      if (typeof step.wait_for === "number") {
        await new Promise((r) => setTimeout(r, step.wait_for as number));
        return { label, ok: true };
      }
      // Present, and not in the hidden copy React has yet to reveal. Presence,
      // not visibility: pages wait on hidden things too (a file input).
      const expression = `${lookup(step.wait_for, extended)}.all.length > 0`;
      const deadline = Date.now() + WAIT_FOR_TIMEOUT_MS;
      while (Date.now() < deadline) {
        const found = await connection
          .send("Runtime.evaluate", { expression, returnByValue: true }, sessionId)
          .then(unwrapEvaluate, (err) => {
            if (navigatedAway(err)) return false;
            throw err;
          });
        if (found) return { label, ok: true };
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
      throw new Error(`${step.wait_for} not found within ${WAIT_FOR_TIMEOUT_MS / 1000}s`);
    }
    // screenshot
    const shot = await connection.send("Page.captureScreenshot", { format: "png" }, sessionId);
    const image = shot.data as string;
    return { label, ok: true, image };
  } catch (err) {
    return { label, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// ── Orchestration ─────────────────────────────────────────────────────────

export interface ViewportOpts {
  width: number;
  height?: number;
  device_scale_factor?: number;
}

const PERMISSION_ALIASES: Record<string, string> = {
  // Friendly names → the only spelling CDP Browser.grantPermissions accepts
  // (it rejects "clipboard-read"/"clipboard-write" outright).
  "clipboard-read": "clipboardReadWrite",
  "clipboard-write": "clipboardSanitizedWrite",
};

export interface InteractionOpts {
  url: string;
  steps?: InteractStep[];
  viewport?: ViewportOpts;
  reducedMotion?: boolean;
  grant?: string[];
  /** Extra settle time after load, seconds (lets staggered reveals finish). */
  waitForSec?: number;
  /** Per-step budget in ms (default 60s) — a step exceeding it fails with the reason. */
  stepTimeoutMs?: number;
  /**
   * false skips the automatic final screenshot when every step succeeded (a
   * read-only probe). A failed run still captures one; an explicit
   * `{screenshot:true}` step always does.
   */
  screenshot?: boolean;
  /** The tuned web_interact: `text=` selectors and a pointer move before each click. */
  extended?: boolean;
  signal?: AbortSignal;
  wsFactory?: WsFactory;
}

export interface InteractionResult {
  outcomes: StepOutcome[];
  /** Base64 PNG of the last screenshot step (or the automatic final one). */
  screenshot?: string;
  probe: { scrollWidth?: number; innerWidth?: number };
  /** Uncaught exceptions and console.error/assert lines (deduped, capped). */
  consoleErrors?: string[];
  /** Every native dialog the run answered, e.g. `confirm("Delete?") → dismissed`. */
  dialogs?: string[];
  /** Set when a step triggered a navigation — later steps ran on the NEW document. */
  navigatedTo?: string;
  /** Steps that were multi-action on input and were auto-split by validateSteps. */
  splitSteps?: number;
}

/**
 * One attached page in one launched Chrome: the listeners that collect
 * console errors, dialogs and in-step navigations stay registered for the
 * page's life, and the per-call fields are reset by {@link resetCallState}.
 * `runInteraction` opens one per call; a persistent browser session keeps
 * one across calls.
 */
export interface PageHandle {
  connection: CdpConnection;
  sessionId: string;
  consoleErrors: string[];
  dialogs: string[];
  navigatedTo?: string;
  /** Kill Chrome and remove the profile. Safe to call more than once. */
  cleanup: () => void;
  /** @internal one-shot answer for the next native dialog */
  armedDialog?: "accept" | "dismiss";
  /** @internal in-step navigation tracking is off while navigatePage runs */
  tracking: boolean;
}

/** Clear what one call reports, before that call navigates or runs steps. */
export function resetCallState(page: PageHandle): void {
  page.consoleErrors.length = 0;
  page.dialogs.length = 0;
  page.navigatedTo = undefined;
  page.armedDialog = undefined;
}

/** Viewport and reduced-motion emulation; applied before a navigation so load-time styling sees it. */
export async function applyEmulation(page: PageHandle, opts: { viewport?: ViewportOpts; reducedMotion?: boolean }): Promise<void> {
  const send = (method: string, params?: Record<string, unknown>) => page.connection.send(method, params, page.sessionId);
  if (opts.viewport) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: opts.viewport.width,
      height: opts.viewport.height ?? 800,
      deviceScaleFactor: opts.viewport.device_scale_factor ?? 1,
      mobile: false,
    });
  }
  if (opts.reducedMotion !== undefined) {
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: opts.reducedMotion ? "reduce" : "" }],
    });
  }
}

/** Launch Chrome, attach one blank page, apply emulation and arm the collectors. */
export async function openPage(opts: { viewport?: ViewportOpts; reducedMotion?: boolean; wsFactory?: WsFactory } = {}): Promise<PageHandle> {
  const browser = await launchCdp({ wsFactory: opts.wsFactory });
  try {
    const connection = browser.connection;
    const target = await connection.send("Target.createTarget", { url: "about:blank" });
    const targetId = target.targetId as string;
    const sessionId = ((await connection.send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string })
      .sessionId;
    const page: PageHandle = { connection, sessionId, consoleErrors: [], dialogs: [], cleanup: browser.cleanup, tracking: false };
    const send = (method: string, params?: Record<string, unknown>) => connection.send(method, params, sessionId);

    // Emulation BEFORE navigation so load-time animations/styling see the
    // emulated environment (honest 390px render, no entrance-animation blanks).
    await applyEmulation(page, { viewport: opts.viewport, reducedMotion: opts.reducedMotion ? true : undefined });

    await send("Page.enable");
    // Console collection: a page that logs errors while rendering is broken in
    // a way no screenshot shows. Enabled before navigation; every message is
    // advisory data for the caller (ux_audit reports it, nothing blocks on it).
    const recordError = (text: string) => {
      const line = text.replace(/\s+/g, " ").trim().slice(0, 200);
      if (line !== "" && !page.consoleErrors.includes(line) && page.consoleErrors.length < 10) page.consoleErrors.push(line);
    };
    const describeArg = (arg: unknown): string => {
      const value = (arg as { value?: unknown; description?: string } | undefined)?.value ?? (arg as { description?: string } | undefined)?.description;
      if (typeof value === "string") return value;
      if (value === undefined) return "";
      try {
        return JSON.stringify(value);
      } catch {
        return String(value);
      }
    };
    connection.on("Runtime.exceptionThrown", (params, sid) => {
      if (sid !== sessionId) return;
      const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
      recordError(details?.exception?.description ?? details?.text ?? "uncaught exception");
    });
    connection.on("Runtime.consoleAPICalled", (params, sid) => {
      if (sid !== sessionId) return;
      const type = String(params.type ?? "");
      if (type !== "error" && type !== "assert") return;
      const args = Array.isArray(params.args) ? (params.args as unknown[]) : [];
      recordError(args.map(describeArg).filter((part) => part !== "").join(" "));
    });
    connection.on("Log.entryAdded", (params, sid) => {
      if (sid !== sessionId) return;
      const entry = params.entry as { level?: string; text?: string } | undefined;
      if (entry?.level === "error") recordError(entry.text ?? "");
    });
    // Best-effort: a Chrome build without these domains must not fail the run.
    await Promise.allSettled([send("Runtime.enable"), send("Log.enable")]);
    // Native JS dialogs block the renderer forever unless answered — answer
    // every one (default dismiss; a {dialog} step arms the answer once) and
    // record it so the model sees what happened (issue 2026-09-18).
    connection.on("Page.javascriptDialogOpening", (params, sid) => {
      if (sid !== sessionId) return;
      const accept = page.armedDialog === "accept";
      page.armedDialog = undefined;
      const type = String(params.type ?? "dialog");
      const message = String(params.message ?? "").slice(0, 80);
      page.dialogs.push(`${type}("${message}") → ${accept ? "accepted" : "dismissed"}`);
      // ponytail: best-effort answer — a dialog already gone must not fail the run
      connection.send("Page.handleJavaScriptDialog", { accept }, sessionId).catch(() => {});
    });
    // Track IN-STEP navigations only. Real Chrome fires frameNavigated for a
    // requested navigation too, so tracking is off while navigatePage runs.
    connection.on("Page.frameNavigated", (params, sid) => {
      if (sid !== sessionId || !page.tracking) return;
      const frame = params.frame as { url?: string; parentId?: string } | undefined;
      // Only the MAIN frame (subframes carry a parentId) — an iframe refreshing
      // mid-step is not a page navigation.
      if (!frame || frame.parentId) return;
      const url = frame.url;
      if (url && !url.startsWith("about:")) page.navigatedTo = url;
    });
    return page;
  } catch (err) {
    browser.cleanup();
    throw err;
  }
}

/** Navigate the page and wait for its load event, then the optional settle time. */
export async function navigatePage(page: PageHandle, url: string, waitForSec?: number): Promise<void> {
  assertCaptureUrl(url);
  page.tracking = false;
  try {
    const loaded = waitForLoad(page.connection, page.sessionId);
    await page.connection.send("Page.navigate", { url }, page.sessionId);
    await loaded;
  } finally {
    page.tracking = true;
  }
  await raceBounded(settlePage(page.connection, page.sessionId), SETTLE_TIMEOUT_MS + 1_000, "settle timed out").catch(() => {});
  if (waitForSec) await new Promise((r) => setTimeout(r, Math.round(waitForSec * 1000)));
}

/** Steps as the tools accept them: `wait_ms` folded into `wait_for`, declined captures dropped. */
export function prepareSteps(raw: InteractStep[] | undefined, stepKeys: readonly string[] = STEP_KEYS): { steps: InteractStep[]; splitSteps: number } {
  // Tool-schema shape is flattened (one optional action field per step object)
  // because Z.ai's anthropic-compatible endpoint rejects anyOf nested inside
  // anyOf with 400/1210 — map the split wait_ms field back onto wait_for.
  const steps: InteractStep[] = (raw ?? [])
    .map((s) =>
      (s as { wait_ms?: number }).wait_ms !== undefined
        ? { wait_for: (s as unknown as { wait_ms: number }).wait_ms }
        : s,
    )
    .filter((s) => (s as { screenshot?: unknown }).screenshot !== false); // {screenshot:false} = declined capture
  return { steps, splitSteps: validateSteps(steps, stepKeys) };
}

/** Run validated steps on an open page, then the overflow probe and the final capture. */
export async function runOnPage(
  page: PageHandle,
  opts: { steps: InteractStep[]; splitSteps?: number; grant?: string[]; stepTimeoutMs?: number; screenshot?: boolean; extended?: boolean; signal?: AbortSignal },
): Promise<InteractionResult> {
  const { connection, sessionId } = page;
  const send = (method: string, params?: Record<string, unknown>) => connection.send(method, params, sessionId);
  const stepTimeoutMs = opts.stepTimeoutMs ?? DEFAULT_STEP_TIMEOUT_MS;
  if (opts.grant?.length) {
    await connection.send("Browser.grantPermissions", {
      permissions: opts.grant.map((p) => PERMISSION_ALIASES[p] ?? p),
    });
  }

  const outcomes: StepOutcome[] = [];
  let screenshot: string | undefined;
  for (const step of opts.steps) {
    opts.signal?.throwIfAborted();
    const seenDialogs = page.dialogs.length;
    let outcome: StepOutcome;
    if ("dialog" in step) {
      page.armedDialog = step.dialog;
      outcome = { label: stepLabel(step), ok: true };
    } else {
      const label = stepLabel(step);
      // A step can follow a navigation the step before it caused: let that
      // document finish streaming first (free when nothing is in flight).
      const run = settlePage(connection, sessionId).then(() => runStep(connection, sessionId, step, opts.extended === true));
      outcome = await raceBounded(run, stepTimeoutMs, stepTimeoutError(stepTimeoutMs))
        .catch((err: Error) => ({ label, ok: false as const, error: err.message }));
      // The arm covers exactly the step that follows it — an unconsumed
      // accept must not silently approve an unrelated dialog steps later.
      page.armedDialog = undefined;
    }
    if (page.dialogs.length > seenDialogs) outcome.dialogs = page.dialogs.slice(seenDialogs);
    outcomes.push(outcome);
    if (outcome.image) screenshot = outcome.image;
    if (!outcome.ok) break; // fail fast — later steps depend on earlier ones
  }
  const failed = outcomes.some((outcome) => !outcome.ok);

  // Probe is advisory: a failed readout (ws closed after abort, target
  // crash mid-steps) must never discard collected outcomes or screenshots.
  let probe: { scrollWidth?: number; innerWidth?: number } = {};
  try {
    const probeRaw = unwrapEvaluate(
      await raceBounded(
        send("Runtime.evaluate", {
          expression: "JSON.stringify({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth })",
          returnByValue: true,
        }),
        stepTimeoutMs,
        "overflow probe timed out (renderer wedged?)",
      ),
    );
    probe = JSON.parse(String(probeRaw));
  } catch {
    // ponytail: advisory — leave probe empty
  }

  // Auto-final whenever no image was captured yet — including when a
  // requested screenshot step failed or was skipped by fail-fast — unless the
  // caller declined it for a run that went through.
  if (!screenshot && (opts.screenshot !== false || failed)) {
    try {
      const shot = await raceBounded(
        send("Page.captureScreenshot", { format: "png" }),
        stepTimeoutMs,
        "final screenshot timed out (renderer wedged?)",
      );
      screenshot = shot.data as string;
    } catch {
      // ponytail: advisory — collected outcomes matter more than the PNG
    }
  }

  return {
    outcomes,
    screenshot,
    probe,
    ...(page.consoleErrors.length ? { consoleErrors: [...page.consoleErrors] } : {}),
    ...(page.dialogs.length ? { dialogs: [...page.dialogs] } : {}),
    ...(page.navigatedTo ? { navigatedTo: page.navigatedTo } : {}),
    ...(opts.splitSteps ? { splitSteps: opts.splitSteps } : {}),
  };
}

/**
 * One call = one browser lifecycle: launch, emulate, navigate, run steps,
 * screenshot + overflow probe, teardown. No session state survives the call.
 */
export async function runInteraction(opts: InteractionOpts): Promise<InteractionResult> {
  assertCaptureUrl(opts.url);
  const { steps, splitSteps } = prepareSteps(opts.steps);
  if (opts.signal?.aborted) throw new Error("Aborted before launch");

  const page = await openPage({ viewport: opts.viewport, reducedMotion: opts.reducedMotion, wsFactory: opts.wsFactory });
  const onAbort = () => page.cleanup();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  try {
    // An abort that landed while Chrome was starting fired before the listener existed.
    opts.signal?.throwIfAborted();
    await navigatePage(page, opts.url, opts.waitForSec);
    return await runOnPage(page, { steps, splitSteps, grant: opts.grant, stepTimeoutMs: opts.stepTimeoutMs, screenshot: opts.screenshot, extended: opts.extended, signal: opts.signal });
  } finally {
    opts.signal?.removeEventListener("abort", onAbort);
    page.cleanup();
  }
}
