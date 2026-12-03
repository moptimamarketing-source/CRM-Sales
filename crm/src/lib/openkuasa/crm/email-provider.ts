// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/lib/crm/email-provider.ts at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: adds dryRunProvider and pilotEmailProvider (no email leaves the server unless OK_EMAIL_DRY_RUN=0).
/**
 * The one place that talks to the email provider (Resend). Everything else
 * hands it finished messages and gets back, per message, whether the provider
 * took it. Never logs a key, an address or a message.
 */
import 'server-only';

const RESEND_API = 'https://api.resend.com';
/** How many messages the provider takes in one call. */
export const PROVIDER_BATCH_SIZE = 100;
const SEND_TIMEOUT_MS = 20_000;
const CHECK_TIMEOUT_MS = 8_000;

/** One finished message. */
export type OutgoingEmail = {
  /** `Name <address>`. */
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
};

export type SendResult =
  | { ok: true; providerId: string | null }
  /** A short, plain reason. Never the provider's raw reply. */
  | { ok: false; error: string };

export type EmailProvider = {
  /**
   * Sends up to `PROVIDER_BATCH_SIZE` messages in one call and answers for
   * each, in order. `idempotencyKey` makes a repeat of the same call (after a
   * timeout, say) a no-op at the provider instead of a second send.
   */
  sendBatch(apiKey: string, emails: OutgoingEmail[], idempotencyKey: string): Promise<SendResult[]>;
};

/** What the provider said, reduced to something safe to store and show. */
function reason(status: number, name?: unknown): string {
  // The same key with different content, or while its first use is still running.
  if (status === 409 && name === 'invalid_idempotent_request') {
    return 'Something these emails are made of changed since the first attempt, so this cannot be retried safely.';
  }
  if (status === 409) return 'The provider is still working on the first attempt. Try again in a few minutes.';
  if (status === 401 || status === 403) return 'The email key was refused. Check it in the email settings.';
  if (status === 422 || status === 400) {
    return 'The provider refused the message. Check that the sender address is on a verified domain.';
  }
  if (status === 429) return 'The provider’s sending limit was reached. Try again later.';
  if (status >= 500) return 'The email provider had a problem. Try again later.';
  return 'The email provider did not take the message.';
}

export const resendProvider: EmailProvider = {
  async sendBatch(apiKey, emails, idempotencyKey) {
    const failAll = (error: string): SendResult[] => emails.map(() => ({ ok: false, error }));
    if (emails.length === 0) return [];
    if (emails.length > PROVIDER_BATCH_SIZE) return failAll('Too many messages in one call.');
    try {
      const response = await fetch(`${RESEND_API}/emails/batch`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify(emails),
        cache: 'no-store',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!response.ok) {
        const problem = (await response.json().catch(() => null)) as { name?: unknown } | null;
        return failAll(reason(response.status, problem?.name));
      }
      // { data: [{ id }, …] }, one per message, in order.
      const body = (await response.json().catch(() => null)) as { data?: { id?: unknown }[] } | null;
      const ids = Array.isArray(body?.data) ? body.data : [];
      // An answer for fewer messages than were sent is not an answer for the rest.
      return emails.map((_, index): SendResult => {
        if (index >= ids.length) return { ok: false, error: 'The provider did not confirm this message.' };
        const id = ids[index]?.id;
        return { ok: true, providerId: typeof id === 'string' ? id.slice(0, 100) : null };
      });
    } catch {
      // A timeout or a dropped connection: the provider may or may not have taken them.
      return failAll('The email provider could not be reached. Some messages may have gone; check before sending again.');
    }
  },
};

/**
 * Asks Resend whether the key is real. A key restricted to sending is real
 * but may not list domains; Resend says so by name, and that counts as valid.
 * Never logs the key.
 */
export async function checkResendKey(apiKey: string): Promise<'valid' | 'invalid' | 'unreachable'> {
  try {
    const response = await fetch(`${RESEND_API}/domains`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
    });
    if (response.ok) return 'valid';
    if (response.status === 401 || response.status === 403) {
      const body = (await response.json().catch(() => null)) as { name?: unknown } | null;
      return body?.name === 'restricted_api_key' ? 'valid' : 'invalid';
    }
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
}

/**
 * PTMO pilot: records instead of sending. Every message is answered as taken,
 * with a `dry-run-…` id, and nothing leaves this server. Used unless
 * OK_EMAIL_DRY_RUN is exactly '0' (see the original pilot plan (not included in this copy)).
 */
export const dryRunProvider: EmailProvider = {
  async sendBatch(_apiKey, emails, idempotencyKey) {
    return emails.map((_, index) => ({ ok: true as const, providerId: `dry-run-${idempotencyKey}-${index}`.slice(0, 100) }));
  },
};

export function isEmailDryRun(env: Record<string, string | undefined> = process.env): boolean {
  return env.OK_EMAIL_DRY_RUN !== '0';
}

/** The provider the pilot uses: the dry run, unless real sending was switched on. */
export function pilotEmailProvider(env: Record<string, string | undefined> = process.env): EmailProvider {
  return isEmailDryRun(env) ? dryRunProvider : resendProvider;
}
