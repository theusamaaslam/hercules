"use client";

import * as React from "react";

import { statusTone } from "@/components/http-code-block";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { SortableHead } from "@/components/ui/sortable-head";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { intlLocale, t } from "@/i18n";
import type { SortDirection } from "@/lib/sort-preference";
import type { TrafficExchange } from "@/lib/types";
import { cn } from "@/lib/utils";

import { fmtBytes, pathOfUrl } from "./http-message";

// Server-sortable columns. The list is sent to the backend verbatim as `sort`,
// which whitelists these same names, so keep them in sync with traffic.Page.
export const SORT_FIELDS = ["ts", "status", "resp_len"] as const;
export type SortField = (typeof SORT_FIELDS)[number];

function fmtClock(ts: string): string {
  return new Date(ts).toLocaleTimeString(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export type ExchangeListProps = {
  exchanges: TrafficExchange[];
  loading: boolean;
  selectedId: string | null;
  sort: { field: SortField; direction: SortDirection };
  selectedFlows: Set<string>;
  onSelect: (id: string) => void;
  onSort: (field: SortField) => void;
  onToggleFlow: (id: string, checked: boolean) => void;
  onTogglePage: (checked: boolean) => void;
};

export function ExchangeList({
  exchanges,
  loading,
  selectedId,
  sort,
  selectedFlows,
  onSelect,
  onSort,
  onToggleFlow,
  onTogglePage,
}: ExchangeListProps) {
  // Consecutive exchanges sharing a host collapse under one sticky band, so the
  // host is printed when it changes rather than on every row.
  const groups = React.useMemo(() => {
    const result: { host: string; items: TrafficExchange[] }[] = [];
    for (const exchange of exchanges) {
      const last = result[result.length - 1];
      if (last && last.host === exchange.host) last.items.push(exchange);
      else result.push({ host: exchange.host, items: [exchange] });
    }
    return result;
  }, [exchanges]);

  const pageChecked = exchanges.length > 0 && exchanges.every((exchange) => selectedFlows.has(exchange.id));

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden border-line-hairline py-0">
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full caption-bottom text-body">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox
                  aria-label={t("Select this page's traffic")}
                  checked={pageChecked}
                  onCheckedChange={(value) => onTogglePage(value === true)}
                />
              </TableHead>
              <SortableHead
                field="ts"
                label={t("Time")}
                activeField={sort.field}
                direction={sort.direction}
                onSort={onSort}
                className="w-24"
              />
              <TableHead className="w-16">{t("Method")}</TableHead>
              <TableHead>{t("Path")}</TableHead>
              <SortableHead
                field="status"
                label={t("Status")}
                activeField={sort.field}
                direction={sort.direction}
                onSort={onSort}
                align="right"
                className="w-20 text-right"
              />
              <SortableHead
                field="resp_len"
                label={t("Size")}
                activeField={sort.field}
                direction={sort.direction}
                onSort={onSort}
                align="right"
                className="w-20 text-right"
              />
            </TableRow>
          </TableHeader>

          {exchanges.length === 0 ? (
            <TableBody>
              <TableRow>
                <TableCell colSpan={6} className="py-12 text-center text-small text-text-2">
                  {loading ? t("Loading…") : t("No matching traffic.")}
                </TableCell>
              </TableRow>
            </TableBody>
          ) : (
            groups.map((group) => (
              <TableBody key={group.host}>
                <tr>
                  <th
                    scope="colgroup"
                    colSpan={6}
                    style={{ top: "var(--head-h)" }}
                    className="sticky z-10 border-b border-line-hairline bg-well px-(--cell-x) py-1 text-left font-normal"
                  >
                    <span className="flex items-center gap-2">
                      <span className="truncate text-evidence text-text-2" title={group.host}>
                        {group.host}
                      </span>
                      <span className="ml-auto shrink-0 text-caption text-text-3 tabular-nums">
                        {group.items.length}
                      </span>
                    </span>
                  </th>
                </tr>
                {group.items.map((exchange) => (
                  <TableRow
                    key={exchange.id}
                    tabIndex={0}
                    aria-selected={selectedId === exchange.id}
                    data-state={selectedId === exchange.id ? "selected" : undefined}
                    onClick={() => onSelect(exchange.id)}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      onSelect(exchange.id);
                    }}
                    className="cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={t("Select traffic {id}", { id: exchange.id })}
                        checked={selectedFlows.has(exchange.id)}
                        onClick={(event) => event.stopPropagation()}
                        onCheckedChange={(value) => onToggleFlow(exchange.id, value === true)}
                      />
                    </TableCell>
                    <TableCell
                      className="text-evidence text-text-3"
                      title={new Date(exchange.ts).toLocaleString(intlLocale)}
                    >
                      {fmtClock(exchange.ts)}
                    </TableCell>
                    <TableCell className="text-evidence font-semibold text-primary">{exchange.method}</TableCell>
                    <TableCell className="max-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 truncate text-evidence text-text-1" title={exchange.url}>
                          {pathOfUrl(exchange.url)}
                        </span>
                        {exchange.rewritten ? (
                          <Badge
                            variant="outline"
                            className="shrink-0 border-sev-medium-edge bg-sev-medium-surface px-1.5 py-0 text-micro font-medium text-sev-medium-ink"
                          >
                            {t("Rewritten")}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <span className={cn("text-evidence font-semibold", statusTone(exchange.status))}>
                        {exchange.status}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-evidence text-text-3">{fmtBytes(exchange.resp_len)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            ))
          )}
        </table>
      </div>
    </Card>
  );
}
