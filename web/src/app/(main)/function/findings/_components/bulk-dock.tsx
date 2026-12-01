"use client";

import { DownloadIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { statusMeta } from "@/lib/status";
import type { FindingReportState, FindingStatus } from "@/lib/types";
import { t } from "@/i18n";

import { FINDING_REPORT_STATES, FINDING_STATUSES, REPORT_STATE_META } from "./findings-table";

// BulkDock holds every bulk action the list had in its toolbar, moved to a fixed
// bottom-centre dock. It is position:fixed and unmounts with the selection, so
// checking a row neither reflows the table nor moves the pagination.
export function BulkDock({
  count,
  busy,
  onClear,
  onStatus,
  onReportState,
  onExport,
}: {
  count: number;
  busy: boolean;
  onClear: () => void;
  onStatus: (next: FindingStatus) => void;
  onReportState: (next: FindingReportState) => void;
  onExport: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-(--cell-x) pb-4">
      <div
        role="region"
        aria-label={t("Bulk actions")}
        className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-line-strong bg-overlay px-3 py-2 shadow-lg"
      >
        <span className="text-micro uppercase text-text-3">{t("Bulk actions")}</span>
        <span
          aria-live="polite"
          className="inline-flex h-(--chip-h) items-center rounded-sm border border-copper/45 bg-copper/10 px-1.5 text-micro text-text-1 tabular-nums"
        >
          {t("{count} selected", { count })}
        </span>

        <Select
          value=""
          onValueChange={(v) => {
            if (v) onStatus(v as FindingStatus);
          }}
          disabled={busy}
        >
          <SelectTrigger size="sm" className="w-40" aria-label={t("Set the status of the selected findings")}>
            <SelectValue placeholder={busy ? t("Updating…") : t("Set status")} />
          </SelectTrigger>
          <SelectContent>
            {FINDING_STATUSES.map((st) => (
              <SelectItem key={st} value={st}>
                {statusMeta("finding", st).label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value=""
          onValueChange={(v) => {
            if (v) onReportState(v as FindingReportState);
          }}
          disabled={busy}
        >
          <SelectTrigger size="sm" className="w-44" aria-label={t("Set the report stage of the selected findings")}>
            <SelectValue placeholder={busy ? t("Updating…") : t("Set report stage")} />
          </SelectTrigger>
          <SelectContent>
            {FINDING_REPORT_STATES.map((st) => (
              <SelectItem key={st} value={st}>
                {REPORT_STATE_META[st].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button size="sm" variant="outline" onClick={onExport} disabled={busy}>
          <DownloadIcon /> {t("Export")}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={onClear}
          aria-label={t("Clear selection")}
          title={t("Clear selection")}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  );
}
