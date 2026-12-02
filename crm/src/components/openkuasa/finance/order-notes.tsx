// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/order-notes.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the scoped preview UI and CRM finance contracts.

/**
 * Advice about the purchase orders behind the bills being paid, one sentence each, shown as a status and never
 * as a refusal. The container is always drawn, so a reader announces a note when it appears.
 */
export function OrderNotes({ notes }: { notes: string[] }) {
  return (
    <div role="status" className="space-y-1">
      {notes.map((note) => (
        <p key={note} className="text-xs text-amber-600">
          {note}
        </p>
      ))}
    </div>
  );
}
