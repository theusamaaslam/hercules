"use client";

import * as React from "react";

import { CheckIcon, CopyIcon, Loader2Icon, RotateCcwIcon, XIcon } from "lucide-react";
import { toast } from "sonner";

import { statusTone } from "@/components/http-code-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { intlLocale, t } from "@/i18n";
import type { TrafficDetail, TrafficExchange } from "@/lib/types";
import { cn, copyText } from "@/lib/utils";

import { fmtBytes, headerValue, messageStatus, parseHttpMessage, requestWithHost } from "./http-message";
import { HttpMessageView } from "./http-message-view";
import { ReplayPanel } from "./replay-panel";
import { StreamMessagesPanel } from "./stream-messages";

export type ExchangeMeta = {
  id: string;
  host: string;
  method: string;
  url: string;
  status: number;
  size: number;
  ts: string;
  rewritten: boolean;
  contentType: string;
};

function fmtTimestamp(ts: string): string {
  if (!ts) return "";
  return new Date(ts).toLocaleString(intlLocale, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ExchangeDetail({
  meta,
  detail,
  loading,
  tab,
  onTabChange,
  methods,
  onRecorded,
  onClose,
}: {
  meta: ExchangeMeta;
  detail: TrafficDetail | null;
  loading: boolean;
  tab: string;
  onTabChange: (tab: string) => void;
  methods: string[];
  onRecorded: () => void;
  onClose: () => void;
}) {
  const [copied, setCopied] = React.useState(false);
  const streamKind = detail?.stream_kind === "websocket" || detail?.stream_kind === "sse" ? detail.stream_kind : null;
  const hasStream = streamKind !== null;

  const request = React.useMemo(
    () => requestWithHost(detail?.req ?? "", meta.host, meta.url),
    [detail?.req, meta.host, meta.url],
  );
  const parsedRequest = React.useMemo(() => parseHttpMessage(request), [request]);
  const parsedResponse = React.useMemo(() => parseHttpMessage(detail?.resp ?? ""), [detail?.resp]);

  // The exchange row is the canonical identity; a deep link straight to `?id=`
  // may not be on the current page, so the parsed message fills in the gaps.
  const exchange: TrafficExchange = React.useMemo(
    () => ({
      id: meta.id,
      ts: meta.ts,
      host: meta.host,
      method: meta.method || parsedRequest.startLine.split(" ")[0] || "GET",
      url: meta.url || parsedRequest.startLine.split(" ")[1] || "",
      status: meta.status || (messageStatus(parsedResponse.startLine) ?? 0),
      content_type: meta.contentType,
      resp_len: meta.size || parsedResponse.body.length,
      rewritten: meta.rewritten,
    }),
    [meta, parsedRequest.startLine, parsedResponse.startLine, parsedResponse.body.length],
  );

  const size = meta.size || parsedResponse.body.length;

  const copyMessage = async () => {
    const value = tab === "response" ? (detail?.resp ?? "") : request;
    const ok = await copyText(value);
    if (!ok) {
      toast.error(t("Copy failed; use Ctrl/Cmd+A then copy"));
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  const startReplay = () => {
    if (hasStream) return;
    onTabChange("replay");
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      {/* Sticky bar: identity and the two actions that apply to the whole message. */}
      <div className="shrink-0 border-b border-line-hairline bg-panel">
        <div className="flex flex-wrap items-center gap-2 px-(--cell-x) py-2">
          <Badge className="shrink-0 text-evidence font-semibold">{exchange.method}</Badge>
          <Badge
            variant="secondary"
            className={cn("shrink-0 text-evidence font-semibold tabular-nums", statusTone(exchange.status))}
          >
            {exchange.status}
          </Badge>
          <span className="min-w-0 flex-1 truncate text-evidence text-text-1" title={exchange.url}>
            {exchange.url || t("(no URL)")}
          </span>
          <span className="shrink-0 text-evidence text-text-3 tabular-nums">{fmtBytes(size)}</span>
          {meta.rewritten ? (
            <Badge
              variant="outline"
              className="shrink-0 border-sev-medium-edge bg-sev-medium-surface text-micro font-medium text-sev-medium-ink"
            >
              {t("Rewritten")}
            </Badge>
          ) : null}
          <div className="flex shrink-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={copied ? t("Message copied") : t("Copy message")}
                  onClick={() => void copyMessage()}
                >
                  {copied ? <CheckIcon /> : <CopyIcon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{copied ? t("Copied") : t("Copy message")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label={t("Replay")}
                    disabled={hasStream}
                    onClick={startReplay}
                  >
                    <RotateCcwIcon />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {hasStream ? t("stream replay is not supported") : t("Replay")}
              </TooltipContent>
            </Tooltip>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Clear selection")}
              onClick={onClose}
            >
              <XIcon />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-(--cell-x) pb-2 text-caption text-text-3">
          <span className="truncate text-evidence" title={exchange.host}>
            {exchange.host}
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{fmtTimestamp(exchange.ts)}</span>
          {detail?.stream_count ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{t("{count} messages", { count: detail.stream_count })}</span>
            </>
          ) : null}
        </div>
      </div>

      <Tabs value={tab} onValueChange={onTabChange} className="min-h-0 flex-1 gap-0">
        <div className="shrink-0 px-(--cell-x) pt-3">
          <TabsList className={cn("grid w-full", hasStream ? "grid-cols-4" : "grid-cols-3")}>
            <TabsTrigger value="request">{t("Request")}</TabsTrigger>
            <TabsTrigger value="response">{t("Response")}</TabsTrigger>
            {hasStream ? (
              <TabsTrigger value="stream">
                {t("Stream")}
                {(detail?.stream_count ?? 0) > 0 ? (
                  <span className="text-text-3 text-caption tabular-nums">{detail?.stream_count}</span>
                ) : null}
              </TabsTrigger>
            ) : null}
            {hasStream ? (
              <span title={t("stream replay is not supported")} className="flex">
                <TabsTrigger value="replay" disabled>
                  {t("Replay")}
                </TabsTrigger>
              </span>
            ) : (
              <TabsTrigger value="replay">{t("Replay")}</TabsTrigger>
            )}
          </TabsList>
        </div>

        <TabsContent value="request" className="mt-0 min-h-0 flex-1 overflow-auto">
          {loading ? (
            <Loading />
          ) : (
            <HttpMessageView
              message={parsedRequest}
              raw={request}
              contentType={headerValue(parsedRequest.headers, "content-type") || meta.contentType}
              downloadName={`request-${meta.id}.http`}
            />
          )}
        </TabsContent>
        <TabsContent value="response" className="mt-0 min-h-0 flex-1 overflow-auto">
          {loading ? (
            <Loading />
          ) : (
            <HttpMessageView
              message={parsedResponse}
              raw={detail?.resp ?? ""}
              contentType={headerValue(parsedResponse.headers, "content-type") || meta.contentType}
              downloadName={`response-${meta.id}.http`}
            />
          )}
        </TabsContent>
        {streamKind ? (
          <TabsContent value="stream" className="mt-0 min-h-0 flex-1 overflow-auto">
            <StreamMessagesPanel exchangeId={meta.id} kind={streamKind} />
          </TabsContent>
        ) : null}
        {!hasStream ? (
          // Kept mounted so edits survive a look at another tab.
          <TabsContent
            value="replay"
            forceMount
            className="mt-0 min-h-0 flex-1 overflow-auto data-[state=inactive]:hidden"
          >
            {loading || !detail ? (
              <Loading label={t("Loading…")} />
            ) : (
              <ReplayPanel
                exchange={exchange}
                raw={request}
                methods={methods}
                onRecorded={onRecorded}
              />
            )}
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

function Loading({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-5 text-small text-text-2">
      <Loader2Icon className="size-3.5 animate-spin" />
      {label ?? t("Loading messages…")}
    </div>
  );
}
