// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/screen/table-filter.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the scoped preview UI and CRM finance contracts.

import { TableCell, TableRow } from '@/components/openkuasa/ui/table';

/**
 * Rows whose `text` contains the query (case-insensitive) and whose fields
 * equal every selected value. A selection of 'all' matches any row.
 */
export function filterRows<T>(
  rows: T[],
  query: string,
  text: (row: T) => string,
  selected: { [K in keyof T]?: string } = {},
) {
  const q = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      text(row).toLowerCase().includes(q) &&
      Object.entries(selected).every(
        ([key, value]) => value === 'all' || String(row[key as keyof T]) === value,
      ),
  );
}

export function NoMatchesRow({ colSpan }: { colSpan: number }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">
        No matches. Try a different search or filter.
      </TableCell>
    </TableRow>
  );
}
