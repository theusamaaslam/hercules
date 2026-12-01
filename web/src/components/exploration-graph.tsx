"use client";
"use no memo";

import * as React from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  type Edge as RFEdge,
  Handle,
  MarkerType,
  MiniMap,
  type Node as RFNode,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Bug, Compass, Flag, FlaskConical, Layers, Lightbulb, type LucideIcon, Target } from "lucide-react";

import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/status-badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { Edge, ExploreKind, TaskNode } from "@/lib/types";

export const relLabel: Record<string, string> = {
  spawns: t("spawns"),
  derived_from: t("intent chain"),
  yields: t("yields"),
  proves: t("proves"),
};

// Relation grammar. The relation is carried by THREE channels, not one: colour
// (--chart-*), dash pattern, and stroke width. That way the graph still reads in
// greyscale, at 40% opacity, and for colour-blind eyes — and every value is a
// token reference, so light/dark/preset themes all resolve from globals.css.
//   spawns       solid, 1.25px
//   derived_from dashed (6 4)
//   yields       dotted (1.5 3.5)
//   proves       2px solid — the only edge allowed to be heavier than the deck
type RelStyle = { color: string; dash?: string; width: number };

const REL_STYLE: Record<string, RelStyle> = {
  spawns: { color: "var(--chart-3)", width: 1.25 },
  derived_from: { color: "var(--chart-5)", width: 1.25, dash: "6 4" },
  yields: { color: "var(--chart-1)", width: 1.25, dash: "1.5 3.5" },
  proves: { color: "var(--chart-4)", width: 2 },
};

// Unknown relations still get a stroke: the hairline colour, never a palette hue.
const REL_FALLBACK: RelStyle = { color: "var(--line-strong)", width: 1.25 };

export const relColor: Record<string, string> = Object.fromEntries(
  Object.entries(REL_STYLE).map(([rel, style]) => [rel, style.color]),
);

// typeMeta carries the type's display identity: its label, its icon, the token
// class used for the 6px type glyph (and the drawer's icon chip), and the same
// token as a `var()` for the MiniMap. The MiniMap needs the var form because
// @xyflow's own stylesheet paints .react-flow__minimap-node outside Tailwind's
// layer; an inline style beats it, and inline SVG fill resolves var() fine.
type TypeMeta = {
  label: string;
  icon: LucideIcon;
  tint: string;
  mini: string;
};

const typeMeta: Record<ExploreKind, TypeMeta> = {
  task: { label: t("Root task"), icon: Flag, tint: "bg-sev-low-ink", mini: "var(--st-low-ink)" },
  begin: { label: t("Start"), icon: Flag, tint: "bg-sev-low-ink", mini: "var(--st-low-ink)" },
  goal: { label: t("Goal"), icon: Target, tint: "bg-chart-3", mini: "var(--chart-3)" },
  hint: { label: t("Hint"), icon: Lightbulb, tint: "bg-chart-5", mini: "var(--chart-5)" },
  intent: { label: t("Intent"), icon: Compass, tint: "bg-chart-2", mini: "var(--chart-2)" },
  fact: { label: t("Fact"), icon: FlaskConical, tint: "bg-chart-1", mini: "var(--chart-1)" },
  finding: { label: t("Vulnerability"), icon: Bug, tint: "bg-sev-high", mini: "var(--st-high)" },
  digest: { label: t("Digest"), icon: Layers, tint: "bg-sev-info", mini: "var(--st-info)" },
};

// The 3px left rail is the node's state channel. Type is the 6px glyph, state is
// the rail — one glance separates "what is this" from "where is it".
function railClass(n: TaskNode): string {
  if (n.inherited) return "bg-line-strong";
  switch (n.state) {
    case "running":
      return "bg-run-running";
    case "paused":
      return "bg-run-paused";
    case "blocked":
    case "failed":
      return "bg-run-failed";
    case "done":
    case "met":
    case "confirmed":
    case "active":
      return "bg-run-done";
    case "open":
    case "created":
    case "queued":
      return "bg-run-queued";
    case "exhausted":
      return "bg-sev-medium";
    case "deleted":
    case "stopped":
    case "dismissed":
    case "superseded":
      return "bg-text-disabled";
    default:
      return "bg-line-strong";
  }
}

// The task root is an origin fact (kind='fact', state='origin'); render it as "Start".
function viewKind(n: TaskNode): ExploreKind {
  return n.type === "fact" && n.state === "origin" ? "begin" : n.type;
}

// Priority is severity-shaped, so it borrows the sev-* chips rather than inventing
// a fifth colour family: high priority is sev-high, middle is sev-medium, the rest
// is the achromatic low chip.
function prioClass(p: number): string {
  if (p >= 8) return "bg-sev-high-surface text-sev-high-ink";
  if (p >= 5) return "bg-sev-medium-surface text-sev-medium-ink";
  return "bg-sev-low-surface text-sev-low-ink";
}

const summaryFields: Record<ExploreKind, string[]> = {
  task: ["summary", "description"],
  begin: ["summary", "description"],
  goal: ["text"],
  hint: [],
  intent: ["summary"],
  fact: ["summary"],
  finding: ["name", "summary"],
  digest: ["body"],
};

function nodeSummary(n: TaskNode): string {
  const raw = n.payload ?? "";
  const fields = summaryFields[viewKind(n)] ?? [];
  if (fields.length && raw.trim()) {
    try {
      const obj: unknown = JSON.parse(raw);
      if (obj && typeof obj === "object") {
        for (const f of fields) {
          const v = (obj as Record<string, unknown>)[f];
          if (typeof v === "string" && v.trim()) return v;
        }
      }
    } catch {
      /* not JSON: show as-is */
    }
  }
  return raw;
}

// digestMemberIds reads the fact/intent ids a digest folds from its payload
// (member_ids.{facts,intents}); ids are numbers in JSON, node ids are strings.
function digestMemberIds(n: TaskNode): string[] {
  if (n.type !== "digest" || !n.payload) return [];
  try {
    const p = JSON.parse(n.payload) as {
      member_ids?: { facts?: Array<string | number>; intents?: Array<string | number> };
    };
    return [...(p.member_ids?.facts ?? []), ...(p.member_ids?.intents ?? [])].map(String);
  } catch {
    return [];
  }
}

// collapseDigestGraph contracts each active digest's covered members into the
// digest super-node: the members are dropped from the rendered set and every
// edge touching a member is rewired onto its digest (member→member internal
// edges collapse to a self-loop and are dropped; the resulting edges are
// deduped by src+rel+dst). covers edges are structural and never drawn.
// Superseded digests (no covers edges) are dropped entirely. A graph with no
// active digest passes through unchanged. The full node list is kept by the
// caller so the detail drawer can still resolve a folded member by id.
function collapseDigestGraph(nodes: TaskNode[], edges: Edge[]): { viewNodes: TaskNode[]; viewEdges: Edge[] } {
  const activeDigests = new Set(nodes.filter((n) => n.type === "digest" && n.state === "active").map((n) => n.id));
  const memberToDigest = new Map<string, string>();
  for (const e of edges) {
    if (e.rel === "covers" && activeDigests.has(e.src)) memberToDigest.set(e.dst, e.src);
  }
  const viewNodes = nodes.filter((n) => (n.type === "digest" ? n.state === "active" : !memberToDigest.has(n.id)));
  const remap = (id: string) => memberToDigest.get(id) ?? id;
  const seen = new Set<string>();
  const rewired: Edge[] = [];
  // src+dst of every rewired yields edge, so the inverse derived_from can be dropped.
  const produced = new Set<string>();
  for (const e of edges) {
    if (e.rel === "covers") continue;
    const src = remap(e.src);
    const dst = remap(e.dst);
    if (src === dst) continue;
    const key = `${src}\u0000${e.rel}\u0000${dst}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (e.rel === "yields") produced.add(`${src} ${dst}`);
    rewired.push(src === e.src && dst === e.dst ? e : { ...e, src, dst });
  }
  // yields(A→B) and derived_from(B→A) are inverse relations: a finding is
  // yielded by one intent but derived_from other intents, so the raw graph has
  // no 2-cycle. Folding those distinct intents into one digest collapses both
  // onto the digest↔member pair, leaving a redundant reverse edge the layered
  // layout draws as an overlapping back-edge. Drop each derived_from whose
  // reverse yields exists, keeping the production direction (→member).
  const viewEdges = rewired.filter((e) => !(e.rel === "derived_from" && produced.has(`${e.dst} ${e.src}`)));
  return { viewNodes, viewEdges };
}

// Column and row pitch: the 168px card plus a readable gutter. Smaller than the
// old 360×140 because the node card itself is now a compact instrument.
const COL_W = 268;
const ROW_H = 112;

type ExploreNodeData = { node: TaskNode; level: number };
type ExploreRFNode = RFNode<ExploreNodeData, "explore">;

function pushMap(m: Map<string, string[]>, k: string, v: string) {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
}

// computeLayout auto-layers nodes by longest path along edges (cycle-safe DFS
// break + barycenter ordering), so origin → … → finding reads left-to-right.
// It returns the levels too: the node footer prints `L<n>` so a reader can cite a
// node's depth without counting columns on the canvas.
function computeLayout(
  nodes: TaskNode[],
  edges: Edge[],
): { pos: Map<string, { x: number; y: number }>; level: Map<string, number> } {
  const order = nodes.map((n) => n.id);
  const idset = new Set(order);
  const valid = edges.filter((e) => idset.has(e.src) && idset.has(e.dst));
  const key = (s: string, d: string) => `${s}->${d}`;

  const out = new Map<string, string[]>();
  for (const e of valid) pushMap(out, e.src, e.dst);

  const seen = new Map<string, 0 | 1 | 2>();
  const back = new Set<string>();
  for (const root of order) {
    if ((seen.get(root) ?? 0) !== 0) continue;
    const stack: Array<{ u: string; i: number }> = [{ u: root, i: 0 }];
    seen.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const nbrs = out.get(top.u) ?? [];
      if (top.i >= nbrs.length) {
        seen.set(top.u, 2);
        stack.pop();
        continue;
      }
      const v = nbrs[top.i++];
      const s = seen.get(v) ?? 0;
      if (s === 1) back.add(key(top.u, v));
      else if (s === 0) {
        seen.set(v, 1);
        stack.push({ u: v, i: 0 });
      }
    }
  }

  const dagSucc = new Map<string, string[]>();
  const indeg = new Map<string, number>(order.map((id) => [id, 0]));
  for (const e of valid) {
    if (back.has(key(e.src, e.dst))) continue;
    pushMap(dagSucc, e.src, e.dst);
    indeg.set(e.dst, (indeg.get(e.dst) ?? 0) + 1);
  }
  const layer = new Map<string, number>(order.map((id) => [id, 0]));
  const queue = order.filter((id) => (indeg.get(id) ?? 0) === 0);
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (const v of dagSucc.get(u) ?? []) {
      layer.set(v, Math.max(layer.get(v) ?? 0, (layer.get(u) ?? 0) + 1));
      const d = (indeg.get(v) ?? 0) - 1;
      indeg.set(v, d);
      if (d === 0) queue.push(v);
    }
  }

  const maxLayer = Math.max(0, ...layer.values());
  const columns: string[][] = Array.from({ length: maxLayer + 1 }, () => []);
  for (const id of order) columns[layer.get(id) ?? 0].push(id);

  const colIndexOf = new Map<string, number>();
  columns.forEach((ids, c) => ids.forEach((id) => colIndexOf.set(id, c)));
  const neighbors = new Map<string, string[]>();
  for (const e of valid) {
    const cs = colIndexOf.get(e.src);
    const cd = colIndexOf.get(e.dst);
    if (cs === undefined || cd === undefined || Math.abs(cs - cd) !== 1) continue;
    pushMap(neighbors, e.src, e.dst);
    pushMap(neighbors, e.dst, e.src);
  }
  const sweep = (dir: 1 | -1) => {
    const start = dir === 1 ? 1 : columns.length - 2;
    const end = dir === 1 ? columns.length : -1;
    for (let c = start; c !== end; c += dir) {
      const ref = c - dir;
      const refIndex = new Map(columns[ref].map((id, i) => [id, i]));
      const scored = columns[c].map((id, i) => {
        const ns = (neighbors.get(id) ?? [])
          .map((nid) => refIndex.get(nid))
          .filter((v): v is number => v !== undefined);
        const bary = ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : i;
        return { id, bary, i };
      });
      scored.sort((a, b) => a.bary - b.bary || a.i - b.i);
      columns[c] = scored.map((s) => s.id);
    }
  };
  for (let iter = 0; iter < 4; iter++) {
    sweep(1);
    sweep(-1);
  }

  const maxCount = Math.max(1, ...columns.map((c) => c.length));
  const midline = ((maxCount - 1) * ROW_H) / 2;
  const pos = new Map<string, { x: number; y: number }>();
  columns.forEach((ids, c) => {
    const startY = midline - ((ids.length - 1) * ROW_H) / 2;
    ids.forEach((id, i) => pos.set(id, { x: c * COL_W, y: startY + i * ROW_H }));
  });
  return { pos, level: layer };
}

// Instrument node: 168px card, hairline border, 3px state rail on the left, a
// 6px type glyph, an 11.5px title clamped to two lines, and a mono footer that
// carries the node id and its layer. The card is a typographic object, not a
// rounded-2xl badge — topology stays the information.
function ExploreNode({ data, selected }: NodeProps<ExploreRFNode>) {
  const n = data.node;
  const level = data.level;
  const kind = viewKind(n);
  const meta = typeMeta[kind] ?? typeMeta.intent;
  const isLive = !n.inherited && tinyLive(n);
  const title = nodeSummary(n) || meta.label;

  return (
    <div
      className={cn(
        "group relative w-[168px] cursor-pointer overflow-hidden rounded-md border bg-panel transition-colors",
        "shadow-raised",
        selected ? "border-line-focus" : "border-line-hairline",
        isLive && "border-run-running/60",
      )}
      title={`${meta.label} · #${n.id}`}
    >
      {/* State rail — the node's only saturated mark. */}
      <span
        aria-hidden="true"
        className={cn("absolute inset-y-0 left-0 w-[3px]", railClass(n), isLive && "animate-pulse")}
      />
      <Handle
        type="target"
        position={Position.Left}
        className="!size-2 !rounded-full !border !border-line-strong !bg-panel opacity-0 transition-opacity group-hover:opacity-100"
      />
      <div className="flex items-start gap-2 py-2 pr-2 pl-2.5">
        <span aria-hidden="true" className={cn("mt-[6px] size-1.5 shrink-0 rounded-[1px]", meta.tint)} />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[11.5px] leading-[1.3] font-semibold text-text-1">{title}</div>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono text-[10px] text-text-3">
            <span className="truncate">
              #{n.id} · L{level}
            </span>
            <span className="ml-auto flex shrink-0 items-center gap-1">
              {showPriorityChip(n) && (
                <span className={cn("rounded-sm px-1 text-[9px] font-semibold tabular-nums", prioClass(n.priority))}>
                  P{n.priority}
                </span>
              )}
              {n.inherited && n.source_task_id && (
                <span
                  className="text-[9px] text-text-3"
                  title={t("Inherited from task #{id}, read-only", { id: n.source_task_id })}
                >
                  ←#{n.source_task_id}
                </span>
              )}
            </span>
          </div>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!size-2 !rounded-full !border !border-line-strong !bg-panel opacity-0 transition-opacity group-hover:opacity-100"
      />
    </div>
  );
}

// A running intent is the only node that "ticks": the rail pulses instead of a
// separate blue ping dot competing with the state channel.
function tinyLive(n: TaskNode): boolean {
  return n.type === "intent" && n.state === "running";
}

function showPriorityChip(n: TaskNode): boolean {
  return (n.type === "goal" || n.type === "intent") && n.priority > 0;
}

const nodeTypes = { explore: ExploreNode };

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1.5 text-sm">
      <span className="text-muted-foreground w-14 shrink-0">{label}</span>
      <span className="text-foreground min-w-0 flex-1 break-words">{children}</span>
    </div>
  );
}

function NodeDetailSheet({
  node,
  nodesById,
  onSelect,
  onOpenChange,
}: {
  node: TaskNode | null;
  nodesById: Map<string, TaskNode>;
  onSelect: (n: TaskNode) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const meta = node ? (typeMeta[viewKind(node)] ?? typeMeta.intent) : null;
  const Icon = meta?.icon;
  const raw = node ? JSON.stringify(node, null, 2) : "";
  const memberIds = node ? digestMemberIds(node) : [];
  const members = memberIds.map((id) => nodesById.get(id)).filter((m): m is TaskNode => !!m);

  const copy = () => {
    void navigator.clipboard?.writeText(raw).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <Sheet open={node !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 data-[side=right]:sm:max-w-md">
        {node && meta && Icon && (
          <>
            <SheetHeader className="border-b p-4">
              <div className="flex items-center gap-2.5 pr-8">
                <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", meta.tint)}>
                  <Icon className="size-4 text-canvas" />
                </span>
                <div className="min-w-0">
                  <SheetTitle className="leading-tight">{meta.label}</SheetTitle>
                  <span className="text-muted-foreground font-mono text-xs">{node.id}</span>
                </div>
                {node.inherited && node.source_task_id && (
                  <Badge variant="outline" className="ml-auto shrink-0">
                    {t("Source task #{id} · read-only", { id: node.source_task_id })}
                  </Badge>
                )}
              </div>
            </SheetHeader>

            <ScrollArea className="min-h-0 flex-1">
              <div className="flex w-full min-w-0 flex-col gap-4 p-4">
                <section>
                  <h4 className="text-muted-foreground mb-1 text-xs font-medium">{t("Properties")}</h4>
                  <DetailRow label={t("Type")}>{meta.label}</DetailRow>
                  <DetailRow label={t("Status")}>
                    {node.type === "goal" || node.type === "intent" ? (
                      <StatusBadge
                        domain={node.type === "goal" ? "goal" : "intent"}
                        value={node.state}
                        dot
                        className="px-1.5 py-0 text-[10px]"
                      />
                    ) : (
                      <span className="font-mono text-xs">{node.state}</span>
                    )}
                  </DetailRow>
                  <DetailRow label={t("Priority")}>
                    <span className="tabular-nums">{node.priority}</span>
                  </DetailRow>
                  <DetailRow label={t("Source")}>
                    <span className="font-mono text-xs">{node.origin}</span>
                  </DetailRow>
                  {node.inherited && node.source_task_id && (
                    <DetailRow label={t("Source task")}>
                      <span className="font-mono text-xs">
                        {t("#{id} (inherited, read-only)", { id: node.source_task_id })}
                      </span>
                    </DetailRow>
                  )}
                  <DetailRow label={t("Time")}>{new Date(node.ts).toLocaleString(intlLocale)}</DetailRow>
                </section>

                {node.type === "digest" && (
                  <>
                    {nodeSummary(node) && (
                      <section className="border-t pt-3">
                        <h4 className="text-muted-foreground mb-1.5 text-xs font-medium">{t("Digest conclusions")}</h4>
                        <p className="text-foreground text-sm leading-relaxed break-words whitespace-pre-wrap">
                          {nodeSummary(node)}
                        </p>
                      </section>
                    )}
                    <section className="border-t pt-3">
                      <h4 className="text-muted-foreground mb-1.5 text-xs font-medium">
                        {t("Compressed nodes ({count})", { count: memberIds.length })}
                      </h4>
                      <div className="flex flex-col gap-1.5">
                        {members.map((m) => {
                          const mMeta = typeMeta[viewKind(m)] ?? typeMeta.intent;
                          const MIcon = mMeta.icon;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onSelect(m)}
                              className="hover:bg-accent flex items-start gap-2 rounded-md border p-2 text-left transition-colors"
                            >
                              <span
                                className={cn(
                                  "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm",
                                  mMeta.tint,
                                )}
                              >
                                <MIcon className="size-3 text-canvas" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="text-foreground line-clamp-2 text-xs leading-snug">
                                  {nodeSummary(m) || mMeta.label}
                                </span>
                                <span className="text-muted-foreground block font-mono text-[10px]">
                                  {mMeta.label} · #{m.id}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                        {members.length < memberIds.length && (
                          <span className="text-muted-foreground text-[10px]">
                            {t("{count} more member nodes not loaded with the current graph", {
                              count: memberIds.length - members.length,
                            })}
                          </span>
                        )}
                      </div>
                    </section>
                  </>
                )}

                <section className="border-t pt-3">
                  <div className="mb-1.5 flex items-center justify-between">
                    <h4 className="text-muted-foreground text-xs font-medium">{t("Raw data")}</h4>
                    <button
                      type="button"
                      onClick={copy}
                      className="text-muted-foreground hover:text-foreground text-xs transition-colors"
                    >
                      {copied ? t("Copied") : t("Copy")}
                    </button>
                  </div>
                  <pre className="bg-muted/50 text-foreground max-w-full overflow-hidden rounded-md border p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
                    {raw}
                  </pre>
                </section>
              </div>
            </ScrollArea>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ExplorationGraphInner renders the given nodes/edges as a React Flow canvas.
// Positions are auto-laid-out and preserved across prop updates (so a polling
// caller's graph doesn't jump); click a node to open its detail drawer.
function ExplorationGraphInner({
  nodes,
  edges,
  emptyHint = t("No exploration data"),
}: {
  nodes: TaskNode[];
  edges: Edge[];
  emptyHint?: string;
}) {
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<ExploreRFNode>([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<RFEdge>([]);
  const [selected, setSelected] = React.useState<TaskNode | null>(null);
  // Edge labels are hover-only: four relation names repeated on every edge turns
  // the canvas into a caption. The hovered edge is the only one that speaks.
  const [hoveredEdge, setHoveredEdge] = React.useState<string | null>(null);
  // Full node index (incl. folded members) so the digest drawer can resolve
  // covered members even though they are not rendered on the canvas.
  const nodesById = React.useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  // Collapsed view: folded members removed, their edges rewired onto the digest.
  const { viewNodes, viewEdges } = React.useMemo(() => collapseDigestGraph(nodes, edges), [nodes, edges]);
  const isEmpty = viewNodes.length === 0;

  React.useEffect(() => {
    setSelected((cur) => (cur ? (nodesById.get(cur.id) ?? cur) : cur));
    const liveTargets = new Set(
      viewNodes.filter((n) => !n.inherited && n.type === "intent" && n.state === "running").map((n) => n.id),
    );
    const layout = computeLayout(viewNodes, viewEdges);
    setRfNodes((prev) => {
      const prevPos = new Map(prev.map((p) => [p.id, p.position]));
      return viewNodes.map((n) => ({
        id: n.id,
        type: "explore" as const,
        position: prevPos.get(n.id) ?? layout.pos.get(n.id) ?? { x: 0, y: 0 },
        data: { node: n, level: layout.level.get(n.id) ?? 0 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
      }));
    });
    setRfEdges(
      viewEdges.map((e, i) => {
        const rel = REL_STYLE[e.rel] ?? REL_FALLBACK;
        const animated = liveTargets.has(e.dst);
        return {
          id: `e${i}-${e.src}-${e.dst}`,
          source: e.src,
          target: e.dst,
          // label is injected on hover in displayEdges below
          data: { rel, relLabel: relLabel[e.rel] ?? e.rel },
          type: "default",
          animated,
          labelShowBg: false,
          labelBgPadding: [4, 2] as [number, number],
          labelStyle: { fontSize: 10, fontWeight: 600, fill: "var(--text-2)" },
          labelBgStyle: { fill: "var(--panel)", fillOpacity: 0.95, stroke: "var(--line-hairline)" },
          style: {
            stroke: rel.color,
            strokeWidth: rel.width,
            strokeDasharray: rel.dash,
            strokeLinecap: "round" as const,
            strokeOpacity: animated ? 0.95 : 0.7,
          },
          markerEnd: { type: MarkerType.ArrowClosed, color: rel.color, width: 12, height: 12 },
        } satisfies RFEdge;
      }),
    );
  }, [viewNodes, viewEdges, nodesById, setRfNodes, setRfEdges]);

  // Only the hovered edge carries a label; memoised so a drag (which re-renders on
  // every pointer move) does not allocate a new edge array each frame.
  const shownEdges = React.useMemo(() => displayEdges(rfEdges, hoveredEdge), [rfEdges, hoveredEdge]);

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <GraphToolbar isEmpty={isEmpty} emptyHint={emptyHint} />
      <div className="relative min-h-0 flex-1">
        <ReactFlow
          nodes={rfNodes}
          edges={shownEdges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => setSelected(node.data.node)}
          onEdgeMouseEnter={(_, edge) => setHoveredEdge(edge.id)}
          onEdgeMouseLeave={() => setHoveredEdge(null)}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          proOptions={{ hideAttribution: true }}
          onlyRenderVisibleElements
          minZoom={0.1}
          className="!bg-well"
        >
          {/* 8% ink dot grid on the --well canvas: the grid is paper grain, never a second layer of meaning. */}
          <Background
            variant={BackgroundVariant.Dots}
            gap={16}
            size={1}
            color="color-mix(in srgb, var(--text-1) 8%, transparent)"
          />
          <Controls
            showInteractive={false}
            className="!rounded-md !border !border-line-hairline !bg-panel !shadow-raised [&>button]:!border-line-hairline [&>button]:!bg-panel [&>button:hover]:!bg-hover [&_svg]:!fill-text-2"
          />
          <MiniMap
            pannable
            zoomable
            className="!rounded-md !border !border-line-hairline !bg-panel !shadow-raised"
            maskColor="color-mix(in srgb, var(--canvas) 62%, transparent)"
            nodeColor={(node) => {
              const data = node.data as ExploreNodeData | undefined;
              const k = data?.node ? viewKind(data.node) : "intent";
              return typeMeta[k]?.mini ?? "var(--st-low-ink)";
            }}
            nodeStrokeWidth={0}
            nodeBorderRadius={3}
          />
        </ReactFlow>
      </div>
      <NodeDetailSheet
        node={selected}
        nodesById={nodesById}
        onSelect={setSelected}
        onOpenChange={(o) => !o && setSelected(null)}
      />
    </div>
  );
}

// displayEdges adds the relation label to the hovered edge only. Everything else
// about the edge is untouched, so hovering never rebuilds the graph.
function displayEdges(edges: RFEdge[], hovered: string | null): RFEdge[] {
  if (!hovered) return edges.map((e) => (e.label === undefined ? e : { ...e, label: undefined }));
  return edges.map((e) => {
    const label = (e.data as { relLabel?: string } | undefined)?.relLabel ?? e.label;
    return e.id === hovered ? { ...e, label } : { ...e, label: undefined };
  });
}

// GraphToolbar is a 32px strip above the canvas rather than a floating panel over
// it: the legend used to cover the top-left of the graph, which is exactly where
// exploration starts. Type glyphs carry the kinds; the dash samples carry the
// relation grammar.
function GraphToolbar({ isEmpty, emptyHint }: { isEmpty: boolean; emptyHint: string }) {
  const kinds: ExploreKind[] = ["begin", "goal", "intent", "fact", "finding", "hint", "digest"];
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 overflow-x-auto border-b border-line-hairline bg-panel px-2 text-caption whitespace-nowrap">
      {isEmpty ? (
        <span className="text-text-3">{emptyHint}</span>
      ) : (
        <>
          <span className="flex items-center gap-2.5">
            {kinds.map((k) => {
              const m = typeMeta[k];
              const Icon = m.icon;
              return (
                <span key={k} className="inline-flex items-center gap-1 text-text-2" title={m.label}>
                  <span className={cn("flex size-3.5 items-center justify-center rounded-[2px]", m.tint)}>
                    <Icon className="size-2 text-canvas" aria-hidden="true" />
                  </span>
                  {m.label}
                </span>
              );
            })}
          </span>
          <span aria-hidden="true" className="h-4 w-px shrink-0 bg-line-hairline" />
          <span className="flex items-center gap-2.5">
            {Object.entries(relLabel).map(([rel, label]) => {
              const style = REL_STYLE[rel] ?? REL_FALLBACK;
              return (
                <span key={rel} className="inline-flex items-center gap-1 text-text-2">
                  <svg aria-hidden="true" className="h-2 w-4 shrink-0 overflow-visible">
                    <line
                      x1="0"
                      y1="4"
                      x2="16"
                      y2="4"
                      style={{
                        stroke: style.color,
                        strokeWidth: style.width,
                        strokeDasharray: style.dash,
                        strokeLinecap: "round",
                      }}
                    />
                  </svg>
                  {label}
                </span>
              );
            })}
          </span>
        </>
      )}
    </div>
  );
}

// ExplorationGraph is the shared exploration graph / attack-path graph canvas — used by the task graph
// tab (full graph, polled) and the finding lineage view (origin→finding subgraph).
export function ExplorationGraph({
  nodes,
  edges,
  className,
  emptyHint,
}: {
  nodes: TaskNode[];
  edges: Edge[];
  className?: string;
  emptyHint?: string;
}) {
  return (
    <div className={cn("flex w-full flex-col overflow-hidden rounded-lg", className)}>
      <ReactFlowProvider>
        <ExplorationGraphInner nodes={nodes} edges={edges} emptyHint={emptyHint} />
      </ReactFlowProvider>
    </div>
  );
}
