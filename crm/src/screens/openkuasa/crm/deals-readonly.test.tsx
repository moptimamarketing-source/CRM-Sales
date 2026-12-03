import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CrmDeal, CrmPipeline } from '@/lib/openkuasa/crm/deals';
import { dailyDealReport } from '@/lib/openkuasa/crm/deal-stats';
import DealsScreen from './deals';
import { DealCard } from './deal-parts';
import { DailyReportCard } from './deal-report';

const charts = vi.hoisted(() => ({
  area: vi.fn<(props: { data: { created: number; won: number }[] }) => null>(
    () => null
  ),
  bars: vi.fn<(props: { data: { label: string; count: number }[] }) => null>(
    () => null
  ),
}));
vi.mock('@/components/openkuasa/charts', () => ({
  AreaTrend: charts.area,
  BarGroup: charts.bars,
}));
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({
  AnimatedIcon: () => null,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/preview/openkuasa/deals',
  useSearchParams: () => new URLSearchParams(),
}));

const now = '2026-11-16T08:00:00.000Z';
const pipeline: CrmPipeline = {
  id: 'pipeline-a',
  name: 'Sales pipeline',
  isDefault: true,
  stages: [
    {
      id: 'lead',
      name: 'Lead',
      position: 0,
      probability: 10,
      dot: 'bg-primary',
    },
    {
      id: 'qualified',
      name: 'Qualified',
      position: 1,
      probability: 30,
      dot: 'bg-blue-500',
    },
    {
      id: 'won',
      name: 'Won',
      position: 2,
      probability: 100,
      dot: 'bg-emerald-500',
    },
  ],
};
const open: CrmDeal = {
  id: 'deal-open',
  title: 'POS rollout',
  company: 'Pilot Company',
  contactName: 'Aina Test',
  value: 1200,
  owner: 'Unassigned',
  status: 'open',
  pipelineId: pipeline.id,
  stageId: 'lead',
  lastTouch: '16 Nov 2026',
  expectedClose: '2026-11-20',
  createdAt: now,
  wonAt: null,
  lostAt: null,
  lostReason: null,
};
const won: CrmDeal = {
  ...open,
  id: 'deal-won',
  title: 'Won contract',
  company: 'Won Company',
  status: 'won',
  stageId: 'won',
  value: 250,
};
const lost: CrmDeal = {
  ...open,
  id: 'deal-lost',
  title: 'Lost contract',
  status: 'lost',
};

describe('Deals live read-only screen', () => {
  it('renders live cards, totals and stage counts while keeping writer controls absent', () => {
    const html = renderToStaticMarkup(
      <DealsScreen
        pipelines={[pipeline]}
        deals={[open, won, lost]}
        totalDeals={3}
        contacts={[]}
        now={now}
      />
    );
    expect(html).toContain('POS rollout');
    expect(html).toContain('Won contract');
    expect(html).not.toContain('Lost contract');
    expect(html).toContain('In other views: 1 lost.');
    expect(html).toContain('RM 1,200');
    expect(html).toContain('50%');
    expect(html).toContain('No deals here.');
    expect(html).toContain('Daily Report');
    expect(html).toContain('aria-label="Search deals"');
    expect(html).not.toContain('New Deal');
    expect(html).not.toContain('Manage pipelines');
    expect(html).not.toContain('draggable="true"');
    expect(html).not.toContain('<form');
    expect(charts.bars.mock.calls[0]?.[0]).toMatchObject({
      data: [
        { label: 'Lead', count: 1 },
        { label: 'Qualified', count: 0 },
        { label: 'Won', count: 1 },
      ],
    });
    const trend = charts.area.mock.calls[0][0];
    expect(trend.data.reduce((sum, week) => sum + week.created, 0)).toBe(3);
    // Rows without won_at must not gain a fabricated won date.
    expect(trend.data.every((week) => week.won === 0)).toBe(true);
  });

  it('shows no invented pipeline or deal when CRM returns none', () => {
    const html = renderToStaticMarkup(
      <DealsScreen pipelines={[]} deals={[]} totalDeals={0} now={now} />
    );
    expect(html).toContain('This workspace has no pipeline yet.');
    expect(html).toContain('0 stages');
    expect(html).toContain('0 deals');
    expect(html).toContain('RM 0');
    expect(html).not.toContain('POS rollout');
    expect(html).not.toContain('New Deal');
  });

  it('keeps the figures within the selected pipeline and reports the loaded-data limit', () => {
    const other = {
      ...open,
      id: 'elsewhere',
      pipelineId: 'pipeline-b',
      company: 'Other pipeline',
      value: 99999,
    };
    const html = renderToStaticMarkup(
      <DealsScreen
        pipelines={[pipeline]}
        deals={[open, other]}
        totalDeals={700}
        now={now}
      />
    );
    expect(html).toContain('RM 1,200');
    expect(html).not.toContain('Other pipeline');
    expect(html).not.toContain('99,999');
    expect(html).toContain('2 most recent of 700 deals');
  });

  it('shows missing tags, lost reason and invoices exactly as empty source fields', () => {
    const html = renderToStaticMarkup(<DealCard deal={lost} />);
    expect(html).toContain('Lost');
    expect(html).toContain('Unassigned');
    expect(html).not.toContain('Reason ·');
    expect(html).not.toContain('Invoiced ·');
    expect(html).not.toContain('Actions');
    expect(html).not.toContain('draggable=');
    expect(html).not.toContain('max-w-24');
  });

  it('keeps Daily Report available as a read-only view of live data', () => {
    const html = renderToStaticMarkup(
      <DailyReportCard
        report={dailyDealReport([open], new Date(now))}
        pipelineName={pipeline.name}
        showDate
        onClose={() => {}}
        closeRef={createRef<HTMLButtonElement>()}
      />
    );
    expect(html).toContain('16 Nov 2026');
    expect(html).toContain('Sales pipeline');
    expect(html).toContain('POS rollout');
    expect(html).toContain('RM 1,200');
    expect(html).not.toContain('<form');
  });
});
