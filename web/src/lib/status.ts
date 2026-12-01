// Centralised status → color/label semantics, reused across the whole app.
// Spec §8.3: intent / coverage / task / severity each have a consistent color set.
//
// Colour contract (Phase 2B): every entry below reads from the token layer in
// `src/app/globals.css` — `--st-<sev>` (anchor) / `-ink` (text) / `-surface` /
// `-edge` (derived with color-mix), and the `--run-<state>` family. No Tailwind
// palette class (`bg-amber-500`, …) is used, so both themes come from the same
// string and every ink-on-surface pair is a token decision, not a guess.
//
// The strings are written out in full on purpose: Tailwind v4 scans literal
// source text, so `bg-sev-${tone}-surface` would compile to nothing.
//
// Redundancy: a tone never carries meaning alone. Every consumer of these maps
// renders the `statusMeta` label next to the colour, and the dot is decorative.

import { t } from "@/i18n";

export type Tone =
  // legacy hue names, kept because components spell them out in their own tables
  | "neutral"
  | "blue"
  | "green"
  | "amber"
  | "red"
  | "rose"
  | "violet"
  | "slate"
  // run states: the --run-* family, never severity
  | "run-queued"
  | "run-running"
  | "run-paused"
  | "run-failed"
  | "run-done";

// Emphasis ladder. critical is the only solid fill; low is the only outline-only
// chip; medium/high/info sit in between on a tinted surface.
export const toneClasses: Record<Tone, string> = {
  // muted fill, no border: "nothing to see here"
  neutral: "bg-muted text-muted-foreground border-transparent",
  blue: "bg-sev-info-surface text-sev-info-ink border-sev-info-edge",
  // success borrows the run-done family: the token layer has no separate
  // positive/"ok" family (see the note at the bottom of this file).
  green: "bg-run-done/15 text-run-done-ink border-run-done/40",
  amber: "bg-sev-medium-surface text-sev-medium-ink border-sev-medium-edge",
  red: "bg-sev-high-surface text-sev-high-ink border-sev-high-edge",
  // Critical is solid: bg-sev-critical-ink + text-primary-foreground is the
  // composed "solid" recipe (7.77:1 light, 10.61:1 dark).
  rose: "bg-sev-critical-ink text-primary-foreground border-sev-critical-ink",
  // No violet token exists in the layer yet; a high-emphasis neutral keeps the
  // tone legible without inventing a hue (14.45:1 light, 17.42:1 dark).
  violet: "bg-muted text-text-1 border-line-strong",
  // Low is outline-only: no fill at all, edge + ink carry it.
  slate: "bg-transparent text-sev-low-ink border-sev-low-edge",
  // Run states. The layer has anchors + inks only (no -surface/-edge), so the
  // tint is the anchor at 15% and the edge the anchor at 40%.
  "run-queued": "bg-run-queued/15 text-run-queued-ink border-run-queued/40",
  "run-running": "bg-run-running/15 text-run-running-ink border-run-running/40",
  "run-paused": "bg-run-paused/15 text-run-paused-ink border-run-paused/40",
  "run-failed": "bg-run-failed/15 text-run-failed-ink border-run-failed/40",
  "run-done": "bg-run-done/15 text-run-done-ink border-run-done/40",
};

// Dots are decorative fills (the label carries the meaning), so they use the
// saturated anchor of the same family. Two exceptions: rose sits on a solid
// critical fill, and low's anchor is achromatic, so its ink is the visible dot.
export const toneDot: Record<Tone, string> = {
  neutral: "bg-muted-foreground",
  blue: "bg-sev-info",
  green: "bg-run-done",
  amber: "bg-sev-medium",
  red: "bg-sev-high",
  rose: "bg-primary-foreground",
  violet: "bg-text-1",
  slate: "bg-sev-low-ink",
  "run-queued": "bg-run-queued",
  "run-running": "bg-run-running",
  "run-paused": "bg-run-paused",
  "run-failed": "bg-run-failed",
  "run-done": "bg-run-done",
};

interface StatusMeta {
  label: string;
  tone: Tone;
}

const intent: Record<string, StatusMeta> = {
  open: { label: t("Open"), tone: "slate" },
  running: { label: t("Running"), tone: "run-running" },
  paused: { label: t("Paused"), tone: "run-paused" },
  done: { label: t("Completed"), tone: "run-done" },
  // blocked = model/API/network failures exhausted the retries; this intent barely explored anything (not an interception).
  blocked: { label: t("Error"), tone: "red" },
  // exhausted = the step/time budget cut the run short midway, only partial results written back (not "direction exhausted").
  exhausted: { label: t("Budget exhausted"), tone: "violet" },
  // stopped = legacy soft-deleted state (kept for historical data).
  stopped: { label: t("Stopped"), tone: "slate" },
  // deleted = the user soft-deleted this intent (nodes and lineage kept; see delete_reason for the reason).
  deleted: { label: t("Deleted"), tone: "slate" },
};

const task: Record<string, StatusMeta> = {
  created: { label: t("Created"), tone: "slate" },
  queued: { label: t("Queued"), tone: "run-queued" },
  running: { label: t("Running"), tone: "run-running" },
  paused: { label: t("Paused"), tone: "run-paused" },
  done: { label: t("Completed"), tone: "run-done" },
  failed: { label: t("Failed"), tone: "run-failed" },
  timeout: { label: t("Timed out"), tone: "amber" },
};

const severity: Record<string, StatusMeta> = {
  critical: { label: t("Critical"), tone: "rose" },
  high: { label: t("High"), tone: "red" },
  medium: { label: t("Medium"), tone: "amber" },
  low: { label: t("Low"), tone: "slate" },
};

const finding: Record<string, StatusMeta> = {
  pending: { label: t("Pending"), tone: "amber" },
  in_progress: { label: t("In progress"), tone: "blue" },
  confirmed: { label: t("Confirmed"), tone: "red" },
  resolved: { label: t("Resolved"), tone: "green" },
  fixed: { label: t("Fixed"), tone: "green" },
  false_positive: { label: t("False positive"), tone: "slate" },
  ignored: { label: t("Ignored"), tone: "neutral" },
  duplicate: { label: t("Duplicate"), tone: "neutral" },
  risk_accepted: { label: t("Risk accepted"), tone: "violet" },
};

const engine: Record<string, StatusMeta> = {
  exploring: { label: t("Exploring"), tone: "blue" },
  paused: { label: t("Paused"), tone: "amber" },
  stalled: { label: t("Stalled"), tone: "red" },
  idle: { label: t("Idle"), tone: "neutral" },
};

const goal: Record<string, StatusMeta> = {
  open: { label: t("In progress"), tone: "blue" },
  met: { label: t("Met"), tone: "green" },
  abandoned: { label: t("Abandoned"), tone: "slate" },
};

const audit: Record<string, StatusMeta> = {
  allow: { label: t("Allow"), tone: "green" },
  block: { label: t("Block"), tone: "red" },
};

const node: Record<string, StatusMeta> = {
  observed: { label: t("Observed"), tone: "slate" },
  confirmed: { label: t("Confirmed"), tone: "green" },
  tombstoned: { label: t("Tombstoned"), tone: "neutral" },
};

// Notification delivery states. sending uses blue rather than amber: it is not "a problem"
// but "claimed and sending now", which must stay distinguishable from pending's waiting.
const delivery: Record<string, StatusMeta> = {
  pending: { label: t("Pending"), tone: "amber" },
  sending: { label: t("Sending"), tone: "blue" },
  sent: { label: t("Sent"), tone: "green" },
  failed: { label: t("Failed"), tone: "red" },
  skipped: { label: t("Skipped"), tone: "neutral" },
};

const maps = {
  intent,
  task,
  severity,
  finding,
  engine,
  goal,
  audit,
  node,
  delivery,
} as const;

export type StatusDomain = keyof typeof maps;

export function statusMeta(domain: StatusDomain, key: string): StatusMeta {
  return maps[domain][key] ?? { label: t(key), tone: "neutral" };
}

// Token-layer gaps this file had to work around (reported, not patched in
// globals.css):
//   • no violet/tertiary accent family → `violet` renders as a strong neutral;
//   • no success family independent of runs → `green` reuses run-done;
//   • the `--run-*` family has anchors and inks but no `-surface`/`-edge`
//     pair, so run chips compose their tint from the anchor via /15 and /40.
