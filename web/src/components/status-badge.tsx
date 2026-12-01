import { type StatusDomain, statusMeta, type Tone, toneClasses, toneDot } from "@/lib/status";
import { cn } from "@/lib/utils";

export function StatusBadge({
  domain,
  value,
  dot = false,
  className,
}: {
  domain: StatusDomain;
  value: string;
  dot?: boolean;
  className?: string;
}) {
  const meta = statusMeta(domain, value);
  return (
    <span
      className={cn(
        // Chip geometry comes from the density tokens so a compact table gets
        // compact chips; text-micro is the 10px/600/0.07em instrument label.
        "inline-flex h-(--chip-h) items-center gap-1.5 rounded-sm border px-1.5 text-micro whitespace-nowrap",
        toneClasses[meta.tone],
        className,
      )}
    >
      {/* Decorative: the label beside it is the accessible signal, so the dot
          must stay out of the accessibility tree. */}
      {dot && <span aria-hidden="true" className={cn("size-1.5 rounded-full", toneDot[meta.tone])} />}
      {meta.label}
    </span>
  );
}

export function ToneDot({ tone }: { tone: Tone }) {
  return <span aria-hidden="true" className={cn("size-2 rounded-full", toneDot[tone])} />;
}
