// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/crm/deal-toolbar.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: isolate preview imports; use the CRM read contract.

'use client';

import type { RefObject } from 'react';
import { Search, Settings2 } from 'lucide-react';
import { Button } from '@/components/openkuasa/ui/button';
import { Input } from '@/components/openkuasa/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/openkuasa/ui/select';
import {
  ALL_OWNERS,
  DEAL_STATUS_VIEWS,
  type DealFilters,
  type DealStatusView,
} from '@/lib/openkuasa/crm/deal-filters';
import type { CrmPipeline } from '@/lib/openkuasa/crm/deals';

/** The row of controls above the board: search, pipeline, owner and status view. */
export function DealsToolbar({
  filters,
  onChange,
  pipelines,
  pipelineId,
  onPipelineChange,
  owners,
  managing = false,
  onManage,
  manageButtonRef,
}: {
  filters: DealFilters;
  onChange: (next: DealFilters) => void;
  pipelines: Pick<CrmPipeline, 'id' | 'name'>[];
  pipelineId: string;
  onPipelineChange: (id: string) => void;
  /** Every owner with a deal in this pipeline. */
  owners: string[];
  /** True while the Manage pipelines card is open. */
  managing?: boolean;
  /** Opens or closes that card. Present only for people who may change pipelines. */
  onManage?: () => void;
  manageButtonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:max-w-xs">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
        <Input
          type="search"
          aria-label="Search deals"
          placeholder="Search deals across all stages…"
          value={filters.search}
          onChange={(event) =>
            onChange({ ...filters, search: event.target.value })
          }
          className="pl-9"
        />
      </div>
      <Select value={pipelineId} onValueChange={onPipelineChange}>
        <SelectTrigger aria-label="Pipeline" className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {pipelines.map((pipeline) => (
            <SelectItem key={pipeline.id} value={pipeline.id}>
              {pipeline.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {onManage ? (
        <Button
          ref={manageButtonRef}
          type="button"
          variant="outline"
          aria-expanded={managing}
          onClick={onManage}
        >
          <Settings2 />
          Manage pipelines
        </Button>
      ) : null}
      <Select
        value={filters.owner}
        onValueChange={(owner) => onChange({ ...filters, owner })}
      >
        <SelectTrigger aria-label="Owner" className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_OWNERS}>All owners</SelectItem>
          {owners.map((owner) => (
            <SelectItem key={owner} value={owner}>
              {owner}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filters.status}
        onValueChange={(status) =>
          onChange({ ...filters, status: status as DealStatusView })
        }
      >
        <SelectTrigger aria-label="Status view" className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DEAL_STATUS_VIEWS.map((view) => (
            <SelectItem key={view.key} value={view.key}>
              {view.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
