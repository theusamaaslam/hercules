"use client";

import * as React from "react";

import Link from "next/link";

import {
  ActivityIcon,
  AlertTriangleIcon,
  ArrowUpRightIcon,
  BugIcon,
  ClockIcon,
  NetworkIcon,
  RefreshCwIcon,
  ShieldCheckIcon,
  TargetIcon,
  ZapIcon,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";

import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import type {
  Activity,
  Agent,
  ConvTokenSummary,
  Finding,
  InterceptPending,
  LLMProfile,
  MCPServer,
  Settings,
  SkillItem,
  Stats,
  Task,
  TokenTotal,
  Tool,
  TrafficExchange,
  UsageStats,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { setVisibleInterval } from "@/lib/polling";
import { useActiveCompany } from "@/stores/company/company-store";

// ── chart constants ───────────────────────────────────────────────────────────

// Chart series read the --chart-* ramp, so the three series stay distinguishable
// in light, dark and every theme preset without a second colour decision here.
const dailyTrendConfig = {
  input: { label: t("Input"), color: "var(--chart-2)" },
  output: { label: t("Output"), color: "var(--chart-5)" },
  cacheRead: { label: t("Cache read"), color: "var(--chart-3)" },
} satisfies ChartConfig;

// ── helpers ──────────────────────────────────────────────────────────────────

function fmtRel(ts?: string | number): string {
  if (!ts) return "—";
  const ms = Date.now() - (typeof ts === "number" ? ts * 1000 : Date.parse(ts as string));
  const s = Math.floor(ms / 1000);
  if (s < 60) return t("{n}s ago", { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t("{n}m ago", { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t("{n}h ago", { n: h });
  return t("{n}d ago", { n: Math.floor(h / 24) });
}

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(n);
}

const ASSET_TYPE_LABELS: Record<string, string> = {
  root_domain: t("Root domain"),
  ip: "IP",
  subdomain: t("Subdomain"),
  app: t("App"),
  service: t("Service"),
  endpoint: t("Endpoint"),
};

// Asset bars and traffic buckets: the chart ramp for the data family, the run-*
// family for outcome (done = 2xx, failed = 5xx). No palette class survives here.
const ASSET_COLORS: Record<string, string> = {
  root_domain: "bg-chart-2",
  ip: "bg-chart-5",
  subdomain: "bg-chart-3",
  app: "bg-chart-1",
  service: "bg-chart-4",
  endpoint: "bg-sev-info",
};

function statusColor(code: number): string {
  if (code < 300) return "text-run-done-ink";
  if (code < 400) return "text-sev-info-ink";
  if (code < 500) return "text-sev-medium-ink";
  return "text-run-failed-ink";
}

function statusBg(code: number): string {
  if (code < 300) return "bg-run-done";
  if (code < 400) return "bg-sev-info";
  if (code < 500) return "bg-sev-medium";
  return "bg-run-failed";
}

// ── sub-components ────────────────────────────────────────────────────────────

function LiveDot({ className }: { className?: string }) {
  return <span className={cn("inline-block size-1.5 shrink-0 animate-pulse rounded-full bg-run-running", className)} />;
}

function SectionTitle({
  icon: Icon,
  children,
  sub,
}: {
  icon: React.ElementType;
  children: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between">
      <div className="flex items-center gap-1.5 text-xs font-semibold">
        <Icon className="size-3.5 text-muted-foreground" />
        {children}
      </div>
      {sub && <span className="text-[10px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

// ── load state ───────────────────────────────────────────────────────────────

// Each fetched source gets its own state. Panels combine the sources they read,
// so one failing endpoint degrades that panel only — and a dead backend is
// visible as an error instead of being flattened into zeros and empty states.
type LoadState = "loading" | "ready" | "error";

const SOURCE_KEYS = [
  "tasks",
  "findings",
  "activity",
  "tokens",
  "conversations",
  "usage",
  "stats",
  "settings",
  "pending",
  "traffic",
  "assets",
  "agents",
  "mcp",
  "skills",
  "tools",
  "profiles",
] as const;

type SourceKey = (typeof SOURCE_KEYS)[number];
type SourceStates = Record<SourceKey, LoadState>;

const INITIAL_SOURCE_STATES = Object.fromEntries(SOURCE_KEYS.map((key) => [key, "loading"])) as SourceStates;

// The dashboard sections named in the error banner, mapped to the sources they read.
const SECTION_GROUPS: { label: string; keys: SourceKey[] }[] = [
  { label: "Tasks", keys: ["tasks"] },
  { label: "Findings", keys: ["findings"] },
  { label: "Activity feed", keys: ["activity"] },
  { label: "Traffic exchanges", keys: ["traffic"] },
  { label: "Asset nodes", keys: ["assets"] },
  { label: "Token usage", keys: ["tokens", "conversations", "usage", "profiles"] },
  { label: "System status", keys: ["stats", "settings", "pending", "agents", "mcp", "skills", "tools"] },
];

function settledState(result: PromiseSettledResult<unknown>): LoadState {
  return result.status === "fulfilled" ? "ready" : "error";
}

// A panel keeps showing its last-good data while a refresh is in flight or has
// failed; only a panel with no data at all falls back to loading/error visuals.
function panelState(state: LoadState, hasData: boolean): LoadState {
  return hasData ? "ready" : state;
}

// PanelFallback is the panel body for "no data yet": a skeleton on first load,
// an explicit error with Retry when the first load failed, and the caller's
// empty-state copy only once the source is genuinely ready and empty.
function PanelFallback({
  state,
  empty,
  onRetry,
  className,
  rows = 3,
}: {
  state: LoadState;
  empty: string;
  onRetry: () => void;
  className?: string;
  rows?: number;
}) {
  if (state === "loading") {
    return (
      <div aria-hidden="true" className={cn("space-y-2 py-2", className)}>
        {Array.from({ length: rows }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className={cn("flex flex-col items-center gap-2 py-4 text-center", className)}>
        <p className="text-small text-text-3">{t("Could not load")}</p>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("Retry")}
        </Button>
      </div>
    );
  }
  return <div className={cn("py-4 text-center text-small text-text-3", className)}>{empty}</div>;
}

// ── page ─────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  // The sidebar's company switcher narrows the finding-derived panels to that
  // company (server-side `company` filter). Undefined means all companies.
  const company = useActiveCompany();
  // data state
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [findings, setFindings] = React.useState<Finding[]>([]);
  const [stats, setStats] = React.useState<Stats | null>(null);
  const [settings, setSettings] = React.useState<Settings | null>(null);
  const [pending, setPending] = React.useState<InterceptPending[]>([]);
  const [activity, setActivity] = React.useState<Activity[]>([]);
  const [tokens, setTokens] = React.useState<TokenTotal | null>(null);
  const [convTokens, setConvTokens] = React.useState<ConvTokenSummary[]>([]);
  const [usageStats, setUsageStats] = React.useState<UsageStats | null>(null);
  const [assetCounts, setAssetCounts] = React.useState<Record<string, number>>({});
  const [traffic, setTraffic] = React.useState<TrafficExchange[]>([]);
  const [agents, setAgents] = React.useState<Agent[]>([]);
  const [mcpServers, setMcpServers] = React.useState<MCPServer[]>([]);
  const [skills, setSkills] = React.useState<SkillItem[]>([]);
  const [tools, setTools] = React.useState<Tool[]>([]);
  const [llmProfiles, setLLMProfiles] = React.useState<LLMProfile[]>([]);

  // Per-source load state plus a token that forces every poll to rerun on Retry.
  const [sources, setSources] = React.useState<SourceStates>(INITIAL_SOURCE_STATES);
  const [reloadToken, setReloadToken] = React.useState(0);

  const retryAll = React.useCallback(() => {
    // Failed sources go back to loading so their panels show skeletons while the
    // retry is in flight; sources that still have data keep rendering it.
    setSources((prev) => {
      const next = { ...prev };
      for (const key of SOURCE_KEYS) if (next[key] === "error") next[key] = "loading";
      return next;
    });
    setReloadToken((token) => token + 1);
  }, []);

  // The task list is the most expensive dashboard source. Poll it independently
  // so a large history cannot hold back every other dashboard panel.
  React.useEffect(() => {
    let alive = true;
    let loading = false;
    let signature = "";
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const [result] = await Promise.allSettled([api.tasks()]);
        if (!alive) return;
        if (result.status === "fulfilled") {
          const nextSignature = JSON.stringify(result.value.tasks);
          if (nextSignature !== signature) {
            signature = nextSignature;
            setTasks(result.value.tasks);
          }
        }
        setSources((prev) => ({ ...prev, tasks: settledState(result) }));
      } finally {
        loading = false;
      }
    };
    void load();
    const stopPolling = setVisibleInterval(load, 5000);
    return () => {
      alive = false;
      stopPolling();
    };
  }, [reloadToken]);

  // The remaining fast sources stay batched so one poll causes a single render.
  React.useEffect(() => {
    let alive = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const [
          findingsResult,
          statsResult,
          settingsResult,
          pendingResult,
          activityResult,
          tokensResult,
          conversationsResult,
        ] = await Promise.allSettled([
          api.findings(undefined, company),
          api.stats(),
          api.settings(),
          api.interceptPending(),
          api.activity(undefined, { limit: 30 }),
          api.tokenStats(),
          api.conversationTokens(),
        ]);
        if (!alive) return;
        if (findingsResult.status === "fulfilled") setFindings(findingsResult.value);
        if (statsResult.status === "fulfilled") setStats(statsResult.value);
        if (settingsResult.status === "fulfilled") setSettings(settingsResult.value);
        if (pendingResult.status === "fulfilled") setPending(pendingResult.value);
        if (activityResult.status === "fulfilled") setActivity(activityResult.value.items);
        if (tokensResult.status === "fulfilled") setTokens(tokensResult.value.total ?? null);
        if (conversationsResult.status === "fulfilled") setConvTokens(conversationsResult.value);
        setSources((prev) => ({
          ...prev,
          findings: settledState(findingsResult),
          stats: settledState(statsResult),
          settings: settledState(settingsResult),
          pending: settledState(pendingResult),
          activity: settledState(activityResult),
          tokens: settledState(tokensResult),
          conversations: settledState(conversationsResult),
        }));
      } finally {
        loading = false;
      }
    };
    void load();
    const stopPolling = setVisibleInterval(load, 5000);
    return () => {
      alive = false;
      stopPolling();
    };
  }, [company, reloadToken]);

  // slow poll: traffic, assets, system-static (every 15s)
  React.useEffect(() => {
    let alive = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const [
          trafficResult,
          countsResult,
          agentsResult,
          mcpResult,
          skillsResult,
          toolsResult,
          profilesResult,
          usageResult,
        ] = await Promise.allSettled([
          api.traffic(0, 50),
          api.assetCounts(),
          api.agents(),
          api.mcpServers(),
          api.skills(),
          api.tools(),
          api.llmProfiles(),
          api.usageStats(365),
        ]);
        if (!alive) return;
        if (trafficResult.status === "fulfilled") setTraffic(trafficResult.value.exchanges ?? []);
        if (countsResult.status === "fulfilled") setAssetCounts(countsResult.value ?? {});
        if (agentsResult.status === "fulfilled") setAgents(agentsResult.value);
        if (mcpResult.status === "fulfilled") setMcpServers(mcpResult.value);
        if (skillsResult.status === "fulfilled") setSkills(skillsResult.value);
        if (toolsResult.status === "fulfilled") setTools(toolsResult.value);
        if (profilesResult.status === "fulfilled") setLLMProfiles(profilesResult.value);
        if (usageResult.status === "fulfilled") setUsageStats(usageResult.value);
        setSources((prev) => ({
          ...prev,
          traffic: settledState(trafficResult),
          assets: settledState(countsResult),
          agents: settledState(agentsResult),
          mcp: settledState(mcpResult),
          skills: settledState(skillsResult),
          tools: settledState(toolsResult),
          profiles: settledState(profilesResult),
          usage: settledState(usageResult),
        }));
      } finally {
        loading = false;
      }
    };
    void load();
    const stopPolling = setVisibleInterval(load, 15000);
    return () => {
      alive = false;
      stopPolling();
    };
  }, [reloadToken]);

  // ── derived ───────────────────────────────────────────────────────────────

  const tasksByStatus = React.useMemo(() => {
    const m: Record<string, number> = {};
    for (const t of tasks) m[t.status] = (m[t.status] ?? 0) + 1;
    return m;
  }, [tasks]);

  const findingsBySev = React.useMemo(() => {
    const m = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const f of findings) {
      if (f.severity in m) m[f.severity as keyof typeof m]++;
    }
    return m;
  }, [findings]);

  const sortedTasks = React.useMemo(
    () =>
      [...tasks]
        .sort((a, b) => (b.last_activity_unix ?? b.created_unix ?? 0) - (a.last_activity_unix ?? a.created_unix ?? 0))
        .slice(0, 5),
    [tasks],
  );

  const recentFindings = React.useMemo(
    () => [...findings].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)).slice(0, 8),
    [findings],
  );

  const recentActivity = React.useMemo(
    () =>
      [...activity]
        .filter((a) => a.kind !== "usage")
        .sort((a, b) => b.seq - a.seq)
        .slice(0, 6),
    [activity],
  );

  const totalAssets = React.useMemo(() => Object.values(assetCounts).reduce((a, b) => a + b, 0), [assetCounts]);

  // asset type breakdown
  const assetByType = React.useMemo(() => {
    return Object.entries(assetCounts)
      .filter(([, n]) => n > 0)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8);
  }, [assetCounts]);

  const assetMax = assetByType[0]?.[1] ?? 1;

  // traffic status code breakdown
  const trafficByCodes = React.useMemo(() => {
    const m: Record<number, number> = {};
    for (const e of traffic) {
      const bucket = Math.floor(e.status / 100) * 100;
      m[bucket] = (m[bucket] ?? 0) + 1;
    }
    return Object.entries(m)
      .sort(([a], [b]) => Number(a) - Number(b))
      .map(([code, n]) => ({ code: Number(code), n }));
  }, [traffic]);

  const trafficMax = Math.max(...trafficByCodes.map((x) => x.n), 1);
  const recentTraffic = [...traffic].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts)).slice(0, 5);

  // system
  const activeProfile = llmProfiles.find((p) => p.is_default);
  const enabledTools = tools.filter((t) => t.enabled);
  const pendingCount = pending.length;

  // ── load-state views ──────────────────────────────────────────────────────

  // Combine the states of the sources a panel reads: any failure wins, then any
  // still-loading source, otherwise the panel is ready.
  const sectionState = React.useCallback(
    (...keys: SourceKey[]): LoadState => {
      let state: LoadState = "ready";
      for (const key of keys) {
        if (sources[key] === "error") return "error";
        if (sources[key] === "loading") state = "loading";
      }
      return state;
    },
    [sources],
  );

  // Panels keep last-good data; only a panel with nothing to show reflects the
  // loading/error state. This is what stops a dead backend from rendering as a
  // fresh, empty install.
  const tasksView = panelState(sectionState("tasks"), tasks.length > 0);
  const findingsView = panelState(sectionState("findings"), findings.length > 0);
  const activityView = panelState(sectionState("activity"), activity.length > 0);
  const trafficView = panelState(sectionState("traffic"), traffic.length > 0);
  const assetsView = panelState(sectionState("assets"), totalAssets > 0);
  const usageView = panelState(
    sectionState("tokens", "conversations", "usage", "profiles"),
    usageStats !== null || tokens !== null || convTokens.length > 0 || llmProfiles.length > 0,
  );
  const systemView = panelState(
    sectionState("stats", "settings", "pending", "agents", "mcp", "skills", "tools"),
    stats !== null || settings !== null,
  );
  const failedSections = SECTION_GROUPS.filter(({ keys }) => sectionState(...keys) === "error").map(({ label }) =>
    t(label),
  );
  const hasStaleData =
    tasks.length > 0 ||
    findings.length > 0 ||
    activity.length > 0 ||
    traffic.length > 0 ||
    totalAssets > 0 ||
    stats !== null ||
    settings !== null;

  // ── token stats per LLM profile ──────────────────────────────────────────
  // tasks whose llm_profile_id is null/undefined used the active default profile
  const defaultProfileId = activeProfile ? Number(activeProfile.id) : null;

  // Data source toggle: old = activity (task.tokens + conversations), new = the llm_usage metering ledger.
  const [tokenVersion, setTokenVersion] = React.useState<"old" | "new">("old");
  // selected profile tab: "all" = all; number = specific profile id
  const [tokenTab, setTokenTab] = React.useState<number | null | "all">("all");
  // day range for the daily bar chart
  const [tokenDays, setTokenDays] = React.useState<7 | 30 | 90 | 180 | 365>(30);

  // profile name → id, mapping llm_usage profile_name to the existing profile tabs.
  const profileIdByName = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const p of llmProfiles) m.set(p.name, Number(p.id));
    return m;
  }, [llmProfiles]);

  type Bucket = { input: number; output: number; cacheRead: number; cacheWrite: number; taskCount: number };

  // Old: bucketed by profile (task.tokens from activity + conversation usage).
  const tokenByProfileOld = React.useMemo<Map<number | null, Bucket>>(() => {
    const m = new Map<number | null, Bucket>();
    const fold = (key: number | null, inp: number, out: number, cr: number, cw: number, addTask: boolean) => {
      const prev = m.get(key) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, taskCount: 0 };
      m.set(key, {
        input: prev.input + inp,
        output: prev.output + out,
        cacheRead: prev.cacheRead + cr,
        cacheWrite: prev.cacheWrite + cw,
        taskCount: prev.taskCount + (addTask ? 1 : 0),
      });
    };
    for (const t of tasks) {
      fold(
        t.llm_profile_id ?? defaultProfileId,
        t.tokens?.input_tokens ?? 0,
        t.tokens?.output_tokens ?? 0,
        t.tokens?.cache_read_tokens ?? 0,
        t.tokens?.cache_write_tokens ?? 0,
        true,
      );
    }
    for (const c of convTokens) {
      fold(
        c.llm_profile_id ?? defaultProfileId,
        c.input_tokens,
        c.output_tokens,
        c.cache_read_tokens,
        c.cache_write_tokens,
        false,
      );
    }
    return m;
  }, [tasks, convTokens, defaultProfileId]);

  // New: bucketed by profile (from the llm_usage global aggregate, exact per call).
  const tokenByProfileNew = React.useMemo<Map<number | null, Bucket>>(() => {
    const m = new Map<number | null, Bucket>();
    for (const p of usageStats?.by_profile ?? []) {
      // No matching profile (renamed/deleted/empty name) → falls into the default bucket, still counted in "All".
      const key = profileIdByName.get(p.profile_name) ?? defaultProfileId;
      const prev = m.get(key) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, taskCount: 0 };
      m.set(key, {
        input: prev.input + p.input_tokens,
        output: prev.output + p.output_tokens,
        cacheRead: prev.cacheRead + p.cache_read_tokens,
        cacheWrite: prev.cacheWrite + p.cache_write_tokens,
        taskCount: prev.taskCount + p.tasks,
      });
    }
    return m;
  }, [usageStats, profileIdByName, defaultProfileId]);

  const tokenByProfile = tokenVersion === "new" ? tokenByProfileNew : tokenByProfileOld;

  const displayedTokens = React.useMemo(() => {
    if (tokenTab === "all") {
      let input = 0,
        output = 0,
        cacheRead = 0,
        cacheWrite = 0,
        taskCount = 0;
      for (const v of tokenByProfile.values()) {
        input += v.input;
        output += v.output;
        cacheRead += v.cacheRead;
        cacheWrite += v.cacheWrite;
        taskCount += v.taskCount;
      }
      return { input, output, cacheRead, cacheWrite, taskCount };
    }
    const v = tokenByProfile.get(tokenTab as number | null);
    return v
      ? { input: v.input, output: v.output, cacheRead: v.cacheRead, cacheWrite: v.cacheWrite, taskCount: v.taskCount }
      : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, taskCount: 0 };
  }, [tokenTab, tokenByProfile]);

  // Old daily: buckets each task/conversation's total by its creation date (approximate, not real daily spend).
  const dailyTokenDataOld = React.useMemo(() => {
    const now = new Date();
    now.setDate(now.getDate() - tokenDays);
    const cutoff = now.toISOString().slice(0, 10);
    const m = new Map<string, { input: number; output: number; cacheRead: number }>();
    const fold = (date: string, inp: number, out: number, cr: number) => {
      if (date < cutoff) return;
      const prev = m.get(date) ?? { input: 0, output: 0, cacheRead: 0 };
      m.set(date, { input: prev.input + inp, output: prev.output + out, cacheRead: prev.cacheRead + cr });
    };
    for (const t of tasks) {
      if (tokenTab !== "all" && (t.llm_profile_id ?? defaultProfileId) !== tokenTab) continue;
      fold(
        t.created_at.slice(0, 10),
        t.tokens?.input_tokens ?? 0,
        t.tokens?.output_tokens ?? 0,
        t.tokens?.cache_read_tokens ?? 0,
      );
    }
    for (const c of convTokens) {
      if (tokenTab !== "all" && (c.llm_profile_id ?? defaultProfileId) !== tokenTab) continue;
      fold(c.created_at.slice(0, 10), c.input_tokens, c.output_tokens, c.cache_read_tokens);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date: date.slice(5), ...v }));
  }, [tasks, convTokens, tokenDays, tokenTab, defaultProfileId]);

  // New daily: real daily spend from llm_usage (ts is the actual call time).
  const dailyTokenDataNew = React.useMemo(() => {
    const now = new Date();
    now.setDate(now.getDate() - tokenDays);
    const cutoff = now.toISOString().slice(0, 10);
    const m = new Map<string, { input: number; output: number; cacheRead: number }>();
    for (const d of usageStats?.daily ?? []) {
      if (d.date < cutoff) continue;
      if (tokenTab !== "all" && (profileIdByName.get(d.profile_name) ?? defaultProfileId) !== tokenTab) continue;
      const prev = m.get(d.date) ?? { input: 0, output: 0, cacheRead: 0 };
      m.set(d.date, {
        input: prev.input + d.input_tokens,
        output: prev.output + d.output_tokens,
        cacheRead: prev.cacheRead + d.cache_read_tokens,
      });
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, v]) => ({ date: date.slice(5), ...v }));
  }, [usageStats, tokenDays, tokenTab, profileIdByName, defaultProfileId]);

  const dailyTokenData = tokenVersion === "new" ? dailyTokenDataNew : dailyTokenDataOld;

  // activity kind label
  function kindLabel(a: Activity): string {
    if (a.kind === "tool_use") return a.tool ?? t("tool_use");
    if (a.kind === "tool_result") return t("tool_result");
    return t(a.kind);
  }

  function workerColor(w: string): string {
    if (w === "planner") return "text-chart-5";
    if (w === "mainagent") return "text-chart-2";
    return "text-chart-1";
  }

  function workerBg(w: string): string {
    if (w === "planner") return "bg-chart-5/10 text-chart-5 border-chart-5/25";
    if (w === "mainagent") return "bg-chart-2/10 text-chart-2 border-chart-2/25";
    return "bg-chart-1/10 text-chart-1 border-chart-1/25";
  }

  // ── render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-1 flex-col gap-4 pb-6">
      {/* ── Header ── */}
      <div>
        <div>
          <h1 className="text-lg font-semibold tracking-tight">{t("Overview")}</h1>
          <p className="text-xs text-muted-foreground">{t("System-wide status · live refresh")}</p>
        </div>
      </div>

      {/* ── Error banner: one failing source is visible, never silent ── */}
      {failedSections.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5"
        >
          <div className="flex min-w-0 items-start gap-2">
            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="text-small font-medium text-text-1">{t("Some dashboard data could not be loaded")}</p>
              <p className="text-small text-text-2">
                {t("Could not load: {sections}", { sections: failedSections.join(", ") })}
                {hasStaleData && <> · {t("Showing the last data received.")}</>}
              </p>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={retryAll}>
            <RefreshCwIcon /> {t("Retry")}
          </Button>
        </div>
      )}

      {/* ── Row 1: stat strip — five cells sharing one instrument, 1px hairlines ── */}
      <Card className="gap-0 overflow-hidden p-0">
        <div className="grid grid-cols-2 gap-px bg-line-hairline sm:grid-cols-3 lg:grid-cols-5">
          {/* Active tasks */}
          <div className="flex min-w-0 flex-col gap-1 bg-panel px-(--cell-x) py-(--cell-y)">
            <div className="flex items-center gap-1.5 text-micro uppercase text-text-3">
              <TargetIcon aria-hidden="true" className="size-3" /> {t("Active tasks")}
            </div>
            <div className="flex items-baseline gap-1.5">
              {tasksView === "loading" ? (
                <Skeleton className="h-6 w-12" />
              ) : tasksView === "error" ? (
                <span className="text-h3 font-semibold text-text-3">—</span>
              ) : (
                <span className="text-h3 font-semibold text-text-1 tabular-nums">{tasksByStatus.running ?? 0}</span>
              )}
              <span className="text-caption text-text-3">/ {tasksView === "ready" ? tasks.length : "—"}</span>
            </div>
            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-caption">
              {(tasksByStatus.running ?? 0) > 0 && (
                <span className="text-run-running-ink">{t("Exploring {count}", { count: tasksByStatus.running })}</span>
              )}
              {(tasksByStatus.paused ?? 0) > 0 && (
                <span className="text-run-paused-ink">{t("Paused {count}", { count: tasksByStatus.paused })}</span>
              )}
              {(tasksByStatus.done ?? 0) > 0 && (
                <span className="text-run-done-ink">{t("Completed {count}", { count: tasksByStatus.done })}</span>
              )}
              {tasks.length === 0 && tasksView === "ready" && <span className="text-text-3">{t("No tasks")}</span>}
              {tasksView !== "ready" && <span className="text-text-3">—</span>}
            </div>
          </div>

          {/* Confirmed findings */}
          <div className="flex min-w-0 flex-col gap-1 bg-panel px-(--cell-x) py-(--cell-y)">
            <div className="flex items-center gap-1.5 text-micro uppercase text-text-3">
              <BugIcon aria-hidden="true" className="size-3" /> {t("Confirmed findings")}
            </div>
            {findingsView === "loading" ? (
              <Skeleton className="h-6 w-12" />
            ) : findingsView === "error" ? (
              <span className="text-h3 font-semibold text-text-3">—</span>
            ) : (
              <div className="text-h3 font-semibold text-text-1 tabular-nums">{findings.length}</div>
            )}
            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-caption">
              {findingsView === "ready" ? (
                <>
                  <span className="text-sev-critical-ink">
                    {t("Critical {count}", { count: findingsBySev.critical })}
                  </span>
                  <span className="text-sev-high-ink">{t("High {count}", { count: findingsBySev.high })}</span>
                  <span className="text-sev-medium-ink">{t("Medium {count}", { count: findingsBySev.medium })}</span>
                  <span className="text-sev-low-ink">{t("Low {count}", { count: findingsBySev.low })}</span>
                </>
              ) : (
                <span className="text-text-3">—</span>
              )}
            </div>
          </div>

          {/* Asset nodes */}
          <div className="flex min-w-0 flex-col gap-1 bg-panel px-(--cell-x) py-(--cell-y)">
            <div className="flex items-center gap-1.5 text-micro uppercase text-text-3">
              <NetworkIcon aria-hidden="true" className="size-3" /> {t("Asset nodes")}
            </div>
            {assetsView === "loading" ? (
              <Skeleton className="h-6 w-12" />
            ) : assetsView === "error" ? (
              <span className="text-h3 font-semibold text-text-3">—</span>
            ) : (
              <div className="text-h3 font-semibold text-text-1 tabular-nums">{totalAssets}</div>
            )}
            <div className="text-caption text-text-3">{t("Shared across tasks")}</div>
          </div>

          {/* Traffic exchanges */}
          <div className="flex min-w-0 flex-col gap-1 bg-panel px-(--cell-x) py-(--cell-y)">
            <div className="flex items-center gap-1.5 text-micro uppercase text-text-3">
              <ActivityIcon aria-hidden="true" className="size-3" /> {t("Traffic exchanges")}
            </div>
            {trafficView === "loading" ? (
              <Skeleton className="h-6 w-12" />
            ) : trafficView === "error" ? (
              <span className="text-h3 font-semibold text-text-3">—</span>
            ) : (
              <div className="text-h3 font-semibold text-text-1 tabular-nums">{traffic.length}</div>
            )}
            <div className="flex items-center gap-1.5 text-caption text-text-3">
              {settings ? (
                settings.traffic_capture ? (
                  <>
                    <LiveDot />
                    <span>{t("Recording")}</span>
                  </>
                ) : (
                  <Link href="/system/settings" className="text-sev-medium-ink hover:underline">
                    {t("Capture is off · required for provable findings")}
                  </Link>
                )
              ) : systemView === "error" ? (
                <span className="text-text-3">—</span>
              ) : (
                <Skeleton className="h-3 w-28" />
              )}
            </div>
          </div>

          {/* LLM usage */}
          <div className="flex min-w-0 flex-col gap-1 bg-panel px-(--cell-x) py-(--cell-y)">
            <div className="flex items-center gap-1.5 text-micro uppercase text-text-3">
              <ZapIcon aria-hidden="true" className="size-3" /> {t("Token usage")}
            </div>
            <div className="text-h3 font-semibold text-text-1 tabular-nums">
              {usageView === "loading" ? (
                <Skeleton className="h-6 w-14" />
              ) : usageView === "error" ? (
                <span className="text-text-3">—</span>
              ) : (
                fmtTokens(displayedTokens.input + displayedTokens.output) || "—"
              )}
            </div>
            <div className="text-caption text-text-3">
              {usageView === "ready"
                ? t("In {input} (incl. cache {cache}) · Out {output}", {
                    input: fmtTokens(displayedTokens.input),
                    cache: fmtTokens(displayedTokens.cacheRead),
                    output: fmtTokens(displayedTokens.output),
                  })
                : "—"}
            </div>
          </div>
        </div>
      </Card>

      {/* ── Row 2: LLM token usage ── */}
      <Card className="p-4">
        {/* Header */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <ZapIcon className="size-3.5 text-muted-foreground" />
            {t("LLM token usage")}
            {/* Data source toggle: old = activity stats (includes historical tasks), new = the llm_usage metering ledger (more accurate, only covers data since it was enabled) */}
            <div className="ml-1 flex gap-0.5 rounded-md border bg-muted/30 p-0.5">
              {(
                [
                  { v: "old", label: t("Old") },
                  { v: "new", label: t("New") },
                ] as const
              ).map(({ v, label }) => (
                <button
                  type="button"
                  key={v}
                  onClick={() => setTokenVersion(v)}
                  title={
                    v === "new"
                      ? t(
                          "New: from the llm_usage metering ledger, exact per call and including aborted runs; only covers data since it was enabled",
                        )
                      : t(
                          "Old: from activity stats (includes historical tasks); aborted runs are not counted and it cannot break down by model",
                        )
                  }
                  className={cn(
                    "rounded px-2 py-0.5 text-[9px] font-medium transition-colors",
                    tokenVersion === v
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[10px] font-normal text-muted-foreground">
              {tokenVersion === "new" ? "llm_usage" : "activity"}
            </span>
          </div>
          {/* Profile tabs */}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setTokenTab("all")}
              className={cn(
                "rounded-md px-2.5 py-1 text-[10px] font-medium transition-colors",
                tokenTab === "all"
                  ? "bg-foreground text-background"
                  : "bg-muted/30 text-muted-foreground hover:text-foreground",
              )}
            >
              {t("All")}
            </button>
            {llmProfiles.map((p) => {
              const key = Number(p.id);
              const hasData = tokenByProfile.has(key) || (p.is_default && tokenByProfile.has(defaultProfileId));
              const resolvedKey = tokenByProfile.has(key) ? key : p.is_default ? defaultProfileId : key;
              return (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => setTokenTab(resolvedKey)}
                  className={cn(
                    "flex items-center gap-1 rounded-md px-2.5 py-1 text-[10px] font-medium transition-colors",
                    tokenTab === resolvedKey
                      ? "bg-foreground text-background"
                      : "bg-muted/30 text-muted-foreground hover:text-foreground",
                    !hasData && "opacity-40",
                  )}
                >
                  {p.name}
                  {p.is_default && (
                    <span
                      className={cn(
                        "rounded px-1 py-0 text-[8px]",
                        tokenTab === resolvedKey ? "bg-canvas/20 text-canvas" : "bg-run-done/20 text-run-done-ink",
                      )}
                    >
                      {t("Default")}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Body: metrics left + bar chart right */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[220px_1fr]">
          {/* Left: key metrics */}
          <div className="flex flex-col gap-4">
            {/* Total */}
            <div>
              <div className="text-[10px] text-muted-foreground">{t("Total (input+output)")}</div>
              <div className="mt-0.5 text-3xl font-bold tabular-nums tracking-tight">
                {usageView === "ready" ? fmtTokens(displayedTokens.input + displayedTokens.output) || "—" : "—"}
              </div>
              <div className="mt-0.5 text-[10px] text-text-2">
                {usageView === "ready" ? t("{count} tasks", { count: displayedTokens.taskCount }) : "—"}
              </div>
            </div>

            {/* Per-type bars */}
            <div className="space-y-3">
              {(() => {
                // input already includes cache; split into three non-overlapping segments: uncached input + cache hits + output = total.
                const total = displayedTokens.input + displayedTokens.output;
                return [
                  {
                    label: t("Input (uncached)"),
                    value: displayedTokens.input - displayedTokens.cacheRead,
                    barColor: dailyTrendConfig.input.color!,
                    text: "text-chart-2",
                  },
                  {
                    label: t("Cache hits"),
                    value: displayedTokens.cacheRead,
                    barColor: dailyTrendConfig.cacheRead.color!,
                    text: "text-chart-3",
                  },
                  {
                    label: t("Output"),
                    value: displayedTokens.output,
                    barColor: dailyTrendConfig.output.color!,
                    text: "text-chart-5",
                  },
                ].map(({ label, value, barColor, text }) => {
                  const pct = total > 0 ? (value / total) * 100 : 0;
                  return (
                    <div key={label}>
                      <div className="mb-1 flex items-center justify-between text-[10px]">
                        <span className="text-muted-foreground">{label}</span>
                        <span className={cn("font-mono font-semibold tabular-nums", text)}>{fmtTokens(value)}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, background: barColor }}
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Cache hit rate */}
            {(() => {
              // input already includes cache → hit rate = cache hits / total input.
              const denominator = displayedTokens.input;
              const hitPct = denominator > 0 ? Math.round((displayedTokens.cacheRead / denominator) * 100) : 0;
              return (
                <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2 text-[10px]">
                  <span className="text-muted-foreground">{t("Cache hit rate")}</span>
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      hitPct > 50 ? "text-run-done-ink" : "text-sev-medium-ink",
                    )}
                  >
                    {hitPct}%
                  </span>
                </div>
              );
            })()}
          </div>

          {/* Right: daily bar chart */}
          <div className="flex min-h-0 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex gap-3 text-[9px] text-muted-foreground">
                {(["input", "output", "cacheRead"] as const).map((k) => (
                  <span key={k} className="flex items-center gap-1">
                    <span
                      className="inline-block size-2 rounded-sm"
                      style={{ background: dailyTrendConfig[k].color }}
                    />
                    {dailyTrendConfig[k].label}
                  </span>
                ))}
              </div>
              <div className="flex gap-0.5 rounded-md border bg-muted/30 p-0.5">
                {(
                  [
                    { days: 7, label: t("7d") },
                    { days: 30, label: t("30d") },
                    { days: 90, label: t("3mo") },
                    { days: 180, label: t("6mo") },
                    { days: 365, label: t("1y") },
                  ] as const
                ).map(({ days, label }) => (
                  <button
                    type="button"
                    key={days}
                    onClick={() => setTokenDays(days)}
                    className={cn(
                      "rounded px-2.5 py-0.5 text-[9px] font-medium transition-colors",
                      tokenDays === days
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {dailyTokenData.length === 0 ? (
              <div
                className="flex flex-1 flex-col items-center justify-center rounded-lg border bg-muted/10"
                style={{ minHeight: 180 }}
              >
                <PanelFallback state={usageView} empty={t("No data")} onRetry={retryAll} rows={2} />
              </div>
            ) : (
              <ChartContainer config={dailyTrendConfig} className="h-[200px] w-full">
                <BarChart data={dailyTokenData} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} maxBarSize={40}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10 }}
                    tickMargin={6}
                    interval="preserveStartEnd"
                  />
                  <YAxis
                    tickFormatter={(v) => fmtTokens(Number(v))}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10 }}
                    width={44}
                  />
                  <ChartTooltip
                    cursor={false}
                    content={
                      <ChartTooltipContent
                        indicator="line"
                        formatter={(value, name) => (
                          <div className="flex w-full items-center justify-between gap-4">
                            <span>
                              {(dailyTrendConfig as Record<string, { label: string }>)[String(name)]?.label ??
                                String(name)}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">{fmtTokens(Number(value))}</span>
                          </div>
                        )}
                      />
                    }
                  />
                  <Bar dataKey="input" stackId="1" fill="var(--color-input)" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="output" stackId="1" fill="var(--color-output)" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="cacheRead" stackId="1" fill="var(--color-cacheRead)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            )}
          </div>
        </div>
      </Card>

      {/* ── Row 3: Activity feed | Findings ── */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {/* Activity feed */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <ActivityIcon className="size-3.5 text-muted-foreground" />
              {t("Activity feed")}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground">
                {t("{count} events", { count: activity.filter((a) => a.kind !== "usage").length })}
              </span>
              <Link
                href="/function/tasks"
                className="flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground"
              >
                {t("View tasks")} <ArrowUpRightIcon className="size-3" />
              </Link>
            </div>
          </div>

          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {(["tool_use", "tool_result", "text", "thinking", "result"] as const).map((kind) => {
              const count = activity.filter((a) => a.kind === kind).length;
              if (count === 0) return null;
              return (
                <span key={kind} className="rounded border bg-muted/20 px-1.5 py-0.5 text-[9px] text-muted-foreground">
                  {t(kind)} <strong className="text-foreground/70">{count}</strong>
                </span>
              );
            })}
          </div>

          <div className="divide-y">
            {recentActivity.length === 0 ? (
              <PanelFallback state={activityView} empty={t("No activity records")} onRetry={retryAll} />
            ) : (
              recentActivity.map((a) => (
                <div key={a.seq} className="flex gap-2.5 py-2">
                  <span
                    className={cn(
                      "shrink-0 self-start rounded border px-1.5 py-0.5 font-mono text-[9px]",
                      workerBg(a.worker),
                    )}
                  >
                    {a.worker}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium">{kindLabel(a)}</div>
                    <div className="mt-0.5 truncate text-[10px] text-muted-foreground">{a.summary}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Badge variant="outline" className="px-1.5 py-0 text-[9px] text-muted-foreground">
                      {t(a.kind)}
                    </Badge>
                    <div className="mt-0.5 text-[9px] tabular-nums text-muted-foreground">{fmtRel(a.ts)}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* Findings */}
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <BugIcon className="size-3.5 text-muted-foreground" />
              {t("Findings")}
            </div>
            <Link
              href="/function/findings"
              className="flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground"
            >
              {t("All")} <ArrowUpRightIcon className="size-3" />
            </Link>
          </div>

          <div className="divide-y">
            {recentFindings.length === 0 ? (
              <PanelFallback state={findingsView} empty={t("No findings")} onRetry={retryAll} />
            ) : (
              recentFindings.map((f) => (
                <div key={f.id} className="flex items-start gap-2 py-2">
                  <StatusBadge
                    domain="severity"
                    value={f.severity}
                    className="mt-0.5 shrink-0 px-1.5 py-0 text-[10px]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold">{f.vulnclass}</span>
                      {f.task_description && (
                        <span className="truncate text-[10px] text-muted-foreground">{f.task_description}</span>
                      )}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-muted-foreground">
                      {f.summary}
                    </div>
                  </div>
                  <span className="shrink-0 text-[9px] tabular-nums text-muted-foreground">{fmtRel(f.ts)}</span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* ── Row 4: Task table ── */}
      <Card className="overflow-hidden p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <ClockIcon className="size-3.5 text-muted-foreground" />
            {t("Tasks")}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-text-2">
              {tasksView === "ready" ? t("{count} tasks", { count: tasks.length }) : "—"}
            </span>
            <Link
              href="/function/tasks"
              className="flex items-center gap-0.5 text-[10px] text-muted-foreground hover:text-foreground"
            >
              {t("All")} <ArrowUpRightIcon className="size-3" />
            </Link>
          </div>
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b">
              {["Task", "Status", "Engine", "Goal progress", "In flight", "Last activity"].map((h) => (
                <th
                  key={h}
                  className="px-4 py-2 text-left text-[9px] font-semibold uppercase tracking-widest text-muted-foreground first:pl-4"
                >
                  {t(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedTasks.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-4">
                  <PanelFallback state={tasksView} empty={t("No tasks")} onRetry={retryAll} rows={2} />
                </td>
              </tr>
            ) : (
              sortedTasks.map((t) => {
                const goalsPct = t.goals_total ? Math.round(((t.goals_met ?? 0) / t.goals_total) * 100) : null;
                return (
                  <tr key={t.id} className="border-b last:border-0 transition-colors hover:bg-muted/30">
                    <td className="max-w-xs px-4 py-3">
                      <Link href={`/function/tasks/detail?id=${t.id}`} className="group flex flex-col">
                        <span className="truncate font-medium group-hover:underline">{t.description}</span>
                        <span className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">{t.id}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge domain="task" value={t.status} dot className="px-1.5 py-0 text-[10px]" />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        domain="engine"
                        value={t.engine_mode ?? "idle"}
                        className="px-1.5 py-0 text-[10px]"
                      />
                    </td>
                    <td className="px-4 py-3">
                      {goalsPct !== null ? (
                        <div className="flex items-center gap-2">
                          <Progress value={goalsPct} className="h-1 w-14" />
                          <span className="tabular-nums text-muted-foreground">
                            {t.goals_met ?? 0}/{t.goals_total}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {(t.in_flight ?? 0) > 0 ? (
                        <span className="font-semibold">{t.in_flight}</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 tabular-nums text-muted-foreground">
                      {fmtRel(t.last_activity_unix ?? t.created_unix)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>

      {/* ── Row 5: Asset distribution | Traffic status codes | Interception & pending approvals ── */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {/* Asset distribution */}
        <Card className="p-4">
          <SectionTitle icon={NetworkIcon} sub={t("By type")}>
            {t("Asset distribution")}
          </SectionTitle>

          {assetByType.length === 0 ? (
            <PanelFallback state={assetsView} empty={t("No asset data")} onRetry={retryAll} />
          ) : (
            <div className="flex flex-col gap-2">
              {assetByType.map(([type, count]) => (
                <div key={type} className="flex items-center gap-2 text-xs">
                  <span className="w-8 shrink-0 text-right text-[10px] text-muted-foreground">
                    {ASSET_TYPE_LABELS[type] ?? type}
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn("h-full rounded-full", ASSET_COLORS[type] ?? "bg-text-3")}
                      style={{ width: `${(count / assetMax) * 100}%` }}
                    />
                  </div>
                  <span className="w-4 text-right tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 border-t pt-3 text-[10px] text-text-2">
            {assetsView === "ready" ? t("{count} nodes in total", { count: totalAssets }) : "—"}
          </div>
        </Card>

        {/* Traffic status codes */}
        <Card className="p-4">
          <SectionTitle
            icon={ActivityIcon}
            sub={trafficView === "ready" ? t("{count} requests", { count: traffic.length }) : "—"}
          >
            {t("Traffic status codes")}
          </SectionTitle>

          {/* bar chart */}
          {trafficByCodes.length === 0 ? (
            <PanelFallback state={trafficView} empty={t("No traffic data")} onRetry={retryAll} />
          ) : (
            <>
              <div className="mb-3 flex items-end gap-2" style={{ height: 52 }}>
                {trafficByCodes.map(({ code, n }) => (
                  <div key={code} className="flex flex-1 flex-col items-center gap-1">
                    <span className="text-[9px] tabular-nums text-muted-foreground">{n}</span>
                    <div
                      className={cn("w-full min-h-1 rounded-sm", statusBg(code), "opacity-80")}
                      style={{ height: Math.max(4, (n / trafficMax) * 36) }}
                    />
                    <span className={cn("text-[9px] font-mono", statusColor(code))}>{code}</span>
                  </div>
                ))}
              </div>

              <div className="border-t pt-2.5">
                <div className="mb-1.5 text-[10px] text-muted-foreground">{t("Recent requests")}</div>
                <div className="flex flex-col gap-1.5">
                  {recentTraffic.map((e) => (
                    <div key={e.id} className="flex items-center gap-1.5 text-[10px]">
                      <span
                        className={cn(
                          "shrink-0 rounded border px-1 py-0 font-mono text-[9px]",
                          e.method === "GET"
                            ? "border-run-done/30 bg-run-done/10 text-run-done-ink"
                            : "border-sev-info-edge bg-sev-info-surface text-sev-info-ink",
                        )}
                      >
                        {e.method}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-muted-foreground">
                        {e.host}
                        {e.url.replace(/^https?:\/\/[^/]+/, "").substring(0, 30)}
                      </span>
                      <span className={cn("shrink-0 font-mono text-[9px]", statusColor(e.status))}>{e.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </Card>

        {/* System status & pending approvals */}
        <Card className="p-4">
          <SectionTitle icon={ShieldCheckIcon}>{t("System status")}</SectionTitle>

          {systemView === "ready" ? (
            <>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2">
                  <div className="text-[10px] text-muted-foreground">{t("LLM config")}</div>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      stats?.llm_configured
                        ? "border-run-done/30 bg-run-done/10 text-run-done-ink"
                        : "border-run-failed/30 bg-run-failed/10 text-run-failed-ink",
                    )}
                  >
                    {stats?.llm_configured ? t("Configured") : t("Not configured")}
                  </Badge>
                </div>

                <div className="rounded-lg border bg-muted/20 px-3 py-2">
                  <div className="flex items-center justify-between">
                    <div className="text-[10px] text-muted-foreground">{t("Traffic capture")}</div>
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[10px]",
                        settings?.traffic_capture
                          ? "border-chart-5/30 bg-chart-5/10 text-chart-5"
                          : "border-sev-medium-edge bg-sev-medium-surface text-sev-medium-ink",
                      )}
                    >
                      {settings?.traffic_capture ? t("On") : t("Off")}
                    </Badge>
                  </div>
                  {settings && !settings.traffic_capture && (
                    <p className="mt-1.5 text-[10px] leading-relaxed text-sev-medium-ink">
                      {t(
                        "Traffic capture is off: findings stay recorded, but captured HTTP traffic is required for provable findings.",
                      )}{" "}
                      <Link href="/system/settings" className="underline">
                        {t("Enable in settings")}
                      </Link>
                    </p>
                  )}
                </div>

                {activeProfile && (
                  <div className="flex items-center justify-between rounded-lg border bg-muted/20 px-3 py-2">
                    <div className="text-[10px] text-muted-foreground">{t("Active model")}</div>
                    <span className="font-mono text-[10px]">{activeProfile.model}</span>
                  </div>
                )}
              </div>

              {/* pending approvals */}
              {pendingCount > 0 && (
                <div className="mt-3">
                  <div className="mb-1.5 text-caption font-medium text-sev-medium-ink">
                    {t("Pending approvals ({count})", { count: pendingCount })}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {pending.slice(0, 3).map((p) => (
                      <Link
                        key={p.id}
                        href="/system/intercept/approvals"
                        className="flex items-center justify-between rounded-lg border border-sev-medium-edge bg-sev-medium-surface px-2.5 py-2 hover:bg-sev-medium-surface/70"
                      >
                        <div className="min-w-0">
                          <div className="text-[10px] font-medium">{p.tool_name}</div>
                          <div className="text-[9px] text-muted-foreground">{p.agent_name}</div>
                        </div>
                        <ArrowUpRightIcon className="size-3 shrink-0 text-sev-medium-ink" />
                      </Link>
                    ))}
                    {pendingCount > 3 && (
                      <Link
                        href="/system/intercept/approvals"
                        className="text-center text-[10px] text-muted-foreground hover:text-foreground"
                      >
                        {t("{count} more…", { count: pendingCount - 3 })}
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {pendingCount === 0 && sources.pending === "ready" && (
                <div className="mt-3 rounded-lg border bg-muted/10 px-3 py-3 text-center text-[10px] text-muted-foreground">
                  <ShieldCheckIcon aria-hidden="true" className="mx-auto mb-1 size-4 text-run-done/60" />
                  {t("No pending interception approvals")}
                </div>
              )}

              {pendingCount === 0 && sources.pending === "error" && (
                <div className="mt-3 rounded-lg border bg-muted/10 px-3 py-3 text-center text-[10px] text-text-3">
                  {t("Could not load")}
                </div>
              )}
            </>
          ) : (
            <PanelFallback state={systemView} empty={t("No data")} onRetry={retryAll} />
          )}
        </Card>
      </div>
    </div>
  );
}
