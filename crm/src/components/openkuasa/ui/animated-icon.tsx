// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/ui/animated-icon.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain only the icons used by the CRM preview screens and navigation.

'use client';

/**
 * AUTO-GENERATED (scratchpad/gen-animated-icon.js). Do not edit by hand.
 * Resolves a lucide icon displayName to an @animateicons/react animated icon
 * (self-animates on hover), falling back to the static lucide icon for the
 * few names the animated library doesn't cover.
 */
import { forwardRef } from 'react';
import type { IconHandle } from '@animateicons/react';
import {
  BanknoteIcon,
  BoxesIcon,
  ReceiptIcon,
  FileMinusIcon,
  CircleCheckIcon,
  UndoIcon,
  ActivityIcon,
  CalendarCheckIcon,
  CalendarClockIcon,
  CalendarDaysIcon,
  ChartColumnIcon,
  ChartPieIcon,
  ClipboardListIcon,
  FileTextIcon,
  FilterIcon,
  FlameIcon,
  GaugeIcon,
  GitBranchIcon,
  InboxIcon,
  LayoutDashboardIcon,
  ListChecksIcon,
  MegaphoneIcon,
  PlusIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TrendingUpIcon,
  UsersIcon,
  WorkflowIcon,
  ZapIcon,
} from '@animateicons/react/lucide';

const MAP = {
  Banknote: BanknoteIcon,
  Boxes: BoxesIcon,
  Receipt: ReceiptIcon,
  FileMinus: FileMinusIcon,
  CircleCheck: CircleCheckIcon,
  Undo2: UndoIcon,
  Activity: ActivityIcon,
  CalendarCheck: CalendarCheckIcon,
  CalendarClock: CalendarClockIcon,
  CalendarDays: CalendarDaysIcon,
  ChartColumn: ChartColumnIcon,
  ChartPie: ChartPieIcon,
  ClipboardList: ClipboardListIcon,
  FileText: FileTextIcon,
  Funnel: FilterIcon,
  Flame: FlameIcon,
  Gauge: GaugeIcon,
  GitBranch: GitBranchIcon,
  Inbox: InboxIcon,
  LayoutDashboard: LayoutDashboardIcon,
  ListChecks: ListChecksIcon,
  Megaphone: MegaphoneIcon,
  Plus: PlusIcon,
  Settings: SettingsIcon,
  ShieldCheck: ShieldCheckIcon,
  TrendingUp: TrendingUpIcon,
  Users: UsersIcon,
  Workflow: WorkflowIcon,
  Zap: ZapIcon,
};

export const AnimatedIcon = forwardRef<
  IconHandle,
  { name?: string; size?: number; className?: string }
>(function AnimatedIcon({ name, size = 16, className }, ref) {
  const C = name && name in MAP ? MAP[name as keyof typeof MAP] : undefined;
  if (!C) return null;
  return <C ref={ref} size={size} className={className} />;
});
