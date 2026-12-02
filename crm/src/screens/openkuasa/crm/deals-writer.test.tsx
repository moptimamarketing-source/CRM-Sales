import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CrmDeal, CrmPipeline } from '@/lib/openkuasa/crm/deals';
import type { CrmDealActions, CrmFormAction } from './deal-form-types';
import DealsScreen from './deals';
import { DeleteDealConfirm, LostDealConfirm } from './deal-parts';
import { ManagePipelinesCard } from './deal-pipelines';
import { PipelineStagesEditor } from './deal-stages';

vi.mock('@/components/openkuasa/charts', () => ({
  AreaTrend: () => null,
  BarGroup: () => null,
}));
vi.mock('@/components/openkuasa/ui/animated-icon', () => ({
  AnimatedIcon: () => null,
}));
vi.mock('next/navigation', () => ({
  usePathname: () => '/preview/openkuasa/deals',
  useSearchParams: () => new URLSearchParams(),
}));

const action = vi.fn<CrmFormAction>(async () => ({ ok: true }));
const actions: CrmDealActions = {
  save: action,
  move: action,
  markLost: action,
  reopen: action,
  remove: action,
  createPipeline: action,
  renamePipeline: action,
  makeDefaultPipeline: action,
  removePipeline: action,
  addStage: action,
  updateStage: action,
  moveStage: action,
  removeStage: action,
  notes: vi.fn(async () => []),
};
const pipeline: CrmPipeline = {
  id: 'pipeline',
  name: 'Sales pipeline',
  isDefault: true,
  stages: [
    {
      id: 'lead',
      name: 'Lead',
      position: 0,
      probability: 15,
      dot: 'bg-primary',
    },
    {
      id: 'won',
      name: 'Won',
      position: 1,
      probability: 100,
      dot: 'bg-emerald-500',
    },
  ],
};
const deal: CrmDeal = {
  id: 'deal',
  title: 'Pilot rollout',
  company: 'Pilot Company',
  contactName: 'Aina Test',
  value: 12500,
  owner: 'Aina',
  tag: 'Inbound',
  status: 'open',
  pipelineId: 'pipeline',
  stageId: 'lead',
  lastTouch: '16 Nov 2026',
  expectedClose: '2026-11-20',
  createdAt: '2026-11-16T08:00:00Z',
  wonAt: null,
  lostAt: null,
  lostReason: null,
  form: {
    title: 'Pilot rollout',
    contactId: 'contact',
    contactLabel: 'Pilot Company — Aina Test',
    stageId: 'lead',
    value: '12500',
    tag: 'Inbound',
    expectedCloseDate: '2026-11-20',
  },
};
const now = '2026-11-16T08:00:00Z';

describe('Deals writer UI', () => {
  it('enables the original add, manage, drag and card menu controls', () => {
    const html = renderToStaticMarkup(
      <DealsScreen
        pipelines={[pipeline]}
        deals={[deal]}
        actions={actions}
        now={now}
      />
    );
    expect(html).toContain('New Deal');
    expect(html).toContain('Manage pipelines');
    expect(html).toContain('draggable="true"');
    expect(html).toContain('Move to in its menu');
    expect(html).toContain('aria-label="Actions for Pilot rollout"');
    expect(html).toContain('Inbound');
    expect(html).not.toContain('Invoices');
    expect(action).not.toHaveBeenCalled();
  });

  it('opens a linked edit with its stored fields even beyond the loaded deal/contact lists', () => {
    const html = renderToStaticMarkup(
      <DealsScreen
        pipelines={[pipeline]}
        deals={[]}
        contacts={[]}
        actions={actions}
        now={now}
        openId={deal.id}
        openDeal={deal}
      />
    );
    expect(html).toContain('Edit deal');
    expect(html).toContain('name="dealId" value="deal"');
    expect(html).toContain('value="Pilot rollout"');
    expect(html).toContain('value="12500"');
    expect(html).toContain('value="Inbound"');
    expect(html).toContain('value="2026-11-20"');
    expect(html).toContain(
      '<option value="contact" selected="">Pilot Company — Aina Test</option>'
    );
    expect(html).toContain('Save changes');
    expect(html).not.toContain('invoiceIds');
    expect(html).not.toContain('invoiceLinks');
  });

  it.each([true, false])(
    'passes the account lost-reason requirement (%s) to the form',
    (required) => {
      const html = renderToStaticMarkup(
        <LostDealConfirm
          deal={deal}
          action={action}
          onClose={() => {}}
          focusRef={createRef<HTMLElement>()}
          requireReason={required}
        />
      );
      const input = html
        .match(/<input\b[^>]*>/g)
        ?.find((input) => input.includes('name="lostReason"'));
      expect(input).toContain('maxLength="200"');
      if (required) expect(input).toContain('required=""');
      else expect(input).not.toContain('required=');
      expect(html).toContain('name="dealId" value="deal"');
      expect(html).toContain('Mark as lost');
    }
  );

  it('confirms deal deletion without claiming contact notes are deleted', () => {
    const html = renderToStaticMarkup(
      <DeleteDealConfirm
        deal={deal}
        action={action}
        onClose={() => {}}
        focusRef={createRef<HTMLElement>()}
      />
    );
    expect(html).toContain('name="dealId" value="deal"');
    expect(html).toContain('This cannot be undone.');
    expect(html).not.toContain('notes are deleted');
    expect(action).not.toHaveBeenCalled();
  });

  it('offers pipeline creation and the original stage editor', () => {
    const manager = renderToStaticMarkup(
      <ManagePipelinesCard
        pipelines={[pipeline]}
        deals={[deal]}
        dealsCapped={false}
        actions={actions}
        onCreated={() => {}}
        onDeleted={() => {}}
        onClose={() => {}}
        closeRef={createRef<HTMLButtonElement>()}
      />
    );
    expect(manager).toContain('Create pipeline');
    expect(manager).toContain('name="stages"');
    expect(manager).toContain('Lead, Qualified, Proposal, Negotiation, Won');
    const stages = renderToStaticMarkup(
      <PipelineStagesEditor
        pipeline={pipeline}
        dealCounts={new Map([['lead', 1]])}
        actions={actions}
        onClose={() => {}}
      />
    );
    expect(stages).toContain('15%');
    expect(stages).toContain('100%');
    expect(stages).toContain('New stage');
    expect(stages).toContain('name="pipelineId" value="pipeline"');
  });

  it('lets a writer reach pipeline creation when there is no pipeline yet', () => {
    const html = renderToStaticMarkup(
      <DealsScreen pipelines={[]} deals={[]} actions={actions} now={now} />
    );
    expect(html).toContain('Manage pipelines');
    expect(html).toContain('Add a pipeline to start adding deals.');
    expect(html).not.toContain('Reload the page');
  });
});
