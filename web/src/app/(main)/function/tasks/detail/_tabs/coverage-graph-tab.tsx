"use client";

import * as React from "react";
import type { Graph as G6Graph } from "@antv/g6";
import {
  AppWindow,
  Building2,
  Check,
  Globe,
  Link2,
  type LucideIcon,
  Radio,
  RefreshCw,
  Server,
  Waypoints,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { statusMeta } from "@/lib/status";
import type { CoverageAssetRef, CoverageAssetRefs, CoverageGraphEdge, CoverageGraphNode } from "@/lib/types";
import { cn } from "@/lib/utils";

// Default number of children shown per kind under each parent; the rest fold away, and "Show more" pulls in this many each time.
const FOLD_LIMIT = 20;
const FOLD_STEP = 20;
// The ledger asks the asset-refs endpoint one row at a time (it is the only source
// of per-asset findings). Bounded so a 400-node graph cannot turn a tab switch into
// a request storm; every unasked row still opens its drawer on demand.
const LEDGER_REF_LIMIT = 120;

type Kind = CoverageGraphNode["kind"];

// One row per kind: label, icon, the token class used for every DOM surface
// (chips, legend, drawer), the CSS custom property the G6 canvas resolves into a
// concrete colour (a 2d context cannot read `var()`), and the force-layout radius.
type KindMeta = { label: string; icon: LucideIcon; tint: string; token: string; size: number };

const kindMeta: Record<Kind, KindMeta> = {
  company: { label: t("Company"), icon: Building2, tint: "bg-sev-low-ink", token: "--st-low-ink", size: 46 },
  root_domain: { label: t("Root domain"), icon: Globe, tint: "bg-chart-2", token: "--chart-2", size: 38 },
  subdomain: { label: t("Subdomain"), icon: Waypoints, tint: "bg-chart-3", token: "--chart-3", size: 30 },
  ip: { label: "IP", icon: Server, tint: "bg-chart-5", token: "--chart-5", size: 28 },
  service: { label: t("Service"), icon: Radio, tint: "bg-chart-4", token: "--chart-4", size: 26 },
  app: { label: t("App"), icon: AppWindow, tint: "bg-chart-1", token: "--chart-1", size: 26 },
  endpoint: { label: t("Endpoint"), icon: Link2, tint: "bg-sev-info", token: "--st-info", size: 20 },
};

// G6 node icons: lucide's paths hand-inlined as data URIs (react-dom/server is not
// available in the React 19 client bundle). The stroke is the *canvas* token, so the
// glyph cuts out of a saturated fill in both themes instead of assuming white.
const KIND_PATH: Record<Kind, string> = {
  company:
    '<path d="M10 12h4"/><path d="M10 8h4"/><path d="M14 21v-3a2 2 0 0 0-4 0v3"/><path d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2"/><path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/>',
  root_domain:
    '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  subdomain:
    '<path d="m10.586 5.414-5.172 5.172"/><path d="m18.586 13.414-5.172 5.172"/><path d="M6 12h12"/><circle cx="12" cy="20" r="2"/><circle cx="12" cy="4" r="2"/><circle cx="20" cy="12" r="2"/><circle cx="4" cy="12" r="2"/>',
  ip: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  service:
    '<path d="M16.247 7.761a6 6 0 0 1 0 8.478"/><path d="M19.075 4.933a10 10 0 0 1 0 14.134"/><path d="M4.925 19.067a10 10 0 0 1 0-14.134"/><path d="M7.753 16.239a6 6 0 0 1 0-8.478"/><circle cx="12" cy="12" r="2"/>',
  app: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
  endpoint:
    '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/>',
};

const FOLD_PATH = '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>';

function svgUri(inner: string, ink: string, filled = false): string {
  const attrs = filled
    ? `fill="${ink}" stroke="none"`
    : `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ${attrs}>${inner}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

// ---------------------------------------------------------------------------
// Token resolution for the canvas renderer.
// Canvas 2d takes colours, not var() references, so every token the graph paints
// with is read off the live element once per theme revision.
// ---------------------------------------------------------------------------
function readToken(name: string): string {
  if (typeof window === "undefined") return "";
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || "currentColor";
}

function toRgb(color: string): [number, number, number] | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(color.trim());
  if (rgb) return [Math.round(Number(rgb[1])), Math.round(Number(rgb[2])), Math.round(Number(rgb[3]))];
  return null;
}

function withAlpha(color: string, alpha: number): string {
  const rgb = toRgb(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

// The theme can change under a mounted canvas (class toggle or preset switch), so
// the canvas graph is rebuilt on a revision bump instead of painting a light
// canvas inside a dark shell.
function useThemeRevision(): number {
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    const observer = new MutationObserver(() => setRevision((n) => n + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme-preset"],
    });
    return () => observer.disconnect();
  }, []);
  return revision;
}

// ---------------------------------------------------------------------------
// Folding: full graph → currently-visible node/edge set (top-down cascading fold).
// ---------------------------------------------------------------------------
type FoldNode = {
  fold: true;
  key: string;
  groupId: string;
  parentKey: string;
  kind: Kind;
  hidden: CoverageGraphNode[];
};
type AssetRenderNode = { fold: false; key: string; kind: Kind; node: CoverageGraphNode };
type RenderNode = AssetRenderNode | FoldNode;

function sortChildren(a: CoverageGraphNode, b: CoverageGraphNode): number {
  if (a.tested !== b.tested) return a.tested ? -1 : 1;
  return (a.label || "").localeCompare(b.label || "");
}

// Parent/child indexes shared by the canvas fold logic and the ledger tree.
function indexTree(nodes: CoverageGraphNode[], edges: CoverageGraphEdge[]) {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const parentOf = new Map<string, string>();
  const childrenOf = new Map<string, string[]>();
  for (const e of edges) {
    if (!byKey.has(e.src) || !byKey.has(e.dst)) continue;
    if (!parentOf.has(e.src)) parentOf.set(e.src, e.dst);
    const arr = childrenOf.get(e.dst);
    if (arr) arr.push(e.src);
    else childrenOf.set(e.dst, [e.src]);
  }
  return { byKey, parentOf, childrenOf };
}

function computeVisible(
  nodes: CoverageGraphNode[],
  edges: CoverageGraphEdge[],
  expanded: Map<string, number>,
): { renderNodes: RenderNode[]; renderEdges: CoverageGraphEdge[] } {
  const { byKey, parentOf, childrenOf } = indexTree(nodes, edges);

  const renderNodes: RenderNode[] = [];
  const visible = new Set<string>();
  const foldNodes: FoldNode[] = [];

  const queue: string[] = [];
  for (const n of nodes) {
    if (!parentOf.has(n.key)) {
      queue.push(n.key);
      visible.add(n.key);
    }
  }

  for (let qi = 0; qi < queue.length; qi++) {
    const parent = queue[qi];
    const kids = childrenOf.get(parent) ?? [];
    if (kids.length === 0) continue;
    const groups = new Map<Kind, CoverageGraphNode[]>();
    for (const ck of kids) {
      const cn = byKey.get(ck);
      if (!cn) continue;
      const g = groups.get(cn.kind);
      if (g) g.push(cn);
      else groups.set(cn.kind, [cn]);
    }
    for (const [kind, arr] of groups) {
      arr.sort(sortChildren);
      const groupId = `${parent}::${kind}`;
      const shown = expanded.get(groupId) ?? FOLD_LIMIT;
      const visibleChildren = arr.slice(0, shown);
      const hidden = arr.slice(shown);
      for (const c of visibleChildren) {
        if (!visible.has(c.key)) {
          visible.add(c.key);
          queue.push(c.key);
        }
      }
      if (hidden.length > 0) {
        foldNodes.push({ fold: true, key: `fold:${groupId}`, groupId, parentKey: parent, kind, hidden });
      }
    }
  }

  for (const n of nodes) {
    if (visible.has(n.key)) renderNodes.push({ fold: false, key: n.key, kind: n.kind, node: n });
  }
  const renderEdges: CoverageGraphEdge[] = edges.filter((e) => visible.has(e.src) && visible.has(e.dst));
  for (const f of foldNodes) {
    renderNodes.push(f);
    renderEdges.push({ src: f.key, dst: f.parentKey });
  }
  return { renderNodes, renderEdges };
}

// ---------------------------------------------------------------------------
// Ledger: the tree as a table, because the denominator is the information.
// A canvas shows ~3 readable nodes and hides how many assets are in scope;
// the ledger shows every row, with the tested/in-scope fraction per subtree.
// ---------------------------------------------------------------------------
type LedgerRow = {
  node: CoverageGraphNode;
  depth: number;
  /** tested descendants, this node included when it is itself in scope and tested */
  tested: number;
  /** in-scope descendants, this node included when in scope */
  inScope: number;
};

function buildLedger(nodes: CoverageGraphNode[], edges: CoverageGraphEdge[]): LedgerRow[] {
  const { byKey, parentOf, childrenOf } = indexTree(nodes, edges);
  // Subtree totals, computed once per key (post-order, cycle-safe).
  const totals = new Map<string, { tested: number; inScope: number }>();
  const walk = (key: string, seen: Set<string>): { tested: number; inScope: number } => {
    const cached = totals.get(key);
    if (cached) return cached;
    if (seen.has(key)) return { tested: 0, inScope: 0 };
    seen.add(key);
    const node = byKey.get(key);
    let tested = node?.in_scope && node.tested ? 1 : 0;
    let inScope = node?.in_scope ? 1 : 0;
    for (const child of childrenOf.get(key) ?? []) {
      const sub = walk(child, seen);
      tested += sub.tested;
      inScope += sub.inScope;
    }
    const total = { tested, inScope };
    totals.set(key, total);
    return total;
  };

  const rows: LedgerRow[] = [];
  const visited = new Set<string>();
  const emit = (key: string, depth: number) => {
    if (visited.has(key)) return;
    visited.add(key);
    const node = byKey.get(key);
    if (!node) return;
    const total = walk(key, new Set());
    rows.push({ node, depth, tested: total.tested, inScope: total.inScope });
    const kids = (childrenOf.get(key) ?? [])
      .map((k) => byKey.get(k))
      .filter((n): n is CoverageGraphNode => !!n)
      .sort(sortChildren);
    for (const kid of kids) emit(kid.key, depth + 1);
  };

  const roots = nodes.filter((n) => !parentOf.has(n.key)).sort(sortChildren);
  for (const root of roots) emit(root.key, 0);
  // Orphans (a cycle with no root) still deserve a row.
  for (const n of nodes) emit(n.key, 0);
  return rows;
}

// ---------------------------------------------------------------------------
// G6 data mapping. Custom fields go at the node top level (G6 v5 official force example convention: style/layout callbacks read d.<field> directly).
// ---------------------------------------------------------------------------
type G6NodeDatum = {
  id: string;
  kind: Kind;
  fold: boolean;
  tested: boolean;
  inScope: boolean;
  lbl: string;
  size: number;
};

function trunc(s: string, n = 26): string {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// Node text in the graph: services omit the full URL and show only port·title·status code; endpoints show only the path.
// Other kinds reuse the backend-provided label.
function graphLabel(n: CoverageGraphNode): string {
  if (n.kind === "service") {
    const parts: string[] = [];
    if (n.port) parts.push(`:${n.port}`);
    if (n.page_title) parts.push(n.page_title);
    if (n.status_code) parts.push(String(n.status_code));
    return parts.length ? parts.join(" · ") : n.domain || n.ip || n.label;
  }
  if (n.kind === "endpoint" && n.url) {
    try {
      return new URL(n.url).pathname || "/";
    } catch {
      /* invalid URL: fall back to the full label */
    }
  }
  return n.label;
}

function toG6Nodes(renderNodes: RenderNode[]): G6NodeDatum[] {
  return renderNodes.map((rn) => {
    if (rn.fold) {
      return {
        id: rn.key,
        kind: rn.kind,
        fold: true,
        tested: false,
        inScope: false,
        lbl: t("{count} more {kind}", { count: rn.hidden.length, kind: kindMeta[rn.kind].label }),
        size: 24,
      };
    }
    return {
      id: rn.key,
      kind: rn.kind,
      fold: false,
      tested: rn.node.tested,
      inScope: rn.node.in_scope,
      lbl: trunc(graphLabel(rn.node) || kindMeta[rn.kind].label),
      size: kindMeta[rn.kind].size,
    };
  });
}

// G6's types put custom fields under data, but the official force examples (and the runtime) read d.<field> at the top level.
// Callback parameters use unknown to satisfy the G6 signature; nd() casts back to our top-level shape internally.
const nd = (d: unknown) => d as G6NodeDatum;

// ---------------------------------------------------------------------------
// Drawers: asset nodes show details; fold nodes show the hidden list + "Show more".
// ---------------------------------------------------------------------------
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === undefined || children === null || children === "") return null;
  return (
    <div className="flex items-start gap-3 py-1 text-sm">
      <span className="text-text-3 w-16 shrink-0">{label}</span>
      <span className="text-text-1 min-w-0 flex-1 break-words">{children}</span>
    </div>
  );
}

function RefList({ title, items }: { title: string; items: CoverageAssetRef[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="text-text-3 mb-1 text-xs font-medium">
        {title} ({items.length})
      </h4>
      <div className="flex flex-col gap-1">
        {items.map((r) => (
          <div
            key={`${r.kind}-${r.id}`}
            className="flex flex-wrap items-start gap-2 rounded-md bg-well px-2 py-1.5 text-xs"
          >
            <span className="shrink-0 font-mono text-text-3">#{r.id}</span>
            {r.state && (
              <span className="text-text-3 shrink-0">
                {statusMeta(r.kind === "intent" ? "intent" : "node", r.state).label}
              </span>
            )}
            <span className="min-w-32 flex-1 break-words text-text-1">{r.summary || "—"}</span>
            {r.inherited && r.source_task_id && (
              <Badge variant="outline" className="shrink-0">
                {t("Source #{id} · read-only", { id: r.source_task_id })}
              </Badge>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AssetSheet({
  node,
  taskId,
  onOpenChange,
}: {
  node: CoverageGraphNode | null;
  taskId: string;
  onOpenChange: (open: boolean) => void;
}) {
  const meta = node ? kindMeta[node.kind] : null;
  const Icon = meta?.icon;
  const raw = node ? JSON.stringify(node, null, 2) : "";
  const [refs, setRefs] = React.useState<CoverageAssetRefs | null>(null);

  React.useEffect(() => {
    setRefs(null);
    if (!node?.asset_id) return;
    let cancelled = false;
    api
      .taskAssetRefs(taskId, node.asset_id)
      .then((r) => {
        if (!cancelled) setRefs(r);
      })
      .catch(() => {
        /* no refs or an error occurred: skip this section */
      });
    return () => {
      cancelled = true;
    };
  }, [node, taskId]);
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
                  <span className="text-text-3 truncate font-mono text-xs" title={node.label}>
                    {node.label}
                  </span>
                </div>
              </div>
            </SheetHeader>
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex w-full min-w-0 flex-col gap-4 p-4">
                <section>
                  <h4 className="text-text-3 mb-1 text-xs font-medium">{t("Properties")}</h4>
                  <DetailRow label={t("Type")}>{meta.label}</DetailRow>
                  <DetailRow label={t("Test status")}>
                    {node.in_scope ? (
                      node.tested ? (
                        <span className="text-run-done-ink">{t("Tested")}</span>
                      ) : (
                        <span className="text-text-2">{t("Untested")}</span>
                      )
                    ) : (
                      <span className="text-text-3">{t("Out of scope (connecting node)")}</span>
                    )}
                  </DetailRow>
                  <DetailRow label={t("Domain")}>{node.domain}</DetailRow>
                  <DetailRow label={t("Root domain")}>{node.root_domain}</DetailRow>
                  <DetailRow label="IP">{node.ip}</DetailRow>
                  <DetailRow label={t("Port")}>{node.port ? node.port : undefined}</DetailRow>
                  <DetailRow label="URL">
                    {node.url ? <span className="font-mono text-xs break-all">{node.url}</span> : undefined}
                  </DetailRow>
                  <DetailRow label={t("Title")}>{node.page_title}</DetailRow>
                  <DetailRow label={t("Status code")}>{node.status_code ? node.status_code : undefined}</DetailRow>
                  <DetailRow label={t("App")}>{node.app_name}</DetailRow>
                  <DetailRow label={t("Asset ID")}>
                    {node.asset_id ? <span className="font-mono text-xs">{node.asset_id}</span> : undefined}
                  </DetailRow>
                </section>
                {refs && (refs.intents.length > 0 || refs.facts.length > 0 || refs.findings.length > 0) && (
                  <section className="flex flex-col gap-3 border-t pt-3">
                    <RefList title={t("Related intents")} items={refs.intents} />
                    <RefList title={t("Related facts")} items={refs.facts} />
                    <RefList title={t("Related findings")} items={refs.findings} />
                  </section>
                )}
                <section className="border-t pt-3">
                  <h4 className="text-text-3 mb-1.5 text-xs font-medium">{t("Raw data")}</h4>
                  <pre className="max-w-full overflow-hidden rounded-md border border-line-hairline bg-well p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap text-text-1">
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

function FoldSheet({
  fold,
  onOpenChange,
  onShowMore,
  onPick,
}: {
  fold: FoldNode | null;
  onOpenChange: (open: boolean) => void;
  onShowMore: (groupId: string) => void;
  onPick: (n: CoverageGraphNode) => void;
}) {
  const meta = fold ? kindMeta[fold.kind] : null;
  const Icon = meta?.icon;
  return (
    <Sheet open={fold !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 data-[side=right]:sm:max-w-md">
        {fold && meta && Icon && (
          <>
            <SheetHeader className="border-b p-4">
              <SheetTitle className="text-base">
                {t("Hidden {kind} ({count})", { kind: meta.label, count: fold.hidden.length })}
              </SheetTitle>
              <p className="text-text-3 text-xs">
                {t('Tested items are shown first. Click "Show more" to pull the next batch into the graph.')}
              </p>
            </SheetHeader>
            <ScrollArea className="min-h-0 flex-1">
              <div className="flex flex-col gap-1 p-3">
                {fold.hidden.map((n) => (
                  <button
                    key={n.key}
                    type="button"
                    onClick={() => onPick(n)}
                    className="hover:bg-hover flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                  >
                    <span
                      className={cn(
                        "flex size-5 shrink-0 items-center justify-center rounded-sm",
                        n.tested ? meta.tint : "bg-text-disabled",
                      )}
                    >
                      <Icon className="size-3 text-canvas" />
                    </span>
                    <span className="min-w-0 flex-1 truncate font-mono text-xs" title={n.label}>
                      {n.label}
                    </span>
                    {n.tested && <span className="size-1.5 shrink-0 rounded-full bg-run-done" />}
                  </button>
                ))}
              </div>
            </ScrollArea>
            <div className="border-t p-3">
              <Button className="w-full" variant="outline" onClick={() => onShowMore(fold.groupId)}>
                {t("Show more (+{count})", { count: FOLD_STEP })}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// CoverageLedger — the default view.
//
// Column map:
//   type        glyph + kind label      (what the node is)
//   asset       indented label, subtree depth, opens the drawer
//   in scope    ✓ / ✗                   (the scope flag, not a guess)
//   tested      n/m over the subtree    (n tested, m in scope — the denominator)
//   findings    findings pinned to this asset (the refs ledger, loaded lazily)
//   coverage    n/m as a bar            (the same fraction, shape not digits)
// ---------------------------------------------------------------------------
function CoverageLedger({
  rows,
  refsByAsset,
  requested,
  onPick,
}: {
  rows: LedgerRow[];
  refsByAsset: Record<number, CoverageAssetRefs>;
  /** Asset ids whose findings count is actually in flight (the bounded batch). */
  requested: Set<number>;
  onPick: (n: CoverageGraphNode) => void;
}) {
  return (
    // The table's own container becomes the scroll box so the sticky header rides
    // the top of the ledger instead of scrolling away with it.
    <div className="h-full min-h-0 [&>[data-slot=table-container]]:h-full [&>[data-slot=table-container]]:overflow-auto">
      <Table className="min-w-[56rem]">
        <TableHeader>
          <TableRow>
            <TableHead className="w-36">{t("Type")}</TableHead>
            <TableHead>{t("Asset")}</TableHead>
            <TableHead className="w-24">{t("In scope")}</TableHead>
            <TableHead className="w-28 text-right">{t("Tested")}</TableHead>
            <TableHead className="w-24 text-right">{t("Findings")}</TableHead>
            <TableHead className="w-32">{t("Coverage")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const meta = kindMeta[row.node.kind];
            const Icon = meta.icon;
            const pct = row.inScope > 0 ? (row.tested / row.inScope) * 100 : 0;
            const refs = row.node.asset_id ? refsByAsset[row.node.asset_id] : undefined;
            const findings = refs?.findings.length;
            return (
              <TableRow key={row.node.key}>
                <TableCell>
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={cn("flex size-4 shrink-0 items-center justify-center rounded-sm", meta.tint)}
                    >
                      <Icon className="size-2.5 text-canvas" />
                    </span>
                    <span className="text-text-3 text-caption">{meta.label}</span>
                  </span>
                </TableCell>
                <TableCell className="max-w-0 w-full">
                  <div className="flex min-w-0 items-center gap-1.5" style={{ paddingLeft: row.depth * 14 }}>
                    <button
                      type="button"
                      onClick={() => onPick(row.node)}
                      className="min-w-0 truncate text-left text-body-compact text-text-1 underline-offset-2 hover:text-link hover:underline"
                      title={row.node.label}
                    >
                      {row.node.label}
                    </button>
                  </div>
                </TableCell>
                <TableCell>
                  {row.node.in_scope ? (
                    <span className="inline-flex items-center gap-1 text-run-done-ink">
                      <Check aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">{t("In scope")}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-text-3">
                      <X aria-hidden="true" className="size-3.5" />
                      <span className="sr-only">{t("Out of scope")}</span>
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {row.inScope > 0 ? (
                    <span className="text-body-compact tabular-nums text-text-1">
                      {row.tested}
                      <span className="text-text-3">/{row.inScope}</span>
                    </span>
                  ) : (
                    <span className="text-text-3">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {findings !== undefined ? (
                    <span
                      className={cn(
                        "text-body-compact tabular-nums",
                        findings > 0 ? "font-semibold text-text-1" : "text-text-3",
                      )}
                    >
                      {findings}
                    </span>
                  ) : row.node.asset_id && requested.has(row.node.asset_id) ? (
                    <span className="text-text-3" title={t("Findings")}>
                      …
                    </span>
                  ) : (
                    <span className="text-text-3" title={t("Findings")}>
                      —
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <span aria-hidden="true" className="h-1 w-16 overflow-hidden rounded-full bg-well">
                      <span
                        className="block h-full rounded-full bg-run-done"
                        style={{ width: `${Math.max(pct > 0 ? 3 : 0, pct)}%` }}
                      />
                    </span>
                    <span className="text-caption tabular-nums text-text-3">
                      {row.inScope > 0 ? `${Math.round(pct)}%` : "—"}
                    </span>
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ---------------------------------------------------------------------------
// CoverageCanvas — the G6 force-directed view, behind the toggle.
// ---------------------------------------------------------------------------
function CoverageCanvas({
  renderNodes,
  renderEdges,
  onPickAsset,
  onPickFold,
}: {
  renderNodes: RenderNode[];
  renderEdges: CoverageGraphEdge[];
  onPickAsset: (n: CoverageGraphNode) => void;
  onPickFold: (key: string) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const graphRef = React.useRef<G6Graph | null>(null);
  const themeRevision = useThemeRevision();
  // The click handler needs the latest key→RenderNode map (G6 event callbacks read it via ref).
  const renderMapRef = React.useRef<Map<string, RenderNode>>(new Map());
  const gDataRef = React.useRef<{ nodes: G6NodeDatum[]; edges: { source: string; target: string }[] }>({
    nodes: [],
    edges: [],
  });

  // Maintain gDataRef + renderMapRef (read by events and graph data application).
  gDataRef.current = {
    nodes: toG6Nodes(renderNodes),
    edges: renderEdges.map((e) => ({ source: e.src, target: e.dst })),
  };
  const rmap = new Map<string, RenderNode>();
  for (const rn of renderNodes) rmap.set(rn.key, rn);
  renderMapRef.current = rmap;

  const applyData = React.useCallback(() => {
    const graph = graphRef.current;
    if (!graph || graph.destroyed) return;
    graph.setData(gDataRef.current);
    // render() runs the d3-force layout asynchronously; if the component unmounts/destroys before
    // the layout lands, g6 throws accessing transform on the cleared context (see runtime/layout transformDataAfterLayout). This is a pure
    // teardown race — swallow it, functionality is unaffected; real render errors (graph not destroyed) are still logged.
    void graph.render().catch((err) => {
      if (!graph.destroyed) console.error("[coverage-graph] render:", err);
    });
  }, []);

  // Build the graph (once per theme revision). Dynamic import avoids the window dependency during SSR/static export.
  // biome-ignore lint/correctness/useExhaustiveDependencies: themeRevision is a deliberate rebuild trigger (canvas colours are resolved tokens)
  React.useEffect(() => {
    let destroyed = false;
    let graph: G6Graph | null = null;
    // Resolve the token layer into the concrete colours a 2d context can paint.
    const canvasInk = readToken("--canvas");
    const panel = readToken("--panel");
    const well = readToken("--well");
    const text2 = readToken("--text-2");
    const lineStrong = readToken("--line-strong");
    const lineHairline = readToken("--line-hairline");
    const low = readToken("--st-low");

    const kindInk = new Map<Kind, string>(
      (Object.keys(kindMeta) as Kind[]).map((k) => [k, readToken(kindMeta[k].token)]),
    );
    const iconOnFill = new Map<Kind, string>(
      (Object.keys(kindMeta) as Kind[]).map((k) => [k, svgUri(KIND_PATH[k], canvasInk)]),
    );
    const iconOnMuted = new Map<Kind, string>(
      (Object.keys(kindMeta) as Kind[]).map((k) => [k, svgUri(KIND_PATH[k], text2)]),
    );
    const foldIcon = svgUri(FOLD_PATH, text2, true);

    // Tested = its kind's token fill; in scope but untested = the achromatic low
    // anchor at 35%; out of scope / folded = well with a dashed hairline stroke.
    const nodeFill = (d: G6NodeDatum): string => {
      if (d.fold) return well;
      if (!d.inScope) return withAlpha(well, 0.6);
      if (d.tested) return kindInk.get(d.kind) ?? low;
      return withAlpha(low, 0.35);
    };
    const nodeStroke = (d: G6NodeDatum): string => {
      if (d.fold || !d.inScope) return lineStrong;
      if (d.tested) return panel;
      return lineHairline;
    };
    const nodeIcon = (d: G6NodeDatum): string => {
      if (d.fold) return foldIcon;
      const set = d.tested && d.inScope ? iconOnFill : iconOnMuted;
      return set.get(d.kind) ?? foldIcon;
    };

    void (async () => {
      const { Graph } = await import("@antv/g6");
      if (destroyed || !containerRef.current) return;
      graph = new Graph({
        container: containerRef.current,
        autoResize: true,
        autoFit: "view",
        // Transparent: the container paints --well, so light/dark/preset all work.
        background: "transparent",
        node: {
          style: {
            size: (d: unknown) => nd(d).size,
            fill: (d: unknown) => nodeFill(nd(d)),
            stroke: (d: unknown) => nodeStroke(nd(d)),
            lineWidth: (d: unknown) => (nd(d).fold || !nd(d).inScope ? 1 : 1.5),
            lineDash: (d: unknown) => (nd(d).fold || !nd(d).inScope ? [3, 3] : [0]),
            iconSrc: (d: unknown) => nodeIcon(nd(d)),
            iconWidth: (d: unknown) => Math.max(12, nd(d).size * 0.55),
            iconHeight: (d: unknown) => Math.max(12, nd(d).size * 0.55),
            labelText: (d: unknown) => nd(d).lbl,
            labelFontSize: 10,
            labelPlacement: "bottom",
            labelFill: text2,
            labelBackground: true,
            labelBackgroundFill: withAlpha(panel, 0.78),
            labelBackgroundRadius: 3,
            labelPadding: [1, 3],
          },
        },
        edge: {
          style: { stroke: withAlpha(lineStrong, 0.45), lineWidth: 1, endArrow: false },
        },
        layout: {
          type: "d3-force",
          collide: { radius: (d: unknown) => (nd(d).size ? nd(d).size : 20) + 8 },
          link: {
            distance: (edge: unknown) => {
              // Top levels (company/root domain) sit farther from child nodes, leaves closer. edge.source may be an id or an already-resolved node.
              const s = (edge as { source: string | { id?: string } }).source;
              const srcId = typeof s === "string" ? s : (s?.id ?? "");
              const src = renderMapRef.current.get(srcId);
              const k = src && !src.fold ? src.kind : "endpoint";
              return k === "company" || k === "root_domain" ? 120 : 60;
            },
          },
          manyBody: {
            strength: (d: unknown) => (nd(d).kind === "endpoint" || nd(d).fold ? -60 : -200),
          },
        },
        behaviors: ["drag-element-force", "drag-canvas", "zoom-canvas"],
      });
      graph.on("node:click", (evt: unknown) => {
        const id = (evt as { target?: { id?: string } }).target?.id;
        if (!id) return;
        const rn = renderMapRef.current.get(id);
        if (!rn) return;
        if (rn.fold) onPickFold(rn.key);
        else onPickAsset(rn.node);
      });
      graphRef.current = graph;
      applyData();
    })();
    return () => {
      destroyed = true;
      // Stop the layout before destroying: shrink the race window between "layout in flight" and "context cleared".
      try {
        graph?.stopLayout();
      } catch {
        /* the graph may not be built yet or may have no layout context */
      }
      graph?.destroy();
      graphRef.current = null;
    };
  }, [applyData, themeRevision, onPickAsset, onPickFold]);

  // Visible set changed → re-feed data + layout.
  const sig = React.useMemo(
    () =>
      `${renderNodes
        .map((n) => `${n.key}:${n.fold ? "f" : n.node.tested ? "t" : "u"}`)
        .sort()
        .join(",")}|${renderEdges.length}`,
    [renderNodes, renderEdges],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: sig is a deliberate re-layout trigger dependency
  React.useEffect(() => {
    applyData();
  }, [sig, applyData]);

  return (
    <div ref={containerRef} className="h-full w-full bg-well" role="img" aria-label={t("Coverage graph canvas")} />
  );
}

// ---------------------------------------------------------------------------
function CoveragePane({ taskId, coverageEnabled = true }: { taskId: string; coverageEnabled?: boolean }) {
  const [data, setData] = React.useState<{
    nodes: CoverageGraphNode[];
    edges: CoverageGraphEdge[];
  } | null>(null);
  const [expanded, setExpanded] = React.useState<Map<string, number>>(new Map());
  const [selectedAsset, setSelectedAsset] = React.useState<CoverageGraphNode | null>(null);
  const [selectedFoldId, setSelectedFoldId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  // The ledger is the default view: it states the denominator instead of hiding it
  // behind ~3 readable nodes. The canvas stays one click away.
  const [view, setView] = React.useState<"ledger" | "canvas">("ledger");
  // Lazily-loaded per-asset refs (the only source of findings for a row).
  const [refsByAsset, setRefsByAsset] = React.useState<Record<number, CoverageAssetRefs>>({});
  const requestedRefs = React.useRef<Set<number>>(new Set());

  const fetchGraph = React.useCallback(() => {
    setLoading(true);
    api
      .taskCoverageGraph(taskId)
      .then((g) => {
        // Asset coverage disabled (B1): the graph still renders (in-scope assets/company links remain visible), but
        // tested state is flattened away — no test progress and no tested highlight.
        const nodes = coverageEnabled ? (g.nodes ?? []) : (g.nodes ?? []).map((n) => ({ ...n, tested: false }));
        setData({ nodes, edges: g.edges ?? [] });
      })
      .catch(() => {
        /* keep the previous data */
      })
      .finally(() => setLoading(false));
  }, [taskId, coverageEnabled]);

  React.useEffect(() => {
    fetchGraph();
  }, [fetchGraph]);

  const { renderNodes, renderEdges } = React.useMemo(
    () =>
      data
        ? computeVisible(data.nodes, data.edges, expanded)
        : { renderNodes: [] as RenderNode[], renderEdges: [] as CoverageGraphEdge[] },
    [data, expanded],
  );

  const ledgerRows = React.useMemo(() => (data ? buildLedger(data.nodes, data.edges) : []), [data]);

  // Findings column: one refs request per in-scope asset, sequential, cached for the
  // life of the tab. Rows that never got asked still open their drawer on click,
  // which fetches the same endpoint through the existing handler.
  const refIdsKey = React.useMemo(
    () =>
      ledgerRows
        .filter((r) => r.node.asset_id && r.node.in_scope)
        .slice(0, LEDGER_REF_LIMIT)
        .map((r) => r.node.asset_id)
        .join(","),
    [ledgerRows],
  );

  const requestedIds = React.useMemo(() => new Set(refIdsKey ? refIdsKey.split(",").map(Number) : []), [refIdsKey]);

  React.useEffect(() => {
    if (view !== "ledger" || !refIdsKey) return;
    let alive = true;
    const queue = refIdsKey
      .split(",")
      .map(Number)
      .filter((id) => Number.isFinite(id) && !requestedRefs.current.has(id));
    for (const id of queue) requestedRefs.current.add(id);
    void (async () => {
      for (const id of queue) {
        if (!alive) return;
        try {
          const refs = await api.taskAssetRefs(taskId, id);
          if (!alive) return;
          setRefsByAsset((prev) => ({ ...prev, [id]: refs }));
        } catch {
          if (!alive) return;
          requestedRefs.current.delete(id); // transient: allow a later pass
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [view, refIdsKey, taskId]);

  const showMore = React.useCallback((groupId: string) => {
    setExpanded((prev) => {
      const m = new Map(prev);
      m.set(groupId, (m.get(groupId) ?? FOLD_LIMIT) + FOLD_STEP);
      return m;
    });
  }, []);

  const onPickAsset = React.useCallback((n: CoverageGraphNode) => setSelectedAsset(n), []);
  const onPickFold = React.useCallback((key: string) => setSelectedFoldId(key), []);

  const selectedFold =
    selectedFoldId != null
      ? ((renderNodes.find((n) => n.fold && n.key === selectedFoldId) as FoldNode | undefined) ?? null)
      : null;
  React.useEffect(() => {
    if (selectedFoldId != null && !selectedFold) setSelectedFoldId(null);
  }, [selectedFoldId, selectedFold]);

  const total = data?.nodes.length ?? 0;
  const tested = data?.nodes.filter((n) => n.in_scope && n.tested).length ?? 0;
  const inScope = data?.nodes.filter((n) => n.in_scope).length ?? 0;
  const pct = inScope > 0 ? Math.round((tested / inScope) * 100) : null;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {/* 36px instrument strip: view toggle, the denominator, refresh. */}
      <div className="flex h-9 shrink-0 flex-wrap items-center gap-3 border-b border-line-hairline bg-panel px-(--cell-x) text-caption">
        {/* A real fieldset groups the two views: the ledger is the accessible
            reading of the canvas, so the switch itself must be announced. */}
        <fieldset className="m-0 flex min-w-0 gap-0.5 rounded-md border border-line-hairline bg-well p-0.5">
          <legend className="sr-only">{t("Coverage")}</legend>
          {(
            [
              { v: "ledger", label: t("Ledger") },
              { v: "canvas", label: t("Canvas") },
            ] as const
          ).map(({ v, label }) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={cn(
                "rounded-sm px-2 py-0.5 text-caption font-medium transition-colors duration-(--duration-1)",
                view === v ? "bg-panel text-text-1 shadow-raised" : "text-text-3 hover:text-text-1",
              )}
            >
              {label}
            </button>
          ))}
        </fieldset>

        {total > 0 ? (
          <span className="text-text-3">
            {t("In scope")} <span className="text-text-1 font-semibold tabular-nums">{inScope}</span>
            {coverageEnabled && (
              <>
                {" · "}
                {t("Tested")} <span className="text-text-1 font-semibold tabular-nums">{tested}</span>
                {pct !== null && <span className="tabular-nums"> ({pct}%)</span>}
              </>
            )}
          </span>
        ) : (
          <span className="text-text-3">
            {loading ? t("Loading…") : t("No in-scope assets yet (anchor the task scope first)")}
          </span>
        )}

        <Button
          variant="ghost"
          size="icon"
          className="ml-auto size-6"
          onClick={fetchGraph}
          title={t("Refresh")}
          aria-label={t("Refresh")}
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </Button>
      </div>

      {view === "canvas" ? (
        <div className="relative min-h-0 flex-1">
          <CoverageCanvas
            renderNodes={renderNodes}
            renderEdges={renderEdges}
            onPickAsset={onPickAsset}
            onPickFold={onPickFold}
          />
          {/* Legend stays in canvas mode only; the ledger is self-describing. */}
          <div className="bg-panel/95 pointer-events-auto absolute bottom-3 left-3 flex max-w-[340px] flex-col gap-2 rounded-md border border-line-hairline p-2.5 text-caption shadow-overlay backdrop-blur">
            <div className="flex flex-wrap gap-x-3 gap-y-1.5">
              {(Object.keys(kindMeta) as Kind[]).map((k) => {
                const m = kindMeta[k];
                const Icon = m.icon;
                return (
                  <span key={k} className="text-text-1 inline-flex items-center gap-1.5">
                    <span className={cn("flex size-4 items-center justify-center rounded-sm", m.tint)}>
                      <Icon className="size-2.5 text-canvas" />
                    </span>
                    {m.label}
                  </span>
                );
              })}
            </div>
            <div className="border-line-hairline text-text-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t pt-2">
              {coverageEnabled && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-full bg-run-done" /> {t("Tested (highlighted)")}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="size-3 rounded-full bg-sev-low" /> {t("Untested")}
                  </span>
                </>
              )}
              <span className="inline-flex items-center gap-1.5">
                <span className="size-3 rounded-full border border-dashed border-line-strong bg-well" />{" "}
                {t("Out of scope")}
              </span>
            </div>
            <p className="text-text-3 border-line-hairline border-t pt-2 leading-relaxed">
              {t(
                'Force-directed layout; drag nodes and scroll to zoom. The gray "⋯" is a fold node — click it to expand more.',
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="min-h-0 flex-1">
          <CoverageLedger rows={ledgerRows} refsByAsset={refsByAsset} requested={requestedIds} onPick={onPickAsset} />
        </div>
      )}

      <AssetSheet node={selectedAsset} taskId={taskId} onOpenChange={(o) => !o && setSelectedAsset(null)} />
      <FoldSheet
        fold={selectedFold}
        onOpenChange={(o) => !o && setSelectedFoldId(null)}
        onShowMore={showMore}
        onPick={(n) => {
          setSelectedFoldId(null);
          setSelectedAsset(n);
        }}
      />
    </div>
  );
}

export function CoverageGraphTab({ taskId, coverageEnabled = true }: { taskId: string; coverageEnabled?: boolean }) {
  return (
    <Card>
      <CardContent className="p-0">
        <div className="h-[72vh] w-full overflow-hidden rounded-lg">
          <CoveragePane taskId={taskId} coverageEnabled={coverageEnabled} />
        </div>
      </CardContent>
    </Card>
  );
}
