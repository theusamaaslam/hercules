"use client";

import * as React from "react";

import { CheckIcon, CopyIcon, DownloadIcon, Loader2Icon, WrapTextIcon } from "lucide-react";
import { toast } from "sonner";

import { HighlightedBody, HttpCodeBlock, detectBodyFormat } from "@/components/http-code-block";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { cn, copyText } from "@/lib/utils";
import { t } from "@/i18n";

import {
  type HttpHeader,
  type ParsedHttpMessage,
  downloadBytes,
  hexPreview,
  looksBinary,
  prettyJson,
  utf8Length,
} from "./http-message";

function HeaderRow({ header }: { header: HttpHeader }) {
  const [copied, setCopied] = React.useState(false);

  const copy = async () => {
    const ok = await copyText(`${header.name}: ${header.value}`);
    if (!ok) {
      toast.error(t("Copy failed; use Ctrl/Cmd+A then copy"));
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="group grid h-(--row-h) grid-cols-[minmax(7rem,30%)_minmax(0,1fr)_auto] items-center gap-2 px-(--cell-x) transition-colors duration-(--duration-1) hover:bg-hover">
      <span className="truncate text-evidence text-text-2" title={header.name}>
        {header.name}
      </span>
      <span className="truncate text-evidence text-text-1" title={header.value}>
        {header.value}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={copied ? t("Header copied") : t("Copy header")}
            className={cn("opacity-0 group-hover:opacity-100 focus-visible:opacity-100", copied && "opacity-100")}
            onClick={() => void copy()}
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="left">{copied ? t("Copied") : t("Copy header")}</TooltipContent>
      </Tooltip>
    </div>
  );
}

type BodyPanelProps = {
  message: ParsedHttpMessage;
  contentType: string;
  downloadName: string;
};

function BodyPanel({ message, contentType, downloadName }: BodyPanelProps) {
  const [tab, setTab] = React.useState<"json" | "raw" | "preview">("raw");
  const [wrapLines, setWrapLines] = React.useState(true);
  const [full, setFull] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const binary = looksBinary(message.body);

  const json = prettyJson(message.body);
  const markup = contentType.toLowerCase().includes("html") || message.body.trimStart().startsWith("<");

  // A different message starts on the tab that fits its body.
  React.useEffect(() => {
    let next: "json" | "raw" | "preview" = "raw";
    if (markup) next = "preview";
    else if (json) next = "json";
    setTab(next);
    setFull(null);
  }, [markup, json]);

  const body = full ?? message.body;
  const loadedBytes = utf8Length(body);

  const loadFull = async () => {
    if (!message.blobHash) return;
    setLoading(true);
    try {
      const bytes = await api.trafficBlob(message.blobHash);
      setFull(new TextDecoder().decode(bytes));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const download = async () => {
    if (!message.blobHash) {
      downloadBytes(new TextEncoder().encode(body), downloadName);
      return;
    }
    setLoading(true);
    try {
      downloadBytes(await api.trafficBlob(message.blobHash), downloadName);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const bodyClass = cn(
    "min-h-24 overflow-auto px-(--cell-x) py-3 text-evidence text-text-1 [tab-size:4]",
    wrapLines ? "break-words whitespace-pre-wrap" : "whitespace-pre",
  );

  return (
    <Tabs value={tab} onValueChange={(value) => setTab(value as "json" | "raw" | "preview")} className="gap-0">
      <div className="flex flex-wrap items-center gap-2 border-y border-line-hairline bg-well/40 px-(--cell-x) py-1.5">
        <TabsList className="h-7">
          <TabsTrigger value="json" disabled={json === null}>
            {t("JSON")}
          </TabsTrigger>
          <TabsTrigger value="raw">{t("Raw")}</TabsTrigger>
          <TabsTrigger value="preview" disabled={!markup}>
            {t("Preview")}
          </TabsTrigger>
        </TabsList>
        <span className="text-caption text-text-3 tabular-nums">
          {t("{size} bytes", { size: loadedBytes.toLocaleString() })}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={wrapLines ? t("Disable word wrap") : t("Enable word wrap")}
                aria-pressed={wrapLines}
                onClick={() => setWrapLines((current) => !current)}
              >
                <WrapTextIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{wrapLines ? t("Disable word wrap") : t("Enable word wrap")}</TooltipContent>
          </Tooltip>
          <Button type="button" variant="outline" size="xs" disabled={loading} onClick={() => void download()}>
            {loading ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
            {t("Download body")}
          </Button>
        </div>
      </div>

      {message.truncated ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-line-hairline bg-sev-medium-surface/40 px-(--cell-x) py-1.5 text-small text-sev-medium-ink">
          <span>
            {t("Preview only: {loaded} of {total} bytes", {
              loaded: loadedBytes.toLocaleString(),
              total: (message.totalBytes ?? 0).toLocaleString(),
            })}
          </span>
          {message.blobHash && full === null ? (
            <Button type="button" variant="outline" size="xs" disabled={loading} onClick={() => void loadFull()}>
              {loading && <Loader2Icon className="animate-spin" />}
              {t("Load full body")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {binary ? (
        <div className="px-(--cell-x) py-2">
          <p className="mb-1.5 text-small text-text-2">{t("The body is binary; showing a hex preview.")}</p>
          <pre className={cn(bodyClass, "max-h-64 rounded-md border border-line-hairline bg-panel")}>
            {hexPreview(new TextEncoder().encode(body))}
          </pre>
        </div>
      ) : (
        <>
          <TabsContent value="json" className="mt-0 min-h-0 overflow-auto">
            {json ? (
              <pre className={bodyClass}>
                <HighlightedBody body={json} format="json" />
              </pre>
            ) : (
              <p className="px-(--cell-x) py-3 text-small text-text-2">{t("This body is not valid JSON.")}</p>
            )}
          </TabsContent>
          <TabsContent value="raw" className="mt-0 min-h-0 overflow-auto">
            <pre className={bodyClass}>
              <HighlightedBody body={body} format={detectBodyFormat(body)} />
            </pre>
          </TabsContent>
          <TabsContent value="preview" className="mt-0 min-h-0 overflow-auto">
            {markup ? (
              <iframe
                title={t("Body preview")}
                sandbox=""
                srcDoc={body}
                className="h-72 w-full border-0 bg-panel"
                referrerPolicy="no-referrer"
              />
            ) : (
              <p className="px-(--cell-x) py-3 text-small text-text-2">{t("No rendered preview for this body.")}</p>
            )}
          </TabsContent>
        </>
      )}
    </Tabs>
  );
}

export function HttpMessageView({
  message,
  raw,
  contentType,
  downloadName,
}: {
  message: ParsedHttpMessage;
  raw: string;
  contentType: string;
  downloadName: string;
}) {
  const [showRaw, setShowRaw] = React.useState(false);
  const [copiedAll, setCopiedAll] = React.useState(false);
  const headerCount = message.headers.length;

  const copyHeaders = async () => {
    const ok = await copyText(message.headers.map((header) => `${header.name}: ${header.value}`).join("\n"));
    if (!ok) {
      toast.error(t("Copy failed; use Ctrl/Cmd+A then copy"));
      return;
    }
    setCopiedAll(true);
    window.setTimeout(() => setCopiedAll(false), 1400);
  };

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-(--cell-x) py-2">
        <span className="text-micro uppercase tracking-[0.07em] text-text-3">
          {t("{count} headers", { count: headerCount })}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => void copyHeaders()}
            disabled={headerCount === 0}
          >
            {copiedAll ? <CheckIcon /> : <CopyIcon />}
            {t("Copy headers")}
          </Button>
          <Button
            type="button"
            variant={showRaw ? "secondary" : "outline"}
            size="xs"
            aria-pressed={showRaw}
            onClick={() => setShowRaw((current) => !current)}
          >
            {t("Raw")}
          </Button>
        </div>
      </div>

      {showRaw ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <HttpCodeBlock raw={raw} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="border-t border-line-hairline">
            {headerCount === 0 ? (
              <p className="px-(--cell-x) py-3 text-small text-text-3">{t("No headers recorded.")}</p>
            ) : (
              message.headers.map((header, index) => <HeaderRow key={`${header.name}-${index}`} header={header} />)
            )}
          </div>
          <BodyPanel message={message} contentType={contentType} downloadName={downloadName} />
        </div>
      )}
    </div>
  );
}
