"use client";

import { useEffect } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";

// `/` is a client-side redirect. With `output: "export"` there is no server, so
// calling redirect() in a server component only ever produced a prerendered
// Next error shell (__next_error__). This page renders a real loading state and
// navigates from the client instead.
const TARGET = "/function/tasks";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace(TARGET);
  }, [router]);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas px-6">
      <div role="status" aria-live="polite" className="flex w-full max-w-sm flex-col items-center gap-3 text-center">
        <Spinner aria-hidden="true" role={undefined} className="size-5 text-text-3 motion-reduce:animate-none" />
        <p className="text-small text-text-2">{t("Loading tasks…")}</p>
        {/* Fallback for a stalled client navigation (and for client JS being unavailable): the target is a real, crawlable link. */}
        <Link href={TARGET} className="text-small text-text-3 underline-offset-4 hover:text-text-1 hover:underline">
          {t("View tasks")}
        </Link>
      </div>
    </main>
  );
}
