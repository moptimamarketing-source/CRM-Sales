// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/assistant.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: accept the account-scoped CRM overview model; reuse preview UI; omit AI hero/chat, greetings and sample data.

import {
  Activity,
  Filter,
  Flame,
  Gauge,
  ListChecks,
  PieChart,
  TrendingUp,
  Users,
} from 'lucide-react';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';
import {
  BentoGrid,
  BentoCard,
  BentoStat,
} from '@/components/openkuasa/bento/bento';
import {
  AreaTrend,
  BarGroup,
  DonutStat,
  RadialGauge,
  type Series,
  type Slice,
} from '@/components/openkuasa/charts';
import { LiveDot } from '@/components/openkuasa/ui/live-dot';
import { formatRM, formatWinRate } from '@/lib/openkuasa/crm/deal-stats';
import type { CrmOverviewModel } from '@/lib/openkuasa/crm/overview';
import { cn } from '@/lib/utils';

const TREND_SERIES: Series[] = [
  { key: 'created', label: 'Created', color: 'var(--chart-1)' },
  { key: 'won', label: 'Won', color: 'var(--chart-2)' },
];
const OWNER_SERIES: Series[] = [
  { key: 'deals', label: 'Open deals', color: 'var(--chart-2)' },
];
const VALUE_SERIES: Series[] = [
  { key: 'value', label: 'Open value (RM)', color: 'var(--chart-1)' },
];
const STAGE_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-5)',
  'var(--chart-3)',
  'var(--chart-4)',
];

function Muted({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-muted-foreground grid min-h-24 place-items-center text-center text-sm">
      {children}
    </p>
  );
}

/* ------------------------------------------------------------------ */

export default function OverviewScreen({ model }: { model: CrmOverviewModel }) {
  const noDeals = <Muted>No deals yet</Muted>;
  const hasDeals = model.trend.some((w) => w.created > 0 || w.won > 0);
  const stageCounts: Slice[] = model.stages
    .map((stage, i) => ({
      key: stage.key,
      label: stage.label,
      value: stage.count,
      color: STAGE_COLORS[i % STAGE_COLORS.length],
    }))
    .filter((slice) => slice.value > 0);
  const stageValues = model.stages.map((stage) => ({
    label: stage.label,
    value: stage.value,
  }));
  const hasStageValue = stageValues.some((stage) => stage.value > 0);
  const stageSubtitle = model.pipelineName
    ? `Open deals · ${model.pipelineName}`
    : 'Open deals';

  return (
    <ScreenContainer>
      <BentoGrid>
        {/* KPI row: headline figures only, there is no history to compare them with */}
        <BentoCard tone="primary" className="col-span-1 md:col-span-3">
          <BentoStat
            label="Pipeline value"
            value={formatRM(model.kpis.pipelineValue)}
            onPrimary
          />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat label="Open deals" value={String(model.kpis.openDeals)} />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat
            label="Win rate"
            value={formatWinRate(model.kpis.winRate)}
          />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat
            label="Revenue won · this month"
            value={formatRM(model.kpis.wonThisMonth)}
          />
        </BentoCard>

        {/* Deals trend + stage mix */}
        <BentoCard
          title="Deals over time"
          subtitle="Created and won · last 8 weeks"
          icon={TrendingUp}
          className="col-span-2 md:col-span-8"
        >
          {!hasDeals ? (
            <Muted>No deals in the last 8 weeks</Muted>
          ) : (
            <AreaTrend
              data={model.trend}
              series={TREND_SERIES}
              height={240}
              showLegend
            />
          )}
        </BentoCard>
        <BentoCard
          title="Deals by stage"
          subtitle={stageSubtitle}
          icon={PieChart}
          className="col-span-2 md:col-span-4"
        >
          {stageCounts.length === 0 ? (
            <Muted>No open deals yet</Muted>
          ) : (
            <DonutStat
              data={stageCounts}
              height={240}
              centerValue={String(stageCounts.reduce((n, s) => n + s.value, 0))}
              centerLabel="open"
            />
          )}
        </BentoCard>

        {/* Pipeline value + owners + win rate */}
        <BentoCard
          title="Pipeline value"
          subtitle="Open deals by stage (RM)"
          icon={Filter}
          className="col-span-2 md:col-span-4"
        >
          {!hasStageValue ? (
            <Muted>No open deals yet</Muted>
          ) : (
            <BarGroup
              data={stageValues}
              series={VALUE_SERIES}
              horizontal
              height={200}
            />
          )}
        </BentoCard>
        <BentoCard
          title="Deals by owner"
          subtitle="Open deals per person"
          icon={Users}
          className="col-span-2 md:col-span-4"
        >
          {model.owners.length === 0 ? (
            <Muted>No open deals yet</Muted>
          ) : (
            <BarGroup
              data={model.owners}
              series={OWNER_SERIES}
              horizontal
              height={200}
            />
          )}
        </BentoCard>
        <BentoCard
          title="Win rate"
          subtitle="Won out of deals closed"
          icon={Gauge}
          className="col-span-2 md:col-span-4"
        >
          {model.kpis.winRate === null ? (
            <Muted>No deal has closed yet</Muted>
          ) : (
            <RadialGauge
              value={model.kpis.winRate}
              label="won"
              valueLabel={`${model.kpis.winRate}%`}
              height={200}
            />
          )}
        </BentoCard>

        {/* Deals closing soon + recent activity */}
        <BentoCard
          title="Deals closing soon"
          subtitle="Next 7 days"
          icon={Flame}
          className="col-span-2 md:col-span-8"
        >
          {model.isEmpty ? (
            noDeals
          ) : model.closingSoon.length === 0 ? (
            <Muted>No open deal is due to close in the next 7 days</Muted>
          ) : (
            <>
              <ul className="divide-y">
                {model.closingSoon.map((d) => (
                  <li key={d.id} className="flex items-center gap-3 py-2.5">
                    <LiveDot active />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {d.name}
                    </span>
                    {d.stage && (
                      <span className="bg-primary/10 text-primary hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium sm:inline-block">
                        {d.stage}
                      </span>
                    )}
                    <span className="text-muted-foreground hidden w-14 shrink-0 text-right text-xs tabular-nums sm:inline-block">
                      {d.closes}
                    </span>
                    <span className="w-24 shrink-0 text-right text-sm font-semibold tabular-nums">
                      {formatRM(d.value)}
                    </span>
                  </li>
                ))}
              </ul>
              {model.closingSoonTotal > model.closingSoon.length && (
                <p className="text-muted-foreground pt-2 text-xs">
                  and {model.closingSoonTotal - model.closingSoon.length} more
                  on the Deals screen
                </p>
              )}
            </>
          )}
        </BentoCard>
        <BentoCard
          title="Recent activity"
          subtitle="Across your deals"
          icon={Activity}
          className="col-span-2 md:col-span-4"
        >
          {model.activity.length === 0 ? (
            <Muted>Nothing yet</Muted>
          ) : (
            <ul className="space-y-2.5">
              {model.activity.map((a, index) => (
                <li
                  key={`${a.text}-${index}`}
                  className="flex items-start gap-2.5"
                >
                  <span className="bg-primary mt-1.5 size-1.5 shrink-0 rounded-full" />
                  <span className="min-w-0 flex-1 text-sm leading-snug">
                    {a.text}
                  </span>
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                    {a.when}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>

        {/* Follow-ups */}
        <BentoCard
          title="Follow-ups"
          subtitle="Open, soonest first"
          icon={ListChecks}
          className="col-span-2 md:col-span-12"
        >
          {model.followUps.length === 0 ? (
            <Muted>No open follow-ups</Muted>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {model.followUps.map((t) => (
                <li
                  key={t.id}
                  className="bg-background/50 flex items-center gap-3 rounded-lg border px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {t.title}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 text-xs tabular-nums',
                      t.overdue
                        ? 'text-destructive font-medium'
                        : 'text-muted-foreground'
                    )}
                  >
                    {t.overdue ? `Overdue · ${t.due}` : t.due}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </BentoCard>
      </BentoGrid>
    </ScreenContainer>
  );
}
