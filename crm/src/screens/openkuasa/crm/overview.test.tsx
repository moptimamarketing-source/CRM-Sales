import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  buildCrmOverview,
  type CrmOverviewModel,
} from '@/lib/openkuasa/crm/overview';
import { PreviewNav } from '@/components/openkuasa/crm/preview-nav';
import OverviewScreen from './overview';

const charts = vi.hoisted(() => ({
  area: vi.fn(() => null),
  bars: vi.fn(() => null),
  donut: vi.fn(() => null),
  gauge: vi.fn(() => null),
}));
vi.mock('@/components/openkuasa/charts', () => ({
  AreaTrend: charts.area,
  BarGroup: charts.bars,
  DonutStat: charts.donut,
  RadialGauge: charts.gauge,
}));
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({
  AnimatedIcon: () => null,
}));
vi.mock('@animateicons/react', () => ({
  useIconHover: () => ({ ref: { current: null }, triggerProps: {} }),
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/preview/openkuasa/overview',
}));

const empty = buildCrmOverview([], [], [], new Date('2026-11-16T08:00:00Z'));

describe('CRM overview UI', () => {
  it('renders the source empty states without samples or assistant placeholders', () => {
    const html = renderToStaticMarkup(<OverviewScreen model={empty} />);
    for (const text of [
      'RM 0',
      'No deals in the last 8 weeks',
      'No open deals yet',
      'No deal has closed yet',
      'No deals yet',
      'Nothing yet',
      'No open follow-ups',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/Kasturi|Ask |assistant|chat|Rimba|486,000/);
    expect(html).not.toContain('<input');
    expect(charts.area).not.toHaveBeenCalled();
    expect(charts.donut).not.toHaveBeenCalled();
    expect(charts.gauge).not.toHaveBeenCalled();
  });

  it('renders live figures, closing deals, activity and due follow-ups', () => {
    const model: CrmOverviewModel = {
      ...empty,
      isEmpty: false,
      kpis: {
        pipelineValue: 12500,
        openDeals: 2,
        winRate: 50,
        wonThisMonth: 8000,
      },
      trend: [{ label: '10 Nov', created: 2, won: 1 }],
      pipelineName: 'Sales pipeline',
      stages: [{ key: 'lead', label: 'Lead', count: 2, value: 12500 }],
      owners: [{ label: 'Aina', deals: 2 }],
      closingSoon: [
        {
          id: 'deal',
          name: 'Pilot rollout',
          stage: 'Lead',
          value: 12500,
          closes: '20 Nov',
        },
      ],
      closingSoonTotal: 2,
      activity: [
        { text: 'Call logged: <script>alert(1)</script>', when: '1h' },
      ],
      followUps: [
        { id: 'task', title: 'Call back', due: '15 Nov', overdue: true },
        { id: 'undated', title: 'Send quote', due: 'No date', overdue: false },
      ],
    };
    const html = renderToStaticMarkup(<OverviewScreen model={model} />);
    for (const text of [
      'RM 12,500',
      'RM 8,000',
      '50%',
      'Open deals · Sales pipeline',
      'Pilot rollout',
      'and 1 more on the Deals screen',
      'Overdue · 15 Nov',
      'No date',
    ])
      expect(html).toContain(text);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(charts.area).toHaveBeenCalledWith(
      expect.objectContaining({ data: model.trend, height: 240 }),
      undefined
    );
    expect(charts.donut).toHaveBeenCalledWith(
      expect.objectContaining({ centerValue: '2', centerLabel: 'open' }),
      undefined
    );
    expect(charts.gauge).toHaveBeenCalledWith(
      expect.objectContaining({ value: 50, valueLabel: '50%' }),
      undefined
    );
    expect(charts.bars).toHaveBeenCalledTimes(2);
  });

  it('links all preview pages, including the Sales group, and marks Overview active', () => {
    const html = renderToStaticMarkup(<PreviewNav />);
    expect(html).toContain('aria-label="CRM preview"');
    for (const path of ['overview', 'contacts', 'deals', 'lead-forms', 'appointments', 'calendar', 'broadcasts', 'automations', 'settings', 'billings', 'products', 'customers', 'quotations', 'invoices', 'credit-notes', 'payments-in', 'refunds'])
      expect(html).toContain(`href="/preview/openkuasa/${path}"`);
    expect(html).toContain('aria-label="Sales"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(
      /<a[^>]*aria-current="page"[^>]*href="\/preview\/openkuasa\/overview"/
    );
  });
});
