"use client";

import { type ReactNode, useEffect, useState } from "react";

import { usePathname } from "next/navigation";

import { X } from "lucide-react";

import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useCurrentUser } from "@/hooks/use-current-user";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { getLocalStorageValue, setLocalStorageValue } from "@/lib/local-storage.client";
import { cn } from "@/lib/utils";

import { AccountSwitcher } from "./sidebar/account-switcher";
import { LayoutControls } from "./sidebar/layout-controls";
import { SearchDialog } from "./sidebar/search-dialog";
import { ThemeSwitcher } from "./sidebar/theme-switcher";

// Task detail pages stay as-is: they bring their own header/Tabs and padding, so no extra global header or padding is stacked here.
function isFullBleed(pathname: string) {
  const p = (() => {
    try {
      return decodeURIComponent(pathname);
    } catch {
      return pathname;
    }
  })();
  // Static export enables trailingSlash, so the list page's own pathname is "/function/tasks/",
  // strip the trailing slash before the prefix test, or the list page would be mistaken for a detail page and lose the global header.
  const normalized = p.replace(/\/+$/, "");
  return normalized.startsWith("/function/tasks/");
}

const RELEASES_URL = "https://github.com/theusamaaslam/hercules/releases";
const UPDATE_DISMISSED_KEY = "hercules-update-dismissed";

export function MainContent({ children }: { children: ReactNode }) {
  const currentUser = useCurrentUser();
  const pathname = usePathname();
  const [version, setVersion] = useState("");
  // Only set when the backend has the opt-in update check on (HERCULES_UPDATE_CHECK) and found a newer release.
  const [latest, setLatest] = useState("");
  // Set when the server started with agent isolation degraded (server/isolation.go): the self-test failure.
  const [degraded, setDegraded] = useState<string | null>(null);

  useEffect(() => {
    api
      .health()
      .then((h) => {
        setVersion((h.version ?? "").replace(/^v(?=\d)/, ""));
        const l = h.latest_version ?? "";
        setLatest(l && getLocalStorageValue(UPDATE_DISMISSED_KEY) !== l ? l : "");
        setDegraded(h.isolation?.mode === "degraded" ? (h.isolation.reason ?? "") : null);
      })
      .catch(() => setVersion(""));
  }, []);

  // Not dismissible: it stays as long as the server runs without agent isolation.
  const isolationBanner =
    degraded !== null ? (
      <div
        role="alert"
        title={degraded}
        className="flex shrink-0 items-center justify-center gap-2 border-b border-sev-critical-edge bg-sev-critical-surface px-4 py-1 text-sev-critical-ink text-small"
      >
        {t(
          "Agent isolation is degraded: agent shells, tools and file tools run with the server's identity and may read its keys, config and database credentials.",
        )}
      </div>
    ) : null;

  const updateBanner = latest ? (
    <div className="flex shrink-0 items-center justify-center gap-2 border-b border-line-hairline bg-well px-4 py-1 text-small text-text-2">
      <a
        href={RELEASES_URL}
        target="_blank"
        rel="noreferrer"
        className="underline-offset-2 hover:text-text-1 hover:underline"
      >
        {t("HERCULES {version} is available. See the release notes.", { version: latest })}
      </a>
      <button
        type="button"
        aria-label={t("Dismiss update notice")}
        className="text-text-3 hover:text-text-1"
        onClick={() => {
          setLocalStorageValue(UPDATE_DISMISSED_KEY, latest);
          setLatest("");
        }}
      >
        <X className="size-3.5" />
      </button>
    </div>
  ) : null;

  if (isFullBleed(pathname)) {
    return (
      <>
        {isolationBanner}
        {updateBanner}
        {children}
      </>
    );
  }

  return (
    <>
      {isolationBanner}
      {updateBanner}
      <header
        className={cn(
          // A flat 48px instrument bar: hairline seam, no shadow, no blur. The
          // inherited top radius keeps it flush inside the rounded inset sheet.
          "flex h-12 shrink-0 items-center gap-2 rounded-t-[inherit] border-b border-line-hairline bg-panel transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12",
          "[html[data-navbar-style=sticky]_&]:sticky [html[data-navbar-style=sticky]_&]:top-0 [html[data-navbar-style=sticky]_&]:z-50 [html[data-navbar-style=sticky]_&]:overflow-hidden [html[data-navbar-style=sticky]_&]:rounded-t-[inherit] [html[data-navbar-style=sticky]_&]:bg-panel",
        )}
      >
        <div className="flex w-full items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-1 lg:gap-2">
            <SidebarTrigger className="-ml-1" />
            <Separator
              orientation="vertical"
              className="mx-2 data-[orientation=vertical]:h-4 data-[orientation=vertical]:self-center"
            />
            <SearchDialog />
          </div>
          <div className="flex items-center gap-2">
            {version && (
              <span className="rounded-sm border border-line-hairline bg-well px-1.5 py-0.5 font-medium text-caption text-text-2 tabular-nums">
                {t("Version · {version}", { version })}
              </span>
            )}
            <LayoutControls />
            <ThemeSwitcher />
            <AccountSwitcher users={[currentUser]} />
          </div>
        </div>
      </header>
      <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden p-4 has-data-[content-padding=false]:p-0 md:p-6 md:has-data-[content-padding=false]:p-0">
        {children}
      </div>
    </>
  );
}
