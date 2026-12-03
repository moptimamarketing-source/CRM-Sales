// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/ui/live-dot.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: isolate UI imports within the preview.

import { cn } from '@/lib/utils';

/**
 * Small status indicator. When `active`, the dot emits a soft pulsing ring
 * (respects prefers-reduced-motion via Tailwind's animate-ping defaults being
 * disabled by the browser setting). Use for "live"/"active" statuses across
 * agents, campaigns, appointments, etc.
 */
export function LiveDot({
  active = true,
  className,
}: {
  active?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn('relative flex size-2 shrink-0', className)}
      aria-hidden
    >
      {active ? (
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500/60 motion-reduce:animate-none" />
      ) : null}
      <span
        className={cn(
          'relative inline-flex size-2 rounded-full',
          active ? 'bg-emerald-500' : 'bg-muted-foreground/40'
        )}
      />
    </span>
  );
}
