'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  GraduationCap,
  RefreshCw,
  Users,
} from 'lucide-react';

import { createClient } from '@/lib/supabase/client';
import { MetricCard } from '@/components/dashboard/metric-card';
import { Button, buttonVariants } from '@/components/ui/button';
import { formatWait } from '@/lib/ops/sla';
import {
  MAX_MESSAGE_DAYS,
  REPORT_PERIODS,
  loadLeadReport,
  type LeadReport,
  type ReportPeriod,
} from '@/lib/leads/report';
import { PageSkeleton, CardGridSkeleton } from '../page-skeletons';

/**
 * Laporan Lead — funnel, response time and staff performance for the
 * Sales team (Fasa 3, respond.io parity). Read-only; every figure is
 * computed in src/lib/leads/report.ts from the account's own data.
 */
export default function LeadReportPage() {
  const t = useTranslations('LeadReport');
  const tClose = useTranslations('Inbox.closeReason');
  const supabase = useMemo(() => createClient(), []);

  const [period, setPeriod] = useState<ReportPeriod>(30);
  const [report, setReport] = useState<LeadReport | null>(null);
  const [noPipeline, setNoPipeline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setLoadError(false);
    try {
      const res = await loadLeadReport(supabase, period, t('noOwner'));
      if (res.kind === 'no-pipeline') {
        setNoPipeline(true);
        setReport(null);
      } else {
        setNoPipeline(false);
        setReport(res.report);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [supabase, period, t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <PageSkeleton label={t('title')}>
        <CardGridSkeleton count={4} />
      </PageSkeleton>
    );
  }

  const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
  const mins = (v: number | null) => (v === null ? '—' : formatWait(v));
  const days = (v: number | null) => (v === null ? '—' : t('days', { n: v }));
  const periodLabel = (p: ReportPeriod) =>
    p === 0 ? t('periodAll') : t('periodDays', { n: p });

  return (
    <div className="space-y-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-foreground text-2xl font-semibold">
            {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label={t('period')}
            className="border-border flex rounded-lg border p-0.5"
          >
            {REPORT_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                aria-pressed={period === p}
                className={
                  'rounded-md px-3 py-1 text-sm ' +
                  (period === p
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground')
                }
              >
                {periodLabel(p)}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={refreshing}
          >
            <RefreshCw
              className={'size-4' + (refreshing ? ' animate-spin' : '')}
            />
            {t('refresh')}
          </Button>
        </div>
      </header>

      {loadError ? (
        <div className="border-destructive/70 bg-destructive/10 text-destructive rounded-lg border px-4 py-3 text-sm">
          {t('loadFailed')}
        </div>
      ) : null}

      {noPipeline ? (
        <div className="border-border bg-card rounded-xl border p-8 text-center">
          <p className="text-foreground text-sm font-medium">
            {t('noPipeline')}
          </p>
          <Link
            href="/leads"
            className={buttonVariants({ size: 'sm', className: 'mt-4' })}
          >
            {t('goToLeads')}
          </Link>
        </div>
      ) : null}

      {report ? (
        <>
          {/* Headline figures */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              title={t('kpiLeads')}
              value={String(report.summary.leads)}
              icon={Users}
              subtitle={t('kpiLeadsSub', {
                open: report.summary.open,
                cold: report.summary.cold,
              })}
            />
            <MetricCard
              title={t('kpiTce')}
              value={pct(report.summary.leadToTcePct)}
              icon={CalendarCheck2}
              subtitle={
                report.summary.tceStageName === null
                  ? t('noTceStage')
                  : t('kpiTceSub', {
                      count: report.summary.reachedTce ?? 0,
                      days: days(report.summary.medianDaysToTce),
                    })
              }
            />
            <MetricCard
              title={t('kpiRegistered', {
                stage: report.summary.finalStageName ?? '—',
              })}
              value={pct(report.summary.leadToRegisteredPct)}
              icon={GraduationCap}
              subtitle={t('kpiRegisteredSub', {
                count: report.summary.registered,
                fromTce: pct(report.summary.tceToRegisteredPct),
              })}
            />
            <MetricCard
              title={t('kpiResponse')}
              value={mins(report.response.medianMinutes)}
              icon={Clock}
              subtitle={
                report.response.answered === 0
                  ? t('noReplies')
                  : t('kpiResponseSub', {
                      within: pct(report.response.withinTargetPct),
                      total: report.response.answered,
                    })
              }
            />
          </div>

          {/* Funnel */}
          <section className="border-border bg-card rounded-xl border p-5">
            <h2 className="text-foreground text-base font-semibold">
              {t('funnelTitle')}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('funnelHint')}
            </p>
            {report.summary.leads === 0 ? (
              <p className="text-muted-foreground mt-6 text-sm">
                {t('noLeads')}
              </p>
            ) : (
              <ol className="mt-5 space-y-3">
                {report.steps.map((s, i) => (
                  <li key={s.stageId}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
                      <span className="text-foreground flex items-center gap-2 font-medium">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: s.color }}
                        />
                        {s.name}
                        {s.isTce ? (
                          <span className="border-border text-muted-foreground rounded-full border px-2 py-0.5 text-xs">
                            TCE
                          </span>
                        ) : null}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        <span className="text-foreground font-semibold">
                          {s.reached}
                        </span>{' '}
                        {t('leadsUnit')} · {pct(s.pctOfTop)}
                        {i > 0
                          ? ` · ${t('fromPrev', { pct: pct(s.pctOfPrev) })}`
                          : ''}
                        {s.medianDaysToReach !== null
                          ? ` · ${t('median', { days: days(s.medianDaysToReach) })}`
                          : ''}
                      </span>
                    </div>
                    <div className="bg-muted mt-1.5 h-3 w-full overflow-hidden rounded-full">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.max(s.pctOfTop ?? 0, s.reached > 0 ? 2 : 0)}%`,
                          backgroundColor: s.color,
                        }}
                      />
                    </div>
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t('currentlyHere', { count: s.currentlyHere })}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Staff */}
          <section className="border-border bg-card rounded-xl border p-5">
            <h2 className="text-foreground text-base font-semibold">
              {t('staffTitle')}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('staffHint')}
            </p>
            {report.staff.length === 0 ? (
              <p className="text-muted-foreground mt-6 text-sm">
                {t('noStaff')}
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-border text-muted-foreground border-b text-left text-xs">
                      <th className="py-2 pr-3 font-medium">{t('colStaff')}</th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colLeads')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colTce')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {report.summary.finalStageName ?? t('colRegistered')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colConversion')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colCold')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colReplies')}
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        {t('colMedian')}
                      </th>
                      <th className="py-2 pl-3 text-right font-medium">
                        {t('colWithin')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.staff.map((r) => (
                      <tr
                        key={r.profileId ?? 'none'}
                        className="border-border/60 border-b last:border-0"
                      >
                        <td className="text-foreground py-2 pr-3 font-medium">
                          {r.name}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.leads}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {report.summary.tceStageName === null
                            ? '—'
                            : r.reachedTce}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.registered}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {pct(r.conversionPct)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.cold}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.profileId === null ? '—' : r.response.answered}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {r.profileId === null
                            ? '—'
                            : mins(r.response.medianMinutes)}
                        </td>
                        <td className="py-2 pl-3 text-right tabular-nums">
                          {r.profileId === null
                            ? '—'
                            : pct(r.response.withinTargetPct)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {report.botResponse.answered > 0 ? (
              <p className="text-muted-foreground mt-3 text-xs">
                {t('botLine', {
                  total: report.botResponse.answered,
                  median: mins(report.botResponse.medianMinutes),
                })}
              </p>
            ) : null}
            {period === 0 ? (
              <p className="text-muted-foreground mt-1 text-xs">
                {t('allTimeReplies', { days: MAX_MESSAGE_DAYS })}
              </p>
            ) : null}
          </section>

          {/* Close reasons */}
          <section className="border-border bg-card rounded-xl border p-5">
            <h2 className="text-foreground text-base font-semibold">
              {t('closeTitle')}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">
              {t('closeHint', { count: report.closedChats })}
            </p>
            {report.closeReasons.length === 0 ? (
              <p className="text-muted-foreground mt-4 text-sm">
                {t('noClosed')}
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {report.closeReasons.map((r) => (
                  <li
                    key={r.key ?? 'none'}
                    className="flex items-center gap-3 text-sm"
                  >
                    <span className="text-foreground w-48 shrink-0">
                      {r.key === null ? t('noReason') : tClose(r.key)}
                    </span>
                    <div className="bg-muted h-2 flex-1 overflow-hidden rounded-full">
                      <div
                        className="bg-primary h-full rounded-full"
                        style={{
                          width: `${Math.round((r.count / report.closedChats) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="text-muted-foreground w-10 text-right tabular-nums">
                      {r.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <CheckCircle2 className="size-3.5" />
            {t('footnote')}
          </p>
        </>
      ) : null}
    </div>
  );
}
