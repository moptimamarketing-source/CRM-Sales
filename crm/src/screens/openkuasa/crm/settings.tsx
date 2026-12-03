// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/settings-view.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use CRM settings, rules and export with scoped UI; omit notifications, connections and unsupported AI/chatbot copy; receive the server export limit as a prop and reject login redirects on export.

'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, Download, FileText, GitBranch, ShieldCheck } from 'lucide-react';
import { ScreenContainer, PageHeader, BentoGrid, BentoCard } from '@/components/openkuasa/bento/bento';
import { Button } from '@/components/openkuasa/ui/button';
import { WorkspaceCard, SettingsRow as StatusRow, plural } from '@/components/openkuasa/settings/workspace-card';
import type { CrmFormAction } from '@/lib/openkuasa/crm/types';
import type { CrmSettings, CrmSettingsOverview } from '@/lib/openkuasa/crm/settings';
import { cn } from '@/lib/utils';
import { useCrmForm } from './crm-form';

type ExportNote = { tone: 'error' | 'info'; text: string } | null;

const EXPORT_FAILED = 'The export did not work. Please try again.';

/** The route's own message for a refused export, or a plain one when it sent none. */
async function exportError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === 'string' && body.error) return body.error;
  } catch {
    // Not JSON: fall back to the plain message.
  }
  return EXPORT_FAILED;
}

/** Saves the file through the browser's own download: a blob, and a link to it that is clicked and removed. */
function saveFile(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.hidden = true;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Safari can cancel the download if the blob is let go of at once.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Fetches the contacts file and saves it, so a refusal (a signed-out session,
 * a member, the database away) shows its message here instead of being saved
 * as a file, and a file cut off at the limit says so.
 */
export function ExportContactsButton({ exportLimit }: { exportLimit: number }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<ExportNote>(null);

  const onExport = async () => {
    setBusy(true);
    setNote(null);
    try {
      // An expired preview session redirects to login; never save that HTML as a CSV.
      const response = await fetch('/preview/openkuasa/settings/export', { cache: 'no-store', redirect: 'error' });
      if (!response.ok) {
        setNote({ tone: 'error', text: await exportError(response) });
        return;
      }
      const name =
        /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'contacts.csv';
      // The blob keeps the file's bytes as sent, byte-order mark and all (text() would drop it).
      saveFile(name, await response.blob());
      setNote(
        response.headers.get('X-Export-Complete') === 'false'
          ? {
              tone: 'info',
              text: `The workspace has more contacts than one file holds. This file has only the first ${exportLimit.toLocaleString('en-MY')}.`,
            }
          : { tone: 'info', text: 'Your file is downloading.' },
      );
    } catch {
      setNote({ tone: 'error', text: EXPORT_FAILED });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant="outline" onClick={onExport} disabled={busy}>
        <Download className="size-4" />
        {busy ? 'Exporting…' : 'Export contacts (CSV)'}
      </Button>
      <p
        aria-live="polite"
        className={cn(
          'text-sm',
          note?.tone === 'error' ? 'text-destructive' : 'text-muted-foreground',
          !note && 'sr-only',
        )}
      >
        {note?.text ?? ''}
      </p>
    </div>
  );
}

const LINK = 'font-medium text-primary underline-offset-4 hover:underline';

function Saved({ pending, error, saved }: { pending: boolean; error: string | null; saved: boolean }) {
  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  return saved && !pending ? <p className="text-sm text-muted-foreground">Saved.</p> : null;
}

function RulesForm({ settings, action }: { settings: CrmSettings; action?: CrmFormAction }) {
  const [saved, setSaved] = useState(false);
  // A missing action means the person can only read: the form is shown, not sent.
  const { onSubmit, pending, error } = useCrmForm(action ?? (async () => undefined), () => setSaved(true));
  const [requireLostReason, setRequireLostReason] = useState(settings.requireLostReason);

  return (
    <form onSubmit={action ? onSubmit : undefined} className="space-y-3">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          name="requireLostReason"
          checked={requireLostReason}
          disabled={!action}
          onChange={(event) => {
            setSaved(false);
            setRequireLostReason(event.target.checked);
          }}
          className="mt-0.5 size-4 accent-primary"
        />
        <span>
          <span className="font-medium">Require a reason when a deal is marked lost</span>
          <span className="block text-xs text-muted-foreground">
            Applies to everyone. Deals already lost are not affected.
          </span>
        </span>
      </label>
      {action ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" disabled={pending}>
            <Check className="size-4" />
            {pending ? 'Saving…' : 'Save'}
          </Button>
          <Saved pending={pending} error={error} saved={saved} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">Only an owner or admin can change this.</p>
      )}
    </form>
  );
}

/** CRM's settings. */
export function CrmSettingsView({
  settings,
  overview,
  saveRules,
  canExport,
  exportLimit,
}: {
  settings: CrmSettings;
  overview: CrmSettingsOverview;
  /** Present only for owners and admins. */
  saveRules?: CrmFormAction;
  canExport: boolean;
  exportLimit: number;
}) {
  const defaultPipeline = overview.pipelines.find((pipeline) => pipeline.isDefault);

  return (
    <ScreenContainer>
      <PageHeader title="Settings" subtitle="CRM's own rules, and where the rest of your workspace is set." />

      <BentoGrid>
        <WorkspaceCard overview={overview} />

        <BentoCard
          title="Deal rules"
          subtitle="Rules everyone in the workspace works to"
          icon={ShieldCheck}
          className="col-span-2 md:col-span-6"
        >
          <RulesForm settings={settings} action={saveRules} />
        </BentoCard>

        <BentoCard
          title="Pipelines"
          subtitle="Pipelines and their stages are changed on the Deals screen"
          icon={GitBranch}
          className="col-span-2 md:col-span-6"
        >
          {overview.pipelines.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No pipeline yet.{' '}
              <Link href="/preview/openkuasa/deals" className={LINK}>
                Open Deals to set one up
              </Link>
              .
            </p>
          ) : (
            <ul className="space-y-1">
              {overview.pipelines.map((pipeline) => (
                <StatusRow
                  key={pipeline.id}
                  label={pipeline.name}
                  value={`${plural(pipeline.stages, 'stage', 'stages')}${pipeline.isDefault ? ' · the default for new deals' : ''}`}
                  href="/preview/openkuasa/deals"
                  linkLabel="Open Deals"
                />
              ))}
            </ul>
          )}
          {overview.pipelines.length > 0 && !defaultPipeline ? (
            <p className="mt-2 text-xs text-muted-foreground">No pipeline is marked as the default.</p>
          ) : null}
        </BentoCard>

        <BentoCard
          title="Your data"
          subtitle="Take a copy of the workspace's contacts"
          icon={FileText}
          className="col-span-2 md:col-span-6"
        >
          <div className="space-y-3">
            <p className="text-sm">
              {overview.contacts === null
                ? 'Your contacts'
                : `${plural(overview.contacts, 'contact', 'contacts')} in this workspace`}
              . The file has each contact&rsquo;s name, email, phone, company, country, status, source, tags and
              the day they were added.
            </p>
            {canExport ? (
              <ExportContactsButton exportLimit={exportLimit} />
            ) : (
              <p className="text-xs text-muted-foreground">Only an owner or admin can export the contacts.</p>
            )}
            <p className="text-xs text-muted-foreground">
              One file holds up to {exportLimit.toLocaleString('en-MY')} contacts.
            </p>
          </div>
        </BentoCard>
      </BentoGrid>
    </ScreenContainer>
  );
}
