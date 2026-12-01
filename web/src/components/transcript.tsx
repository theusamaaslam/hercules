"use client";

import * as React from "react";
import {
  CheckIcon,
  ChevronDown,
  ChevronRight,
  CopyIcon,
  CrosshairIcon,
  Flag,
  MessageSquare,
  PaperclipIcon,
  ShieldAlertIcon,
  Terminal,
  UserIcon,
  Wrench,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { intlLocale, t } from "@/i18n";
import { Markdown } from "@/components/markdown";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ApprovalDetail } from "@/components/approval-records";
import { reportsBashExit127 } from "@/lib/bash-exit-status";
import type { Activity, InterceptPending } from "@/lib/types";

// ---- per-agent lane marker (planner + work#1/#2/#3 …) -------------------------
// Lane identity is a chart-series colour token, never a raw palette value.
const workerColors = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
];
function workerColor(name: string): string {
  if (name === "planner") return "bg-sev-medium"; // the intent generator, distinct
  if (name === "mainagent") return "bg-primary";
  const m = /#(\d+)/.exec(name);
  const i = m ? (parseInt(m[1], 10) - 1) % workerColors.length : 0;
  return workerColors[Math.max(0, i)];
}

// useInView latches true when the ref'd element first comes within `rootMargin` of
// the enclosing scroll viewport. Blocks that always show their full body (user
// bubbles, answers) use it to defer fetching that body until they're about to be
// seen — so opening a long thread doesn't fire a detail request for every off-
// screen step. Observes the ScrollArea viewport (falls back to eager load when
// IntersectionObserver is unavailable, e.g. SSR).
function useInView(rootMargin = "400px"): [React.RefObject<HTMLDivElement | null>, boolean] {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = React.useState(false);
  React.useEffect(() => {
    if (inView) return; // latch: once seen, stop observing
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const root = el.closest('[data-slot="scroll-area-viewport"]') as HTMLElement | null;
    const ob = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setInView(true);
      },
      { root, rootMargin },
    );
    ob.observe(el);
    return () => ob.disconnect();
  }, [inView, rootMargin]);
  return [ref, inView];
}

// A tool group pairs a tool_use with its matching tool_result (by tool_use_id);
// a run of consecutive conversational steps (text/thinking/result) from the same
// agent is one "message".
type Group =
  | { type: "user"; key: number; step: Activity; intent?: boolean }
  | { type: "answer"; key: number; step: Activity }
  | { type: "round"; key: number; label: string }
  | { type: "tool"; key: number; worker: string; use?: Activity; result?: Activity }
  | { type: "msg"; key: number; worker: string; steps: Activity[] }
  | { type: "intercept"; key: number; step: Activity };

type ToolGroup = Extract<Group, { type: "tool" }>;

function groupSteps(steps: Activity[], chat: boolean): Group[] {
  const out: Group[] = [];
  const byToolId = new Map<string, ToolGroup>();
  for (const s of steps) {
    if (s.kind === "usage") continue; // live token-usage marker — not a rendered step
    if (s.kind === "round") {
      out.push({ type: "round", key: s.seq, label: s.summary || t("New round") }); // planner round boundary
      continue;
    }
    if (s.kind === "intercept_request") {
      out.push({ type: "intercept", key: s.seq, step: s });
      continue;
    }
    if (s.kind === "user" || s.kind === "intent") {
      // human turn OR the LLM-generated intent leading a worker session — both are
      // right-aligned bubbles; `intent` swaps the avatar to a non-human icon.
      out.push({ type: "user", key: s.seq, step: s, intent: s.kind === "intent" });
      continue;
    }
    // In a chat (main agent) the assistant's text/result IS the answer — render it
    // full (markdown), never collapsed. thinking still folds into a compact block.
    if (s.kind === "result" || (chat && s.kind === "text")) {
      out.push({ type: "answer", key: s.seq, step: s });
      continue;
    }
    if (s.kind === "tool_use") {
      const g: ToolGroup = { type: "tool", key: s.seq, worker: s.worker, use: s };
      if (s.tool_use_id) byToolId.set(s.tool_use_id, g);
      out.push(g);
      continue;
    }
    if (s.kind === "tool_result") {
      // bind to its tool_use by id (NOT adjacency — tools can run in parallel)
      const g = s.tool_use_id ? byToolId.get(s.tool_use_id) : undefined;
      if (g && !g.result) g.result = s;
      else out.push({ type: "tool", key: s.seq, worker: s.worker, result: s }); // orphan result
      continue;
    }
    const last = out[out.length - 1];
    if (last && last.type === "msg" && last.worker === s.worker) last.steps.push(s);
    else out.push({ type: "msg", key: s.seq, worker: s.worker, steps: [s] });
  }
  return out;
}

// A rendered block is either one group or a folded run of same-worker tool calls.
// Only finished, successful calls fold: a failure or an in-flight call always
// stands alone so it can never be hidden inside a collapsed cluster.
type Block =
  | { type: "single"; key: string; group: Group }
  | { type: "cluster"; key: string; worker: string; step: number; tools: ToolGroup[]; duration: number | null };

// msBetween is the wall-clock span between two step timestamps, or null when the
// pair is missing/unparseable (a live tool has no result yet).
function msBetween(from?: string, to?: string): number | null {
  if (!from || !to) return null;
  const a = new Date(from).getTime();
  const b = new Date(to).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return b - a;
}

function spanOf(tools: ToolGroup[]): number | null {
  const span = msBetween(tools[0]?.use?.ts, tools[tools.length - 1]?.result?.ts);
  if (span != null) return span;
  let total: number | null = null;
  for (const g of tools) {
    const d = msBetween(g.use?.ts, g.result?.ts);
    if (d != null) total = (total ?? 0) + d;
  }
  return total;
}

// fmtDuration renders a tool span: sub-second in ms, minutes only when long.
function fmtDuration(ms: number | null): string {
  if (ms == null) return "";
  if (ms < 1000) return `${Math.max(0, Math.round(ms))}ms`;
  if (ms < 60_000) return `${Math.round(ms / 100) / 10}s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, "0")}s`;
}

// buildBlocks folds consecutive finished, successful tool calls from the same
// worker into one cluster. A running call, a failure, or any other block kind
// closes the open cluster.
function buildBlocks(groups: Group[]): Block[] {
  const blocks: Block[] = [];
  let open: Extract<Block, { type: "cluster" }> | null = null;
  let toolIndex = 0;
  const flush = () => {
    if (!open) return;
    if (open.tools.length === 1) {
      blocks.push({ type: "single", key: "t" + open.tools[0].key, group: open.tools[0] });
    } else {
      blocks.push(open);
    }
    open = null;
  };
  for (const g of groups) {
    if (g.type === "tool") {
      toolIndex += 1;
      const finished = Boolean(g.result) && !g.result?.is_error;
      if (!finished) {
        flush();
        blocks.push({ type: "single", key: "t" + g.key, group: g });
        continue;
      }
      if (open && open.worker === g.worker) {
        open.tools.push(g);
        open.duration = spanOf(open.tools);
        continue;
      }
      flush();
      open = {
        type: "cluster",
        key: "c" + g.key,
        worker: g.worker,
        step: toolIndex,
        tools: [g],
        duration: spanOf([g]),
      };
      continue;
    }
    flush();
    blocks.push({ type: "single", key: g.type + g.key, group: g });
  }
  flush();
  return blocks;
}

const kindLabel = (k: string) => (k === "thinking" ? t("Thinking") : k === "result" ? t("Summary") : t("Note"));

function ActivityTime({ ts }: { ts: string }) {
  const date = new Date(ts);
  if (!ts || Number.isNaN(date.getTime())) return null;
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString(intlLocale)}
      className="text-evidence text-micro text-text-3"
      suppressHydrationWarning
    >
      {date.toLocaleString(intlLocale, {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })}
    </time>
  );
}

// WorkerChip is the lane marker shown only when a view actually mixes agents.
function WorkerChip({ worker }: { worker: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-micro text-text-3">
      <span aria-hidden className={"size-1.5 rounded-full " + workerColor(worker)} />
      {worker}
    </span>
  );
}

// toolInputText renders a tool_use input for display. For Bash it pulls the shell
// command out of the raw input JSON ({"command":…,"description":…}) so the UI shows
// the command itself instead of JSON; other tools fall back to the raw text.
function toolInputText(tool: string, raw: string): string {
  if (tool !== "Bash") return raw;
  // full input (expanded detail): parse and pull the command out.
  try {
    const o = JSON.parse(raw);
    if (o && typeof o.command === "string") return o.command;
  } catch {
    // collapsed-row summaries are truncated to ~200 chars by the backend, so the
    // JSON tail is cut off and JSON.parse fails — fall through and extract the
    // "command" field by hand, tolerating the missing closing quote.
  }
  const m = raw.match(/"command"\s*:\s*"((?:\\.|[^"\\])*)/);
  if (m) {
    try {
      // re-wrap the captured body and parse to unescape \n, \", \\, etc.
      return JSON.parse('"' + m[1] + '"');
    } catch {
      // truncated mid-escape — unescape the common sequences best-effort.
      return m[1].replace(/\\(["\\/nrt])/g, (_s, c) =>
        c === "n" ? "\n" : c === "r" ? "\r" : c === "t" ? "\t" : c,
      );
    }
  }
  return raw;
}

// parseExitCode pulls the shell exit status out of a tool result's detail text.
// Bash failures end with "[exit code N]"; other runtimes spell it out.
function parseExitCode(text: string): number | null {
  const m = /\[exit code (-?\d+)\]/i.exec(text) ?? /\bexit(?:ed)?(?: code| status)?[:\s]+(-?\d+)\b/i.exec(text);
  return m ? Number(m[1]) : null;
}

// exitCodeFromDetail reads the status from the [Output] segment only, so a
// command that merely mentions an exit status cannot masquerade as the result.
function exitCodeFromDetail(text: string): number | null {
  const out = text.lastIndexOf("[Output]");
  return parseExitCode(out >= 0 ? text.slice(out) : text);
}

// CopyButton is the row's copy affordance; it never toggles the row.
function CopyButton({ text }: { text: string }) {
  async function copy(event: React.MouseEvent) {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("Copied"));
    } catch {
      toast.error(t("Copy failed; select the text manually to copy"));
    }
  }
  return (
    <button
      type="button"
      onClick={(event) => void copy(event)}
      aria-label={t("Copy {label}", { label: t("Command") })}
      title={t("Copy {label}", { label: t("Command") })}
      className="grid size-5 shrink-0 place-items-center rounded-sm text-text-3 opacity-60 outline-none hover:bg-hover hover:text-text-1 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-safe:transition-opacity motion-safe:duration-(--duration-1)"
    >
      <CopyIcon className="size-3" aria-hidden />
    </button>
  );
}

// InterceptCard renders an inline intercept_request approval card. The pending_id
// is extracted from the summary (format: "tool X requests approval (#N)") so buttons are
// available immediately without waiting for the detail load.
function InterceptCard({
  step,
  getDetail,
}: {
  step: Activity;
  getDetail: (seq: number) => Promise<string>;
}) {
  // extract pending_id from summary: "tool Bash requests approval (#42)"
  const pendingId = React.useMemo(() => {
    const m = /\(#(\d+)\)/.exec(step.summary);
    return m ? parseInt(m[1], 10) : null;
  }, [step.summary]);

  const toolName = React.useMemo(() => {
    const m = /tool\s+(\S+)\s+requests/.exec(step.summary);
    return m ? m[1] : step.summary;
  }, [step.summary]);

  const [detail, setDetail] = React.useState<Record<string, unknown> | null>(null);
  const [decided, setDecided] = React.useState<"allowed" | "denied" | "timeout" | null>(null);
  const [deciding, setDeciding] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [pending, setPending] = React.useState<InterceptPending | null>(null);
  const [statusError, setStatusError] = React.useState("");
  const [retry, setRetry] = React.useState(0);

  // Load persisted detail JSON + check the real current status from the backend
  // so that a page refresh shows the already-decided state instead of re-offering buttons.
  React.useEffect(() => {
    let live = true;
    getDetail(step.seq)
      .then((raw) => {
        if (!live || !raw) return;
        try { setDetail(JSON.parse(raw)); } catch { /* ignore */ }
      })
      .catch(() => {/* ignore */});
    return () => { live = false; };
  }, [step.seq, getDetail]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry explicitly reloads the same approval after a failed request.
  React.useEffect(() => {
    if (!pendingId) return;
    let live = true;
    api.interceptGetOne(pendingId)
      .then((p) => {
        if (!live) return;
        setPending(p);
        setStatusError("");
        if (p.status !== "pending") setDecided(p.status as "allowed" | "denied" | "timeout");
      })
      .catch((error) => { if (live) setStatusError((error as Error).message || t("Failed to load approval details")); });
    return () => { live = false; };
  }, [pendingId, retry]);

  async function decide(decision: "allowed" | "denied") {
    if (step.inherited || !pendingId || deciding) return;
    setDeciding(true);
    try {
      await api.interceptDecide(pendingId, decision);
      setDecided(decision);
      toast.success(decision === "allowed" ? t("Execution allowed") : t("Execution denied"));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeciding(false);
    }
  }

  const inputStr = detail?.input
    ? JSON.stringify(detail.input).slice(0, 200)
    : null;

  const row = pending ? { ...pending, status: decided || pending.status, conv_title: "", conv_agent_key: "", rule_name: "" } : null;

  return (
    <div className="my-2 min-w-0 rounded-md border border-sev-medium-edge bg-sev-medium-surface p-3 text-small" data-transcript-approval>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0 text-sev-medium-ink" />
          <div className="min-w-0 space-y-0.5">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5 font-medium">
              <span className="text-sev-medium-ink">{t("Approval request")}</span>
              <code className="max-w-full truncate rounded-sm bg-well px-1 text-evidence text-sev-medium-ink">
                {toolName}
              </code>
              {pendingId && (
                <span className="text-evidence text-micro text-text-3">#{pendingId}</span>
              )}
            </div>
            {inputStr && (
              <p className="truncate text-evidence text-text-2">{inputStr}</p>
            )}
          </div>
        </div>

        {step.inherited ? (
          <Badge variant="outline">{t("History · Read-only")}</Badge>
        ) : decided ? (
          <span className={
            "shrink-0 rounded-sm px-2 py-0.5 text-caption font-medium " +
            (decided === "allowed"
              ? "bg-run-done/15 text-run-done-ink"
              : decided === "timeout"
                ? "bg-well text-text-3"
                : "bg-run-failed/15 text-run-failed-ink")
          }>
            {decided === "allowed" ? t("Allowed") : decided === "timeout" ? t("Timed out") : t("Denied")}
          </span>
        ) : (
          <div className="flex shrink-0 gap-1.5">
            <Button
              size="sm"
              className="h-6 px-2 text-small"
              disabled={deciding || !pendingId}
              onClick={() => decide("allowed")}
            >
              <CheckIcon className="size-3" />
              {t("Allow")}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              className="h-6 px-2 text-small"
              disabled={deciding || !pendingId}
              onClick={() => decide("denied")}
            >
              <XIcon className="size-3" />
              {t("Deny")}
            </Button>
          </div>
        )}
      </div>
      {pendingId ? (
        <Collapsible open={expanded} onOpenChange={setExpanded} className="mt-2 min-w-0">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" aria-label={expanded ? t("Collapse approval details") : t("Expand approval details")}
            >
              {expanded ? <ChevronDown data-icon="inline-start" /> : <ChevronRight data-icon="inline-start" />}
              {expanded ? t("Collapse approval details") : t("Expand approval details")}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            {expanded && row ? (
              <ApprovalDetail
                row={row}
                busy={deciding}
                decide={(_id, decision) => decide(decision)}
                revision={retry}
                readOnly={Boolean(step.inherited)}
                defaultExpanded
                onResolved={setDecided}
              />
            ) : statusError ? (
              <div className="flex flex-wrap items-center gap-2 p-3" role="alert">
                <span>{statusError}</span>
                <Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>
                  {t("Retry details")}
                </Button>
              </div>
            ) : <p className="p-3 text-text-2">{t("Loading approval details…")}</p>}
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </div>
  );
}

// ToolBlock renders ONE tool call as a 28px instrument row: mono command on the
// left, outcome + duration on the right, copy affordance at the far edge. An
// expanded row shows the full input AND output together. A failed call never
// collapses and keeps its exit code visible.
function ToolBlock({
  group,
  getDetail,
  showWorker,
  focused = false,
}: {
  group: ToolGroup;
  getDetail: (seq: number) => Promise<string>;
  showWorker?: boolean;
  focused?: boolean;
}) {
  const [open, setOpen] = React.useState(focused);
  const targetRef = React.useRef<HTMLElement>(null);
  const [detail, setDetail] = React.useState<{ text: string; bashExit127: boolean } | null>(null);
  // what we last loaded, keyed by the underlying step seqs. When the tool result
  // arrives after we expanded mid-run (command only), this key changes and the
  // effect below re-fetches — so the output shows up instead of being cached out.
  const loadedKey = React.useRef<string | null>(null);
  const { use, result } = group;
  const rawToolName = use?.tool || result?.tool || "";
  const toolName = rawToolName || "Tool";
  const ToolIcon = toolName === "Bash" ? Terminal : Wrench;
  const running = !result;
  const ok = !!result && !result.is_error;
  const failed = !running && !ok;
  // Failures are always open: the exit code and the output are the evidence.
  const expanded = failed ? true : open;
  const rawCmd =
    use && use.summary.startsWith(toolName) ? use.summary.slice(toolName.length).trimStart() : (use?.summary ?? "");
  const cmd = toolInputText(toolName, rawCmd);
  const duration = fmtDuration(msBetween(use?.ts, result?.ts));
  const exitCode =
    failed && result
      ? (result.detail ? parseExitCode(result.detail) : null) ??
        parseExitCode(result.summary) ??
        (detail?.bashExit127 ? 127 : null)
      : null;

  // key over the seqs we'd load; changes when the result (or command) arrives.
  const detailKey = `${use?.seq ?? ""}:${result?.seq ?? ""}`;
  React.useEffect(() => {
    if (!expanded || loadedKey.current === detailKey) return;
    let live = true;
    const segs: { label: string; seq: number; command: boolean }[] = [];
    if (use) segs.push({ label: t("Command"), seq: use.seq, command: true });
    if (result) segs.push({ label: t("Output") + (result.is_error ? " ✕" : " ✓"), seq: result.seq, command: false });
    void Promise.all(
      segs.map((x) =>
        getDetail(x.seq)
          .then((d) => d || t("(empty)"))
          .catch(() => t("(failed to load)")),
      ),
    ).then((parts) => {
      if (!live) return;
      const resultText = result ? parts[parts.length - 1] : undefined;
      setDetail({
        text: segs
          .map((x, i) => `[${x.label}]\n${x.command ? toolInputText(toolName, parts[i]) : parts[i]}`)
          .join("\n\n"),
        bashExit127:
          toolName === "Bash" &&
          result?.is_error === true &&
          resultText !== undefined &&
          reportsBashExit127(resultText),
      });
      loadedKey.current = detailKey;
    });
    return () => {
      live = false;
    };
  }, [expanded, detailKey, use, result, getDetail, toolName]);

  const scrolledRef = React.useRef(false);
  React.useEffect(() => {
    scrolledRef.current = false;
    if (focused) setOpen(true);
  }, [focused]);
  React.useEffect(() => {
    if (!focused || !expanded || detail === null || scrolledRef.current) return;
    const el = targetRef.current;
    const viewport = el?.closest('[data-slot="scroll-area-viewport"]');
    if (!el || !viewport) return;
    scrolledRef.current = true;
    const center = () => {
      const rect = el.getBoundingClientRect();
      const bounds = viewport.getBoundingClientRect();
      viewport.scrollTop += rect.top + rect.height / 2 - bounds.top - bounds.height / 2;
    };
    // User bubbles load their full text lazily. Allow their initial layout to
    // settle, but stop anchoring immediately if the user interacts or after 2s.
    const observer = new ResizeObserver(center);
    observer.observe(el.parentElement ?? el);
    observer.observe(viewport);
    const stop = () => observer.disconnect();
    viewport.addEventListener("wheel", stop, { passive: true, once: true });
    viewport.addEventListener("touchstart", stop, { passive: true, once: true });
    viewport.addEventListener("pointerdown", stop, { once: true });
    const frame = requestAnimationFrame(center);
    const timer = setTimeout(stop, 2000);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      stop();
      viewport.removeEventListener("wheel", stop);
      viewport.removeEventListener("touchstart", stop);
      viewport.removeEventListener("pointerdown", stop);
    };
  }, [focused, expanded, detail]);

  function toggle() {
    if (failed) return;
    setOpen((o) => !o);
  }

  const detailText = detail?.text ?? t("Loading…");
  // A failed row is always open, so its [Output] detail is already here: prefer the
  // status printed in the output, then the summary, then the 127 heuristic.
  const effectiveExit =
    (detail?.text ? exitCodeFromDetail(detail.text) : null) ??
    exitCode ??
    (detail?.bashExit127 ? 127 : null);

  return (
    <section
      ref={targetRef}
      data-transcript-tool
      data-tool-state={running ? "running" : ok ? "ok" : "failed"}
      aria-label={focused ? t("Focused tool call #{seq}", { seq: use?.seq ?? "" }) : undefined}
      className={
        "group/tool min-w-0 rounded-sm " +
        (focused ? "bg-selected/50 ring-1 ring-line-focus px-1.5 py-0.5" : "")
      }
    >
      <div className="flex min-w-0 items-center gap-1">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          aria-disabled={failed || undefined}
          className={
            "flex h-7 min-w-0 flex-1 items-center gap-2 rounded-sm px-1 text-left outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-(--duration-1) " +
            (failed ? "cursor-default" : "")
          }
        >
          <span className="shrink-0 text-text-3">
            {expanded ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
          </span>
          <ToolIcon
            className={
              "size-3.5 shrink-0 " +
              (failed ? "text-run-failed-ink" : running ? "text-run-running-ink" : "text-text-3")
            }
          />
          {showWorker && <WorkerChip worker={group.worker} />}
          <span className="shrink-0 text-small font-medium text-text-1">{rawToolName || t("Tool")}</span>
          {cmd && <span className="min-w-0 flex-1 truncate text-evidence text-text-2">{cmd}</span>}
          {!cmd && <span className="min-w-0 flex-1" />}
          {effectiveExit != null && (
            <span className="shrink-0 text-evidence text-micro text-run-failed-ink">
              {t("exit {code}", { code: effectiveExit })}
            </span>
          )}
          {duration && <span className="shrink-0 text-evidence text-micro text-text-3">{duration}</span>}
          {failed ? (
            <XIcon className="size-3.5 shrink-0 text-run-failed-ink" aria-label={t("Failed")} />
          ) : running ? (
            <span aria-label={t("Running…")} className="size-1.5 shrink-0 rounded-full bg-run-running motion-safe:animate-pulse" />
          ) : (
            <CheckIcon className="size-3.5 shrink-0 text-run-done-ink" aria-label={t("Succeeded")} />
          )}
        </button>
        {cmd && <CopyButton text={cmd} />}
      </div>
      {running && (
        // 1px indeterminate under-rule: the only motion an in-flight row carries.
        <div aria-hidden className="ml-1 h-px overflow-hidden bg-line-hairline">
          <span className="block h-px w-1/3 bg-copper motion-safe:animate-in motion-safe:slide-in-from-left motion-safe:repeat-infinite motion-safe:duration-1000" />
        </div>
      )}
      {expanded && detail?.bashExit127 && (
        <p className="mb-1 ml-5 text-small text-text-2" role="status">
          {t("Bash reported exit code 127. Check whether the command or its interpreter is available in this runtime.")}
        </p>
      )}
      {expanded && (
        <pre className="mb-1 ml-5 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-sm border border-line-hairline bg-well p-2 text-evidence text-text-1">
          {detailText}
        </pre>
      )}
    </section>
  );
}

// ToolCluster folds consecutive finished tool calls from one worker into a single
// 28px summary row. Expanding renders the same instrument rows inline, so nothing
// is lost — only deferred to a second reading level.
function ToolCluster({
  cluster,
  getDetail,
  showWorker,
  focusedSeq,
}: {
  cluster: Extract<Block, { type: "cluster" }>;
  getDetail: (seq: number) => Promise<string>;
  showWorker?: boolean;
  focusedSeq?: number;
}) {
  const hasFocused = resourceFocused(cluster.tools, focusedSeq);
  const [open, setOpen] = React.useState(hasFocused);
  React.useEffect(() => {
    if (hasFocused) setOpen(true);
  }, [hasFocused]);
  const duration = fmtDuration(cluster.duration);
  const label = duration
    ? t("Step {step} · {count} tools · {duration}", { step: cluster.step, count: cluster.tools.length, duration })
    : t("Step {step} · {count} tools", { step: cluster.step, count: cluster.tools.length });
  return (
    <div className="min-w-0" data-transcript-cluster>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-open={open}
        className="group flex h-7 w-full min-w-0 items-center gap-2 rounded-sm px-1 text-left text-text-2 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-(--duration-1)"
      >
        <ChevronRight
          className="size-3 shrink-0 text-text-3 motion-safe:transition-transform motion-safe:duration-(--duration-2) group-data-[open=true]:rotate-90"
          aria-hidden
        />
        {showWorker && <WorkerChip worker={cluster.worker} />}
        <span className="min-w-0 flex-1 truncate text-small">{label}</span>
        <CheckIcon className="size-3.5 shrink-0 text-run-done-ink" aria-label={t("Succeeded")} />
      </button>
      {open && (
        <div className="mb-1 ml-3 flex min-w-0 flex-col border-l border-line-hairline pl-2">
          {cluster.tools.map((g) => (
            <ToolBlock
              key={"t" + g.key}
              group={g}
              getDetail={getDetail}
              showWorker={false}
              focused={focusedSeq != null && g.use?.seq === focusedSeq}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function resourceFocused(tools: ToolGroup[], focusedSeq?: number): boolean {
  return focusedSeq != null && tools.some((g) => g.use?.seq === focusedSeq);
}

// ReasoningBlock renders thinking / non-answer notes as ONE 22px muted row
// ("Reasoning · N notes") that expands inline. It is a reading aid, never a bubble.
function ReasoningBlock({
  group,
  getDetail,
  showWorker,
}: {
  group: Extract<Group, { type: "msg" }>;
  getDetail: (seq: number) => Promise<string>;
  showWorker?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [detail, setDetail] = React.useState<string | null>(null);
  // like ToolBlock: keyed by the group's step seqs so streamed steps arriving
  // after an early expand re-fetch instead of being cached out.
  const loadedKey = React.useRef<string | null>(null);
  const hasThinking = group.steps.some((s) => s.kind === "thinking");
  const isError = group.steps.some((s) => s.is_error);
  const notes = group.steps.length;
  const label = hasThinking
    ? t("Reasoning · {count} notes", { count: notes })
    : t("Notes · {count}", { count: notes });

  const detailKey = group.steps.map((s) => s.seq).join(",");
  React.useEffect(() => {
    if (!open || loadedKey.current === detailKey) return;
    let live = true;
    void Promise.all(
      group.steps.map((s) =>
        getDetail(s.seq)
          .then((d) => d || s.summary)
          .catch(() => s.summary),
      ),
    ).then((parts) => {
      if (!live) return;
      setDetail(group.steps.map((s, i) => `[${kindLabel(s.kind)}]\n${parts[i]}`).join("\n\n"));
      loadedKey.current = detailKey;
    });
    return () => {
      live = false;
    };
  }, [open, detailKey, group.steps, getDetail]);

  return (
    <div className="min-w-0" data-transcript-reasoning>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-[22px] w-full min-w-0 items-center gap-2 rounded-sm px-1 text-left text-small text-text-2 outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-(--duration-1)"
      >
        <span className="shrink-0 text-text-3">
          {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        </span>
        {isError ? (
          <Flag className="size-3.5 shrink-0 text-run-failed-ink" />
        ) : (
          <MessageSquare className="size-3.5 shrink-0 text-text-3" />
        )}
        {showWorker && <WorkerChip worker={group.worker} />}
        <span className={"min-w-0 flex-1 truncate " + (isError ? "text-run-failed-ink" : "")}>{label}</span>
      </button>
      {open && (
        <div className="mb-1 ml-5 whitespace-pre-wrap break-words rounded-sm border-l border-line-hairline bg-well px-2.5 py-1.5 text-small text-text-2">
          {detail ?? t("Loading…")}
        </div>
      )}
    </div>
  );
}

// UserRow renders a right-aligned chat bubble: either a human turn (the message you
// sent the main agent) or, in a worker session, the LLM-generated intent that leads
// it (intent=true) — same bubble, but a target icon instead of the human avatar.
// summary is a truncated first line, so the full message is pulled from the detail
// and shown in full (bubble is whitespace-pre-wrap, so long/multi-line text wraps).
// fmtBytes renders a human file size for attachment chips.
function fmtBytes(n: number): string {
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`;
  return `${n} B`;
}

type MsgAttachment = { name: string; path: string; size: number };

// parseUserBody splits a user turn's body into text + attachments. The backend stores
// Detail as JSON {text, attachments} when files were uploaded, else plain text — so we
// parse defensively and fall back to treating the whole body as text. An ask_operator
// request that names hosts outside the task goal also carries target_derived_hosts (F12).
function parseUserBody(body: string): { text: string; attachments: MsgAttachment[]; targetDerivedHosts?: string[] } {
  if (body.startsWith("{")) {
    try {
      const p = JSON.parse(body);
      if (p && Array.isArray(p.attachments)) {
        const hosts = Array.isArray(p.target_derived_hosts) ? (p.target_derived_hosts as string[]) : undefined;
        return { text: typeof p.text === "string" ? p.text : "", attachments: p.attachments, targetDerivedHosts: hosts };
      }
    } catch {
      /* plain text that merely starts with "{" */
    }
  }
  return { text: body, attachments: [] };
}

function UserRow({ step, intent, getDetail }: { step: Activity; intent?: boolean; getDetail: (seq: number) => Promise<string> }) {
  const Icon = intent ? CrosshairIcon : UserIcon;
  const [ref, inView] = useInView();
  // Optimistic echoes carry their detail inline; persisted rows lazy-load it on scroll.
  const inline = step.detail && step.detail.length > 0 ? step.detail : null;
  const [full, setFull] = React.useState<string | null>(inline);
  React.useEffect(() => {
    if (inline) return; // already have the body (optimistic echo)
    if (!inView) return; // fetch the full message only when the bubble nears view
    let live = true;
    getDetail(step.seq)
      .then((d) => {
        if (live) setFull(d || step.summary);
      })
      .catch(() => {
        if (live) setFull(step.summary);
      });
    return () => {
      live = false;
    };
  }, [inView, step.seq, getDetail, step.summary, inline]);
  const { text, attachments, targetDerivedHosts } = parseUserBody(full ?? step.summary);
  return (
    <div ref={ref} className="mt-3 mb-2 flex min-w-0 justify-end gap-2" data-transcript-user>
      <div className="flex min-w-0 max-w-[85%] flex-col items-end gap-1.5">
        {targetDerivedHosts && targetDerivedHosts.length > 0 && (
          <span
            className="rounded-sm border border-sev-medium-edge bg-sev-medium-surface px-2 py-0.5 text-sev-medium-ink text-small [overflow-wrap:anywhere]"
            title={t("This request names hosts that are not in the task goal; they may come from target content.")}
          >
            {t("Contains target-derived text: {hosts}", { hosts: targetDerivedHosts.join(", ") })}
          </span>
        )}
        {attachments.length > 0 && (
          <div className="flex min-w-0 max-w-full flex-wrap justify-end gap-1.5">
            {attachments.map((a) => (
              <div
                key={a.path}
                className="flex min-w-0 max-w-full items-center gap-1.5 rounded-sm border border-line-hairline bg-panel px-2 py-1 text-small shadow-raised"
                title={a.path}
              >
                <PaperclipIcon className="size-3 shrink-0 text-primary" />
                <span className="max-w-[180px] truncate font-medium">{a.name}</span>
                <span className="shrink-0 text-evidence text-text-3">{fmtBytes(a.size)}</span>
              </div>
            ))}
          </div>
        )}
        {text && (
          <div className="min-w-0 max-w-full whitespace-pre-wrap rounded-lg rounded-tr-sm bg-primary px-3 py-1.5 text-body text-primary-foreground [overflow-wrap:anywhere]">
            {text}
          </div>
        )}
        <ActivityTime ts={step.ts} />
      </div>
      <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10">
        <Icon className="size-3.5 text-primary" />
      </div>
    </div>
  );
}

// AnswerBlock renders the agent's FINAL answer (kind="result") as the reading
// column: full width, body type, no bubble. A micro uppercase rider sits above a
// hairline so the answer reads as a document section, not another collapsed row.
function AnswerBlock({ step, getDetail }: { step: Activity; getDetail: (seq: number) => Promise<string> }) {
  const [ref, inView] = useInView();
  const [full, setFull] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!inView) return; // fetch the full answer only when it nears view
    let live = true;
    getDetail(step.seq)
      .then((d) => {
        if (live) setFull(d || step.summary);
      })
      .catch(() => {
        if (live) setFull(step.summary);
      });
    return () => {
      live = false;
    };
  }, [inView, step.seq, getDetail, step.summary]);
  return (
    <div ref={ref} className="mb-5 mt-2 flex min-w-0 max-w-full flex-col gap-2" data-transcript-answer>
      <div className="flex min-w-0 items-center gap-2 border-b border-line-hairline pb-1">
        <span className="shrink-0 text-micro uppercase text-text-3">{t("Answer")}</span>
        {step.is_error && <span className="shrink-0 text-micro uppercase text-run-failed-ink">{t("Failed")}</span>}
        <span className="ml-auto shrink-0">
          <ActivityTime ts={step.ts} />
        </span>
      </div>
      {step.is_error ? (
        <p className="whitespace-pre-wrap break-words text-body text-run-failed-ink">{full ?? step.summary}</p>
      ) : (
        <Markdown text={full ?? step.summary} />
      )}
    </div>
  );
}

// StreamingTicker replaces the bouncing dots: a 2px caret plus a live
// "receiving · 3s · 412 tok" ticker. Both values are derived from the activity
// stream already in hand (turn start timestamp + latest usage row) — no new state
// about the run itself, only the one-second render clock.
function StreamingTicker({ activity }: { activity: Activity[] }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const start = React.useMemo(() => {
    for (let i = activity.length - 1; i >= 0; i--) {
      const a = activity[i];
      if (a.kind === "user" || a.kind === "intent") {
        const ms = new Date(a.ts).getTime();
        if (!Number.isNaN(ms)) return ms;
      }
    }
    const first = activity.find((a) => a.ts && !Number.isNaN(new Date(a.ts).getTime()));
    return first ? new Date(first.ts).getTime() : null;
  }, [activity]);
  const tokens = React.useMemo(() => {
    for (let i = activity.length - 1; i >= 0; i--) {
      if (activity[i].kind === "usage") return activity[i].output_tokens ?? 0;
    }
    return 0;
  }, [activity]);
  const seconds = start ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  const elapsed = seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m${String(seconds % 60).padStart(2, "0")}s`;
  const tokenText =
    tokens >= 1000 ? `${(tokens / 1000).toFixed(tokens >= 10_000 ? 0 : 1)}k` : String(tokens);
  return (
    <div className="flex items-center gap-2 pl-5 pt-1.5" role="status" aria-live="polite" data-transcript-streaming>
      <span aria-hidden className="inline-block h-3.5 w-0.5 shrink-0 bg-copper motion-safe:animate-caret-blink" />
      <span className="text-evidence text-caption text-text-3">
        {tokens > 0
          ? t("receiving · {elapsed} · {tokens} tok", { elapsed, tokens: tokenText })
          : t("receiving · {elapsed}", { elapsed })}
      </span>
    </div>
  );
}

// ExecView renders an agent execution replay (planner / worker / main agent) on a
// single run spine: a 2px rule with a marker at every round boundary. Blocks hang
// off that spine by width and type, never by decoration.
function ExecView({
  activity,
  taskId,
  chat,
  fetchDetail,
  focusedSeq,
}: {
  activity: Activity[];
  taskId?: string;
  chat?: boolean;
  fetchDetail?: (seq: number) => Promise<string>;
  focusedSeq?: number;
}) {
  const showWorker = new Set(activity.map((a) => a.worker)).size > 1;
  // default detail fetcher: the task-scoped activity endpoint. The chat page passes
  // its own (conversation-scoped) fetcher instead.
  const getDetail = React.useCallback(
    (seq: number) => (fetchDetail ? fetchDetail(seq) : api.activityDetail(seq, taskId).then((r) => r.detail ?? "")),
    [fetchDetail, taskId],
  );
  const blocks = React.useMemo(() => buildBlocks(groupSteps(activity, !!chat)), [activity, chat]);
  return (
    <div className="relative flex min-w-0 flex-col" data-transcript-spine>
      {/* the run spine: one continuous 2px rule behind every row */}
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-[6px] w-0.5 bg-line-hairline" />
      <div className="flex min-w-0 flex-col gap-1 pl-5">
        {blocks.map((b) => {
          if (b.type === "cluster") {
            return (
              <ToolCluster
                key={b.key}
                cluster={b}
                getDetail={getDetail}
                showWorker={showWorker}
                focusedSeq={focusedSeq}
              />
            );
          }
          const g = b.group;
          if (g.type === "round") {
            return (
              <div key={b.key} className="relative mt-4 mb-1 flex min-w-0 items-center gap-2" data-transcript-round>
                <span
                  aria-hidden
                  className="absolute top-1/2 -left-[17px] size-2 -translate-y-1/2 rotate-45 rounded-[1px] border border-copper bg-canvas"
                />
                <span className="shrink-0 text-micro uppercase text-text-3">{g.label}</span>
                <span className="h-px min-w-0 flex-1 bg-line-hairline" />
              </div>
            );
          }
          if (g.type === "user") {
            return <UserRow key={b.key} step={g.step} intent={g.intent} getDetail={getDetail} />;
          }
          if (g.type === "answer") {
            return <AnswerBlock key={b.key} step={g.step} getDetail={getDetail} />;
          }
          if (g.type === "tool") {
            return (
              <ToolBlock
                key={b.key}
                group={g}
                getDetail={getDetail}
                showWorker={showWorker}
                focused={focusedSeq != null && g.use?.seq === focusedSeq}
              />
            );
          }
          if (g.type === "intercept") {
            return <InterceptCard key={b.key} step={g.step} getDetail={getDetail} />;
          }
          return <ReasoningBlock key={b.key} group={g} getDetail={getDetail} showWorker={showWorker} />;
        })}
      </div>
    </div>
  );
}

// Transcript renders a session's activity as a grouped execution replay:
// human turns, reasoning, tool calls (command+result paired), and answers — for
// the main agent (interactive) and worker/planner (read-only) alike.
export function Transcript({
  activity,
  live,
  taskId,
  chat,
  fetchDetail,
  focusedSeq,
}: {
  activity: Activity[];
  live?: boolean;
  taskId?: string;
  chat?: boolean;
  fetchDetail?: (seq: number) => Promise<string>;
  focusedSeq?: number;
}) {
  const transcriptRef = React.useRef<HTMLDivElement>(null);
  const [focusPadding, setFocusPadding] = React.useState(0);
  React.useLayoutEffect(() => {
    if (focusedSeq == null) { setFocusPadding(0); return; }
    const viewport = transcriptRef.current?.closest('[data-slot="scroll-area-viewport"]');
    if (!viewport) return;
    const measure = () => setFocusPadding(viewport.clientHeight / 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [focusedSeq]);
  return (
    <div ref={transcriptRef} className="flex min-w-0 flex-col gap-1" style={focusPadding ? { paddingBlock: focusPadding } : undefined}>
      <ExecView activity={activity} taskId={taskId} chat={chat} fetchDetail={fetchDetail} focusedSeq={focusedSeq} />
      {live && <StreamingTicker activity={activity} />}
    </div>
  );
}
