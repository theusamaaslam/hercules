"use client";

import * as React from "react";

import Link from "next/link";

import {
  ArrowUpRightIcon,
  ChevronRightIcon,
  DatabaseIcon,
  FileTextIcon,
  FlaskConicalIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from "lucide-react";

import { CopyButton } from "@/components/copy-button";
import { Markdown } from "@/components/markdown";
import { StatusBadge } from "@/components/status-badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { statusMeta, type Tone, toneClasses } from "@/lib/status";
import type {
  ActiveFindingRetest,
  Finding,
  FindingReportState,
  FindingStatus,
  Severity,
  VerificationStatus,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { intlLocale, t } from "@/i18n";

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];

export const FINDING_STATUSES: FindingStatus[] = [
  "pending",
  "in_progress",
  "confirmed",
  "resolved",
  "fixed",
  "false_positive",
  "ignored",
  "duplicate",
  "risk_accepted",
];

export const VERIFICATION_STATUSES: VerificationStatus[] = [
  "verified",
  "unverified",
  "blocked",
  "not_assessed",
  "false_positive",
];

export const FINDING_REPORT_STATES: FindingReportState[] = [
  "none",
  "submitted",
  "accepted",
  "rejected",
  "duplicate",
];

export const REPORT_STATE_META: Record<FindingReportState, { label: string; tone: Tone }> = {
  none: { label: t("Not submitted"), tone: "slate" },
  submitted: { label: t("Submitted"), tone: "amber" },
  accepted: { label: t("Accepted"), tone: "green" },
  rejected: { label: t("Rejected"), tone: "red" },
  duplicate: { label: t("Duplicate report"), tone: "neutral" },
};

export function ReportStateBadge({ state, className }: { state?: FindingReportState; className?: string }) {
  const value = state ?? "none";
  const meta = REPORT_STATE_META[value] ?? REPORT_STATE_META.none;
  return (
    <span
      className={cn(
        "inline-flex h-(--chip-h) w-fit items-center whitespace-nowrap rounded-sm border px-1.5 font-medium text-caption",
        toneClasses[meta.tone],
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

// Verification outcome → label/tone, on the same tone tokens StatusBadge uses.
export const VERIFICATION_META: Record<VerificationStatus, { label: string; tone: Tone }> = {
  verified: { label: t("Verified"), tone: "green" },
  unverified: { label: t("Unverified"), tone: "slate" },
  blocked: { label: t("Blocked"), tone: "amber" },
  not_assessed: { label: t("Not assessed"), tone: "red" },
  false_positive: { label: t("False positive"), tone: "neutral" },
};

// VerificationBadge shows the automated verification outcome ("Verified L3" when a
// proof-of-exploitation level is declared). It renders nothing when the finding carries
// no verification status (in-task nodes, payloads from before the column existed).
export function VerificationBadge({
  finding,
  className,
}: {
  finding: Pick<Finding, "verification_status" | "poe_level">;
  className?: string;
}) {
  const meta = finding.verification_status ? VERIFICATION_META[finding.verification_status] : undefined;
  if (!meta) return null;
  const label =
    finding.verification_status === "verified" && finding.poe_level
      ? `${meta.label} L${finding.poe_level}`
      : meta.label;
  return (
    <span
      className={cn(
        "inline-flex h-(--chip-h) w-fit items-center whitespace-nowrap rounded-sm border px-1.5 font-medium text-caption",
        toneClasses[meta.tone],
        className,
      )}
    >
      {label}
    </span>
  );
}

// Severity → the left rail's fill. The anchors are the saturated family; low's
// anchor is achromatic, so its ink is the only visible choice (same rule as toneDot).
const SEVERITY_RAIL: Record<Severity, string> = {
  critical: "bg-sev-critical",
  high: "bg-sev-high",
  medium: "bg-sev-medium",
  low: "bg-sev-low-ink",
};

// EvidenceStrip is the row's proof segment: the traffic-binding count on the brand's
// reserved accent (copper = evidence) plus the verification verdict. A finding with no
// bound traffic is *unproven*: the segment turns hollow (dashed outline, no fill, no
// copper) and carries an explicit Unproven tag, so a zero can never read as "fine".
function EvidenceStrip({ finding }: { finding: Finding }) {
  const count = finding.traffic_count ?? 0;
  const bound = count > 0;
  const verified = finding.verification_status === "verified";
  const trafficLabel = t("Traffic evidence: {count}", { count });
  return (
    <span className="inline-flex shrink-0 items-center gap-1" data-evidence={bound ? "bound" : "unbound"}>
      <span
        title={trafficLabel}
        className={cn(
          "inline-flex h-(--chip-h) items-center gap-1 rounded-sm px-1.5 text-micro tabular-nums whitespace-nowrap",
          bound
            ? "border border-copper/45 bg-copper/10 text-text-1"
            : "border border-dashed border-line-strong text-text-3",
        )}
      >
        {bound ? (
          <DatabaseIcon aria-hidden="true" className="size-3 text-link" />
        ) : (
          // Hollow ring: the visual opposite of the filled evidence dot.
          <span aria-hidden="true" className="size-1.5 rounded-full border border-text-3" />
        )}
        {trafficLabel}
      </span>
      <VerificationBadge finding={finding} className="h-(--chip-h) px-1.5 text-micro" />
      {!bound && !verified && (
        <span className="inline-flex h-(--chip-h) items-center rounded-sm border border-dashed border-line-strong px-1.5 text-micro text-text-3">
          {t("Unproven")}
        </span>
      )}
    </span>
  );
}

export const UNASSIGNED_TASK = "__unassigned__";

// Inline edit buffer: the expanded row's name/category/severity.
export interface FindingEdit {
  name: string;
  vulnclass: string;
  severity: Severity;
}

export type FindingReport = { status: "loading" | "done" | "error"; text: string };

// Exploration node ids are only unique inside a task. Prefer the persisted
// finding id and otherwise namespace the node id by task so editing one group
// cannot update a similarly-named node in another expanded group.
export function findingRowKey(finding: Finding): string {
  if (finding.finding_id) return `finding:${finding.finding_id}`;
  return `node:${finding.task_id ?? UNASSIGNED_TASK}:${finding.id}`;
}

export function isSameFinding(left: Finding, right: Finding): boolean {
  return findingRowKey(left) === findingRowKey(right);
}

export function fmtTime(ts: string) {
  return new Date(ts).toLocaleString(intlLocale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Seven columns: select, severity (rail + label + disclosure), vulnerability (title,
// digest, evidence strip, folded task/time), asset, status, report, actions.
const COLUMN_COUNT = 7;

interface FindingsTableProps {
  items: Finding[];
  selectedIds: Set<string>;
  onToggleSelected: (id: string, checked: boolean) => void;
  onToggleSelectedPage: (ids: string[], checked: boolean) => void;
  /** The expanded row's findingRowKey; null = all collapsed. */
  expandedKey: string | null;
  onToggleRow: (finding: Finding) => void;
  reports: Record<string, FindingReport>;
  edit: FindingEdit | null;
  onEditChange: React.Dispatch<React.SetStateAction<FindingEdit | null>>;
  saving: boolean;
  onSave: (finding: Finding) => void;
  onStatusChange: (finding: Finding, next: FindingStatus) => void;
  onReportStateChange: (finding: Finding, next: FindingReportState) => void;
  onRetest: (finding: Finding) => void;
  activeRetests: Record<string, ActiveFindingRetest>;
  onDeepen: (finding: Finding) => void;
  onDelete: (finding: Finding) => void;
  /** The select-all checkbox's accessibility label; the flat and grouped views word it differently. */
  selectAllLabel?: string;
}

// FindingsTable is the findings list's table body; the flat view and the grouped-by-task view share the same row rendering
// (selection / inline expand / rename & status change / retest / deepen / delete), differing only in the outer container and pagination.
export function FindingsTable({
  items,
  selectedIds,
  onToggleSelected,
  onToggleSelectedPage,
  expandedKey,
  onToggleRow,
  reports,
  edit,
  onEditChange,
  saving,
  onSave,
  onStatusChange,
  onReportStateChange,
  onRetest,
  activeRetests,
  onDeepen,
  onDelete,
  selectAllLabel = t("Select all on this page"),
}: FindingsTableProps) {
  const selectableIds = items.map((finding) => finding.finding_id).filter((id): id is string => Boolean(id));
  const selectedCount = selectableIds.filter((id) => selectedIds.has(id)).length;
  let headerChecked: boolean | "indeterminate" = false;
  if (selectableIds.length > 0 && selectedCount === selectableIds.length) {
    headerChecked = true;
  } else if (selectedCount > 0) {
    headerChecked = "indeterminate";
  }

  return (
    /* Fixed column widths keep expanded content from stretching the table; narrow screens scroll horizontally inside the table only. */
    <Table className="min-w-[64rem] table-fixed">
      <TableHeader>
        <TableRow>
          <TableHead className="w-8">
            <Checkbox
              checked={headerChecked}
              onCheckedChange={(checked) => onToggleSelectedPage(selectableIds, checked === true)}
              aria-label={selectAllLabel}
            />
          </TableHead>
          <TableHead className="w-28">{t("Severity")}</TableHead>
          <TableHead>{t("Vulnerability")}</TableHead>
          <TableHead className="w-36">{t("Asset")}</TableHead>
          <TableHead className="w-28">{t("Status")}</TableHead>
          <TableHead className="w-32">{t("Report")}</TableHead>
          <TableHead className="w-48 text-right">{t("Actions")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((f) => {
          const rowKey = findingRowKey(f);
          const open = expandedKey === rowKey;
          const retest = f.finding_id ? activeRetests[f.finding_id] : undefined;
          const selected = Boolean(f.finding_id && selectedIds.has(f.finding_id));
          const title = f.name || f.vulnclass || t("Uncategorized");
          return (
            <React.Fragment key={rowKey}>
              <TableRow
                className="group cursor-pointer"
                role="button"
                tabIndex={0}
                aria-expanded={open}
                data-state={selected ? "selected" : undefined}
                onClick={() => onToggleRow(f)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
                  event.preventDefault();
                  onToggleRow(f);
                }}
              >
                <TableCell className="relative" onClick={(e) => e.stopPropagation()}>
                  {/* Severity rail: the row's full-height severity signal, 3px wide. */}
                  <span
                    aria-hidden="true"
                    className={cn("absolute inset-y-0 left-0 w-[3px]", SEVERITY_RAIL[f.severity])}
                  />
                  {f.finding_id && (
                    <Checkbox
                      checked={selected}
                      onCheckedChange={(c) => onToggleSelected(f.finding_id as string, c === true)}
                      aria-label={t("Select this vulnerability")}
                    />
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1.5">
                    <ChevronRightIcon
                      aria-hidden="true"
                      className={cn(
                        "size-3.5 shrink-0 text-text-3 transition-transform duration-(--duration-1)",
                        open && "rotate-90",
                      )}
                    />
                    <StatusBadge domain="severity" value={f.severity} dot />
                  </div>
                </TableCell>
                <TableCell className="max-w-md">
                  <div className="flex min-w-0 flex-col gap-1 py-0.5">
                    {/* Line 1: title. */}
                    <div className="flex min-w-0 items-center gap-2">
                      {f.finding_id ? (
                        <Link
                          href={`/function/findings/detail?id=${f.finding_id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="min-w-0 truncate text-body-compact font-medium text-text-1 underline-offset-2 hover:text-link hover:underline"
                          title={t("View finding details")}
                        >
                          {title}
                        </Link>
                      ) : (
                        <span className="min-w-0 truncate text-body-compact font-medium text-text-1">{title}</span>
                      )}
                    </div>
                    {/* Line 2: one-line digest, then the folded task + time metadata. */}
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-small text-text-2" title={f.summary}>
                        {f.summary}
                      </span>
                      <span className="ml-auto flex shrink-0 items-center gap-1.5 text-caption text-text-3">
                        {f.task_id ? (
                          <Link
                            href={`/function/tasks/detail?id=${f.task_id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex max-w-[11rem] min-w-0 items-center gap-0.5 hover:text-link hover:underline"
                            title={f.task_description}
                          >
                            <span className="truncate">{f.task_description}</span>
                            <ArrowUpRightIcon aria-hidden="true" className="size-3 shrink-0" />
                          </Link>
                        ) : (
                          <span title={t("Unlinked / task deleted")}>—</span>
                        )}
                        <span aria-hidden="true" className="size-1 rounded-full bg-line-strong" />
                        <time className="tabular-nums" dateTime={f.ts}>
                          {fmtTime(f.ts)}
                        </time>
                      </span>
                    </div>
                    {/* Line 3: the proof segment — traffic bindings (copper) + verification verdict. */}
                    <div className="flex min-w-0 flex-wrap items-center gap-1">
                      <EvidenceStrip finding={f} />
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  {f.assets && f.assets.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {f.assets.slice(0, 2).map((a) => (
                        <code
                          key={a.id}
                          className="max-w-full truncate rounded-sm border border-line-hairline bg-well px-1.5 py-0.5 text-caption text-text-2"
                          title={`${a.type} · ${a.label}`}
                        >
                          {a.label}
                        </code>
                      ))}
                      {f.assets.length > 2 && (
                        <span className="text-caption text-text-3 tabular-nums">+{f.assets.length - 2}</span>
                      )}
                    </div>
                  ) : (
                    <span className="text-text-3">—</span>
                  )}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  {f.finding_id ? (
                    <Select value={f.status} onValueChange={(v) => onStatusChange(f, v as FindingStatus)}>
                      <SelectTrigger size="sm" className="h-7 w-full border-none px-1 shadow-none focus-visible:ring-0">
                        <StatusBadge domain="finding" value={f.status} dot />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        {FINDING_STATUSES.map((st) => (
                          <SelectItem key={st} value={st}>
                            {statusMeta("finding", st).label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <StatusBadge domain="finding" value={f.status} dot />
                  )}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  {f.finding_id ? (
                    <Select
                      value={f.report_state ?? "none"}
                      onValueChange={(v) => onReportStateChange(f, v as FindingReportState)}
                    >
                      <SelectTrigger size="sm" className="h-7 w-full border-none px-1 shadow-none focus-visible:ring-0">
                        <ReportStateBadge state={f.report_state} />
                      </SelectTrigger>
                      <SelectContent position="popper" align="end">
                        {FINDING_REPORT_STATES.map((st) => (
                          <SelectItem key={st} value={st}>
                            {REPORT_STATE_META[st].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <ReportStateBadge state={f.report_state} />
                  )}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    {retest ? (
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/chat?c=${retest.conversation_id}`} title={t("View the retest in progress")}>
                          <Spinner data-icon="inline-start" />
                          {t("Retesting")}
                        </Link>
                      </Button>
                    ) : null}
                    {!retest && f.finding_id && !f.inherited ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => onRetest(f)}
                        title={t("Retest this vulnerability in a separate conversation")}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        {t("Retest")}
                      </Button>
                    ) : null}
                    {f.finding_id && f.task_id && (
                      <Button size="sm" variant="ghost" onClick={() => onDeepen(f)}>
                        <FlaskConicalIcon data-icon="inline-start" />
                        {t("Deepen")}
                      </Button>
                    )}
                    {f.finding_id && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7 text-text-3 hover:text-destructive"
                            aria-label={t("Delete vulnerability")}
                          >
                            <Trash2Icon className="size-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t("Delete this vulnerability?")}</AlertDialogTitle>
                            <AlertDialogDescription className="[overflow-wrap:anywhere]">
                              {t(
                                '"{name}" will be permanently deleted and removed from the findings list, the task findings tab, and the exploration graph. This action cannot be undone.',
                                { name: f.name || f.vulnclass || f.summary || `#${f.finding_id}` },
                              )}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t("Cancel")}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => onDelete(f)}>{t("Delete")}</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    )}
                  </div>
                </TableCell>
              </TableRow>
              {open && (
                <TableRow className="hover:bg-transparent">
                  {/* The expanded block is the recessed evidence surface (--well); whitespace-normal
                      overrides TableCell's default nowrap so prose and code can wrap instead of
                      stretching the colSpan cell. */}
                  <TableCell colSpan={COLUMN_COUNT} className="border-t border-line-hairline bg-well whitespace-normal">
                    <div className="flex flex-col gap-3 px-1 py-2">
                      {/* Inline edit: name/category/severity, editable and savable (standalone finding rows only). */}
                      {f.finding_id && edit && (
                        <div className="flex flex-wrap items-end gap-3 rounded-sm border border-line-hairline bg-panel px-3 py-2.5">
                          <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                            <Label className="text-caption text-text-3">{t("Vulnerability")}</Label>
                            <Input
                              value={edit.name}
                              onChange={(e) => onEditChange((s) => (s ? { ...s, name: e.target.value } : s))}
                              placeholder={t("Readable title; falls back to category when empty")}
                            />
                          </div>
                          <div className="flex min-w-[10rem] flex-col gap-1">
                            <Label className="text-caption text-text-3">{t("Category")}</Label>
                            <Input
                              value={edit.vulnclass}
                              onChange={(e) => onEditChange((s) => (s ? { ...s, vulnclass: e.target.value } : s))}
                              placeholder={t("e.g. SQL Injection")}
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label className="text-caption text-text-3">{t("Severity")}</Label>
                            <Select
                              value={edit.severity}
                              onValueChange={(v) => onEditChange((s) => (s ? { ...s, severity: v as Severity } : s))}
                            >
                              <SelectTrigger size="sm" className="w-28">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {SEVERITIES.map((sv) => (
                                  <SelectItem key={sv} value={sv}>
                                    {statusMeta("severity", sv).label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          <Button size="sm" disabled={saving} onClick={() => onSave(f)}>
                            {saving ? t("Saving…") : t("Save")}
                          </Button>
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2 text-caption text-text-3">
                        <ShieldAlertIcon aria-hidden="true" className="size-3.5" />
                        <span className="text-micro uppercase">{t("Evidence")}</span>
                        {f.vulnclass && (
                          <span className="flex items-center gap-1">
                            <span aria-hidden="true">·</span>
                            {t("Type:")}
                            <code className="rounded-sm border border-line-hairline bg-panel px-1.5 py-0.5 text-evidence text-text-2">
                              {f.vulnclass}
                            </code>
                          </span>
                        )}
                        {f.param_id && (
                          <code className="rounded-sm border border-line-hairline bg-panel px-1.5 py-0.5 text-evidence text-text-2">
                            {f.param_id}
                          </code>
                        )}
                        {f.assets && f.assets.length > 0 && (
                          <span className="flex flex-wrap items-center gap-1">
                            <span aria-hidden="true">·</span>
                            {t("Assets:")}
                            {f.assets.map((a) => (
                              <code
                                key={a.id}
                                className="rounded-sm border border-line-hairline bg-panel px-1.5 py-0.5 text-evidence text-text-2"
                                title={a.type}
                              >
                                {a.label}
                              </code>
                            ))}
                          </span>
                        )}
                      </div>
                      {/* Raw request/response: the proof itself, on the mono evidence step. */}
                      <pre className="overflow-x-auto rounded-sm border border-line-hairline bg-well px-3 py-2 text-evidence whitespace-pre-wrap text-text-1">
                        {f.evidence}
                      </pre>

                      {/* Detailed report (Markdown): lazily loaded by finding_id on expand, viewable without entering the detail page. */}
                      {f.finding_id && (
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-2 text-caption text-text-3">
                            <span className="flex items-center gap-2">
                              <FileTextIcon aria-hidden="true" className="size-3.5" />
                              {t("Detailed report")}
                            </span>
                            {reports[rowKey]?.status === "done" && reports[rowKey]?.text.trim() && (
                              <CopyButton
                                text={reports[rowKey]?.text}
                                successMessage={t("Detailed report copied")}
                                variant="ghost"
                                className="h-6 px-2 text-caption"
                              />
                            )}
                          </div>
                          {(() => {
                            const rep = reports[rowKey];
                            if (!rep || rep.status === "loading")
                              return <p className="text-caption text-text-3">{t("Loading…")}</p>;
                            if (rep.status === "error")
                              return <p className="text-caption text-text-3">{t("Failed to load the report.")}</p>;
                            if (!rep.text.trim())
                              return <p className="text-caption text-text-3">{t("No detailed report yet.")}</p>;
                            return (
                              // break-words inherits into paragraphs/lists; pre additionally gets
                              // whitespace-pre-wrap so code blocks wrap too — otherwise long code lines/URLs
                              // would stretch the colSpan cell and push the whole table into horizontal scrolling.
                              <div className="min-w-0 break-words rounded-sm border border-line-hairline bg-panel px-3 py-2 [&_pre]:whitespace-pre-wrap">
                                <Markdown text={rep.text} />
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )}
            </React.Fragment>
          );
        })}
        {items.length === 0 && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={COLUMN_COUNT} className="py-12 text-center text-body-compact text-text-2">
              {t("No matching findings.")}
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
