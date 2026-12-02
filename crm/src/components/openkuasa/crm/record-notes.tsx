// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/crm/record-notes.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use shared P4a notes types and co-locate date formatting.

'use client';

import { useEffect, useState } from 'react';
import type { RecordNote, CrmNotesLoader } from '@/lib/openkuasa/crm/types';

/**
 * A deal's or contact's notes, newest first. A body is shown as plain text
 * with its line breaks kept: never as markup. Nothing is drawn without notes.
 */
export function RecordNotes({ notes }: { notes: RecordNote[] }) {
  if (notes.length === 0) return null;

  return (
    <section aria-label="Notes" className="mt-4 space-y-2 border-t pt-4">
      <h3 className="text-sm font-medium">Notes</h3>
      <ul className="space-y-2">
        {notes.map((note) => (
          <li key={note.id} className="bg-muted/30 rounded-md border px-3 py-2">
            <p className="text-muted-foreground flex flex-wrap items-center gap-2 text-xs">
              <time dateTime={note.createdAt}>
                {formatDay(klDay(new Date(note.createdAt)))}
              </time>
              {note.fromAgent ? (
                <span className="bg-muted text-muted-foreground rounded-full px-1.5 py-px text-[0.7rem] font-medium">
                  from the agent
                </span>
              ) : null}
            </p>
            <p className="mt-1 text-sm break-words whitespace-pre-wrap">
              {note.body}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Loads a record's notes when its pop-up opens and shows them. While they load,
 * and when they cannot be loaded, nothing is shown.
 */
export function LoadedRecordNotes({
  recordId,
  load,
}: {
  recordId: string;
  /** Hands back the record's notes, or null when they cannot be had. */
  load: CrmNotesLoader;
}) {
  const [loaded, setLoaded] = useState<{
    id: string;
    notes: RecordNote[];
  } | null>(null);

  useEffect(() => {
    let current = true;
    load(recordId)
      .then((notes) => {
        if (current && notes) setLoaded({ id: recordId, notes });
      })
      .catch(() => {
        // No notes section; the pop-up still works.
      });
    return () => {
      current = false;
    };
  }, [recordId, load]);

  return loaded?.id === recordId ? <RecordNotes notes={loaded.notes} /> : null;
}

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/deal-stats.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: co-locate only the unchanged Kuala Lumpur date helpers.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Asia/Kuala_Lumpur is UTC+8 all year; it has no daylight saving. */
const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

/** The calendar day in Kuala Lumpur, counted in days since 1 Jan 1970. */
function klDayNumber(date: Date) {
  return Math.floor((date.getTime() + KL_OFFSET_MS) / DAY_MS);
}

function dayNumberToIso(day: number) {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** The calendar day in Kuala Lumpur, as `YYYY-MM-DD`. */
export function klDay(date: Date): string {
  return dayNumberToIso(klDayNumber(date));
}

/** `YYYY-MM-DD` as people read it: '12 Oct 2026'. Pass `year: false` for '12 Oct'. */
export function formatDay(
  day: string,
  { year = true }: { year?: boolean } = {}
): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${day}T00:00:00.000Z`));
}
