"use client";

import { StatusBadge } from "@/components/status-badge";
import { toneClasses } from "@/lib/status";
import type { FindingStats, Severity } from "@/lib/types";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";

// The severity ladder in reading order. The counts come from the whole-table
// aggregate, so this row is exact regardless of pagination.
const LEDGER_SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

function LedgerTag({ tone, label, value }: { tone: "green" | "slate"; label: string; value?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className={cn(
          "inline-flex h-(--chip-h) items-center rounded-sm border px-1.5 text-micro whitespace-nowrap",
          toneClasses[tone],
        )}
      >
        {label}
      </span>
      <span className="text-body-compact tabular-nums text-text-1">{value ?? "—"}</span>
    </span>
  );
}

function QueueStat({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <span>{label}</span>
      <span className="tabular-nums text-text-2">{value}</span>
    </span>
  );
}

// SeverityLedger replaces the eight equal stat cards with one instrument row: the
// whole-table total, the C/H/M/L ladder, and the verification split. The severity
// ladder is exact (aggregate); the verification split is counted from the loaded
// rows and says so, because the stats endpoint does not aggregate verification.
export function SeverityLedger({
  stats,
  verified,
  unverified,
  rows,
}: {
  stats: FindingStats;
  verified: number;
  unverified: number;
  /** Rows currently loaded for the active view; 0 means the verification split is unknown. */
  rows: number;
}) {
  const verificationKnown = rows > 0;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-line-hairline bg-panel px-(--cell-x) py-2">
      <span className="flex items-baseline gap-2">
        <span className="text-micro uppercase text-text-3">{t("Total findings")}</span>
        <span className="text-h4 text-text-1 tabular-nums">{stats.total}</span>
      </span>

      <span aria-hidden="true" className="h-5 w-px bg-line-hairline" />

      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {LEDGER_SEVERITIES.map((level) => (
          <span key={level} className="inline-flex items-center gap-1.5">
            <StatusBadge domain="severity" value={level} dot />
            <span className="text-body-compact text-text-1 tabular-nums">{stats[level]}</span>
          </span>
        ))}
      </span>

      <span aria-hidden="true" className="h-5 w-px bg-line-hairline" />

      <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <LedgerTag tone="green" label={t("Verified")} value={verificationKnown ? verified : undefined} />
        <LedgerTag tone="slate" label={t("Unverified")} value={verificationKnown ? unverified : undefined} />
        <span className="text-caption text-text-3">{t("On this page")}</span>
      </span>

      <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-text-3">
        <QueueStat label={t("Pending")} value={stats.pending} />
        <QueueStat label={t("Submitted")} value={stats.submitted} />
        <QueueStat label={t("Accepted")} value={stats.accepted} />
      </span>
    </div>
  );
}
