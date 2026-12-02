'use server';

// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/u/[token]/actions.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: reads src/lib/openkuasa/crm/unsubscribe
// (ok_ functions of migration 054); the Supabase-env check is CRM's own.


import { recordUnsubscribe, verifyUnsubscribeToken } from '@/lib/openkuasa/crm/unsubscribe';

export type UnsubscribeState = { done?: true; error?: string } | undefined;

/**
 * Records an opt-out when the visitor presses the button. Runs for anyone, so
 * nothing is trusted but the link itself: its signature says which recipient
 * it was made for, and only this server can make one.
 */
export async function confirmUnsubscribeAction(
  token: string,
  _prev: UnsubscribeState,
  _formData: FormData,
): Promise<UnsubscribeState> {
  void _formData;
  const recipientId = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL) ? verifyUnsubscribeToken(token) : null;
  if (!recipientId) return { error: 'This link is not valid. Use the link in the email you received.' };
  // Only thanked when it was stored. If it was not, they must know to try again.
  if ((await recordUnsubscribe(recipientId)) === 'failed') {
    return { error: 'That did not go through, so you are still subscribed. Please try again in a moment.' };
  }
  return { done: true };
}
