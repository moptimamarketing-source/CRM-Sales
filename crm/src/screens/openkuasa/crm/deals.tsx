// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/deals.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use CRM data and writer actions; omit sample data and billing; allow creating the first pipeline through the copied manager.

'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { BarChart3, Plus, Settings2, TrendingUp } from 'lucide-react';
import { ScreenContainer } from '@/components/openkuasa/bento/bento';
import { PageHeader } from '@/components/openkuasa/bento/bento';
import {
  BentoGrid,
  BentoCard,
  BentoStat,
} from '@/components/openkuasa/bento/bento';
import {
  AreaTrend,
  BarGroup,
  type Series,
} from '@/components/openkuasa/charts';
import { LiveDot } from '@/components/openkuasa/ui/live-dot';
import { Button } from '@/components/openkuasa/ui/button';
import {
  ALL_OWNERS,
  DEFAULT_DEAL_FILTERS,
  viewShows,
  dealOwners,
  dealsInPipeline,
  filterDeals,
  statusCounts,
  type DealFilters,
} from '@/lib/openkuasa/crm/deal-filters';
import {
  dailyDealReport,
  dealKpis,
  formatRM,
  formatWinRate,
  stageColumns,
  stageCounts,
  weeklyDealTrend,
} from '@/lib/openkuasa/crm/deal-stats';
import type { CrmDeal, CrmDealContactChoice } from '@/lib/openkuasa/crm/deals';
import type { CrmDealActions } from './deal-form-types';
import type { CrmPipeline } from '@/lib/openkuasa/crm/deals';
import { DealBoard, useDealMoves } from './deal-board';
import { DealFormCard } from './deal-parts';
import { ManagePipelinesCard } from './deal-pipelines';
import { DailyReportCard } from './deal-report';
import { DealsToolbar } from './deal-toolbar';

const TREND_SERIES: Series[] = [
  { key: 'created', label: 'Created', color: 'var(--chart-1)' },
  { key: 'won', label: 'Won', color: 'var(--chart-2)' },
];
const STAGE_SERIES: Series[] = [
  { key: 'count', label: 'Deals', color: 'var(--chart-2)' },
];

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

type DealsScreenProps = {
  /** CRM pipelines for the active account. */
  pipelines: CrmPipeline[];
  /** Live deals, across every pipeline. */
  deals: CrmDeal[];
  /** How many deals the workspace has, which can be more than were loaded. */
  totalDeals?: number;
  /** The contacts a deal can be for. */
  contacts?: CrmDealContactChoice[];
  /** Present only when the signed-in person may change deals. */
  actions?: CrmDealActions;
  /** The workspace's rule that a deal marked lost needs a reason (CRM > Settings). */
  requireLostReason?: boolean;
  /** `?open=<id>`: the deal whose card opens on load, when it is not among `deals`. */
  openDeal?: CrmDeal | null;
  /** `?open=<id>`, when it is a valid id. */
  openId?: string | null;
  /** When the page was put together, as an ISO string: "today" for the report and the trend. */
  now: string;
};

export default function DealsScreen({
  pipelines,
  deals,
  totalDeals,
  contacts,
  actions,
  requireLostReason = false,
  openDeal = null,
  openId = null,
  now,
}: DealsScreenProps) {
  const allPipelines = pipelines;
  const loadedDeals = deals;
  // A dropped card counts as moved at once, on the board and in the figures.
  const moves = useDealMoves(loadedDeals, actions?.move);
  const allDeals = moves.deals;
  const at = useMemo(() => new Date(now), [now]);

  // A link such as /crm/deals?open=<id> opens that deal's card. An id that is not a deal of this workspace opens nothing.
  const linkedDeal =
    actions && openId
      ? (loadedDeals.find((deal) => deal.id === openId) ?? openDeal)
      : null;

  const [pipelineId, setPipelineId] = useState<string | null>(
    linkedDeal?.pipelineId ?? null
  );
  // The one picked, else the default, which is listed first.
  const pipeline =
    allPipelines.find((p) => p.id === pipelineId) ?? allPipelines[0] ?? null;
  const stages = useMemo(() => pipeline?.stages ?? [], [pipeline]);

  // Search, owner and the status view all work on the deals already loaded.
  const [filters, setFilters] = useState<DealFilters>(DEFAULT_DEAL_FILTERS);

  // Create deal on a contact's row comes here as ?contact=<id>: the form
  // opens with that contact chosen.
  const pathname = usePathname();
  const contactParam = useSearchParams()?.get('contact') ?? null;
  const [newDealContactId, setNewDealContactId] = useState(
    actions ? contactParam : null
  );

  // One thing is open at a time: the form card, or a question on one deal.
  const [adding, setAdding] = useState(newDealContactId !== null);
  const [editing, setEditing] = useState<CrmDeal | null>(linkedDeal);
  const [asking, setAsking] = useState<{
    kind: 'delete' | 'lost';
    id: string;
  } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [managing, setManaging] = useState(false);

  const pipelineDeals = useMemo(
    () => dealsInPipeline(allDeals, pipeline?.id ?? null),
    [allDeals, pipeline]
  );
  const shown = useMemo(
    () => filterDeals(pipelineDeals, filters),
    [pipelineDeals, filters]
  );
  const columns = useMemo(() => stageColumns(stages, shown), [stages, shown]);
  const owners = useMemo(() => dealOwners(pipelineDeals), [pipelineDeals]);
  const kpis = useMemo(() => dealKpis(pipelineDeals), [pipelineDeals]);
  const trend = useMemo(
    () => weeklyDealTrend(pipelineDeals, at),
    [pipelineDeals, at]
  );
  const byStage = useMemo(
    () => stageCounts(stages, pipelineDeals),
    [stages, pipelineDeals]
  );
  const report = useMemo(
    () => dailyDealReport(pipelineDeals, at),
    [pipelineDeals, at]
  );

  // What the status view is keeping off the board, so a deal that has just
  // been won or lost is not simply gone.
  const counts = statusCounts(pipelineDeals);
  const hiddenByView = (['open', 'won', 'lost'] as const)
    .filter(
      (status) => !viewShows(filters.status, status) && counts[status] > 0
    )
    .map((status) => `${counts[status]} ${status}`)
    .join(', ');

  const firstFieldRef = useRef<HTMLElement>(null);
  const askingRef = useRef<HTMLElement>(null);
  const reportCloseRef = useRef<HTMLButtonElement>(null);
  const manageButtonRef = useRef<HTMLButtonElement>(null);
  const manageCloseRef = useRef<HTMLButtonElement>(null);

  const focusForm = () => {
    firstFieldRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
    firstFieldRef.current?.focus({ preventScroll: true });
  };

  // A menu holds on to focus until it has closed, so what it opened is
  // focused then. Says whether it moved focus.
  const focusOnMenuClose = useRef<'form' | 'asking' | null>(null);
  const menuClosed = () => {
    const target = focusOnMenuClose.current;
    focusOnMenuClose.current = null;
    if (target === 'form') focusForm();
    else if (target === 'asking') askingRef.current?.focus();
    return target !== null;
  };

  // New Deal and Daily Report are plain buttons: what they open is focused
  // once it is on the page.
  const [formOpened, setFormOpened] = useState(
    newDealContactId !== null || linkedDeal ? 1 : 0
  );
  useEffect(() => {
    if (formOpened > 0) focusForm();
  }, [formOpened]);
  // Once read, the contact or deal leaves the address, so a reload does not reopen the form.
  useEffect(() => {
    if (!(contactParam || openId) || !pathname) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('contact');
    params.delete('open');
    const rest = params.toString();
    window.history.replaceState(
      null,
      '',
      rest ? `${pathname}?${rest}` : pathname
    );
  }, [contactParam, openId, pathname]);
  useEffect(() => {
    if (reportOpen) reportCloseRef.current?.focus();
  }, [reportOpen]);
  useEffect(() => {
    if (managing) manageCloseRef.current?.focus();
  }, [managing]);

  const startAdd = () => {
    setNewDealContactId(null);
    setAdding(true);
    setEditing(null);
    setAsking(null);
    setFormOpened((n) => n + 1);
  };
  const closeForm = () => {
    setNewDealContactId(null);
    setAdding(false);
    setEditing(null);
  };
  const startEdit = (deal: CrmDeal) => {
    setEditing(deal);
    setAdding(false);
    setAsking(null);
    focusOnMenuClose.current = 'form';
  };
  const ask = (kind: 'delete' | 'lost', deal: CrmDeal) => {
    setAsking({ kind, id: deal.id });
    setEditing((e) => (e?.id === deal.id ? null : e));
    focusOnMenuClose.current = 'asking';
  };
  const changePipeline = (id: string) => {
    setPipelineId(id);
    // The other pipeline has its own owners, stages and deals.
    setFilters((f) => ({ ...f, owner: ALL_OWNERS }));
    closeForm();
    setAsking(null);
  };

  const toggleManaging = () => {
    // Making another pipeline the default must not change the board under
    // the person, so the pipeline on show is held from here on.
    if (!managing && pipeline) setPipelineId(pipeline.id);
    // Closing hands focus back to the button that opened the card.
    if (managing) manageButtonRef.current?.focus();
    setManaging(!managing);
  };
  const pipelineDeleted = (id: string) => {
    if (id !== pipeline?.id) return;
    // The board falls back to the default, which has its own owners.
    setPipelineId(null);
    setFilters((f) => ({ ...f, owner: ALL_OWNERS }));
    closeForm();
    setAsking(null);
  };

  const canAdd = Boolean(actions) && stages.length > 0;

  return (
    <ScreenContainer>
      <PageHeader
        title="Deals"
        subtitle="Your sales pipeline — move deals toward close."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              aria-expanded={reportOpen}
              onClick={() => setReportOpen((open) => !open)}
            >
              Daily Report
            </Button>
            {canAdd ? (
              <Button size="sm" onClick={startAdd}>
                <Plus className="size-4" />
                New Deal
              </Button>
            ) : null}
          </>
        }
      />

      <BentoGrid className="mb-6">
        {reportOpen ? (
          <DailyReportCard
            report={report}
            pipelineName={pipeline?.name ?? 'No pipeline'}
            showDate
            onClose={() => setReportOpen(false)}
            closeRef={reportCloseRef}
          />
        ) : null}
        {actions && (adding || editing) ? (
          <DealFormCard
            // A fresh form for each deal, and for adding.
            key={editing?.id ?? 'new'}
            action={actions.save}
            editing={editing}
            newDealContactId={newDealContactId}
            stages={stages}
            contacts={contacts ?? []}
            loadNotes={actions.notes}
            // An edit is finished once saved. After adding, the cleared form
            // stays for the next deal until it is closed.
            onSaved={() => {
              if (editing) closeForm();
            }}
            onClose={closeForm}
            firstFieldRef={firstFieldRef}
          />
        ) : null}

        {/* KPI row */}
        <BentoCard tone="primary" className="col-span-1 md:col-span-3">
          <BentoStat
            label="Pipeline value"
            value={formatRM(kpis.pipelineValue)}
            onPrimary
          />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat
            label="Open deals"
            value={String(kpis.openDeals)}
            deltaTone="up"
          />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat
            label="Avg deal size"
            value={formatRM(kpis.averageDealSize)}
            deltaTone="up"
          />
        </BentoCard>
        <BentoCard className="col-span-1 md:col-span-3">
          <BentoStat
            label="Win rate"
            value={formatWinRate(kpis.winRate)}
            deltaTone="up"
          />
        </BentoCard>

        {/* Trend + pipeline by stage */}
        <BentoCard
          title="Deals created vs won"
          subtitle="Last 8 weeks"
          icon={TrendingUp}
          className="col-span-2 md:col-span-8"
        >
          <AreaTrend
            data={trend}
            series={TREND_SERIES}
            height={240}
            showLegend
          />
        </BentoCard>
        <BentoCard
          title="Pipeline by stage"
          subtitle="Open and won deals"
          icon={BarChart3}
          className="col-span-2 md:col-span-4"
        >
          <BarGroup
            data={byStage}
            series={STAGE_SERIES}
            horizontal
            height={240}
          />
        </BentoCard>
      </BentoGrid>

      {/* Pipeline board */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <LiveDot active />
        <h2 className="text-sm font-semibold">Pipeline board</h2>
        <span className="text-muted-foreground text-xs">
          {plural(stages.length, 'stage', 'stages')} ·{' '}
          {plural(shown.length, 'deal', 'deals')}
        </span>
      </div>

      {pipeline ? (
        <>
          <DealsToolbar
            filters={filters}
            onChange={setFilters}
            pipelines={allPipelines}
            pipelineId={pipeline.id}
            onPipelineChange={changePipeline}
            owners={owners}
            managing={managing}
            onManage={actions ? toggleManaging : undefined}
            manageButtonRef={manageButtonRef}
          />

          {actions && managing ? (
            <div className="mb-4">
              <ManagePipelinesCard
                pipelines={allPipelines}
                deals={allDeals}
                dealsCapped={(totalDeals ?? 0) > allDeals.length}
                actions={actions}
                onCreated={changePipeline}
                onDeleted={pipelineDeleted}
                onClose={toggleManaging}
                closeRef={manageCloseRef}
              />
            </div>
          ) : null}

          {hiddenByView || (totalDeals ?? 0) > allDeals.length ? (
            <p className="text-muted-foreground mb-3 text-xs">
              {hiddenByView ? `In other views: ${hiddenByView}. ` : ''}
              {(totalDeals ?? 0) > allDeals.length
                ? `The board and its figures cover the ${allDeals.length} most recent of ${totalDeals} deals.`
                : ''}
            </p>
          ) : null}

          <DealBoard
            columns={columns}
            stages={stages}
            actions={actions}
            requireLostReason={requireLostReason}
            moves={moves}
            asking={asking}
            onEdit={startEdit}
            onAsk={ask}
            onAskClosed={() => setAsking(null)}
            onMenuClosed={menuClosed}
            askingRef={askingRef}
          />
          {stages.length === 0 ? (
            <p className="bg-muted/40 text-muted-foreground rounded-xl border p-4 text-sm">
              This pipeline has no stages yet, so it cannot hold deals.
            </p>
          ) : null}
        </>
      ) : actions ? (
        <div className="space-y-4">
          <Button
            ref={manageButtonRef}
            type="button"
            variant="outline"
            aria-expanded={managing}
            onClick={toggleManaging}
          >
            <Settings2 />
            Manage pipelines
          </Button>
          {managing ? (
            <ManagePipelinesCard
              pipelines={allPipelines}
              deals={allDeals}
              dealsCapped={(totalDeals ?? 0) > allDeals.length}
              actions={actions}
              onCreated={changePipeline}
              onDeleted={pipelineDeleted}
              onClose={toggleManaging}
              closeRef={manageCloseRef}
            />
          ) : (
            <p className="bg-muted/40 text-muted-foreground rounded-xl border p-4 text-sm">
              This workspace has no pipeline yet. Add a pipeline to start adding
              deals.
            </p>
          )}
        </div>
      ) : (
        <p className="bg-muted/40 text-muted-foreground rounded-xl border p-4 text-sm">
          This workspace has no pipeline yet. It is set up the first time
          someone who can edit deals opens this page.
        </p>
      )}
    </ScreenContainer>
  );
}
