// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/finance/movement-rate-fields.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain the account label helper; omit FX inputs and rate lookup.

/** How an account picker names an account: its name, its bank, and its currency when it is not ringgit. */
export function accountLabel(account: { name: string; bank_name: string | null; currency: string }): string {
  return `${account.name}${account.bank_name ? ` · ${account.bank_name}` : ''}${account.currency === 'MYR' ? '' : ` · ${account.currency}`}`;
}
