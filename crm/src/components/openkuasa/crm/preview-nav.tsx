// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/components/app/secondary-nav.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: retain the source nav links and hover styling in a compact shared preview nav; add a Sales group; omit product shell, badges and collapse controls.

'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useIconHover } from '@animateicons/react';
import { AnimatedIcon } from '@/components/openkuasa/ui/animated-icon';
import { cn } from '@/lib/utils';

/** A nav row whose icon animates when the whole row is hovered. */
function NavItemLink({
  href,
  active,
  name,
  label,
}: {
  href: string;
  active: boolean;
  name?: string;
  label: string;
}) {
  const { ref, triggerProps } = useIconHover();
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      {...triggerProps}
      className={cn(
        'text-muted-foreground hover:bg-accent hover:text-accent-foreground flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
        active && 'bg-accent text-accent-foreground'
      )}
    >
      <AnimatedIcon ref={ref} name={name} size={16} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

export function PreviewNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="CRM preview"
      className="mx-auto flex w-full max-w-7xl flex-wrap gap-1 px-4 pt-5 sm:px-6 sm:pt-6"
    >
      {[
        { path: 'overview', label: 'Overview', icon: 'LayoutDashboard' },
        { path: 'contacts', label: 'Contacts', icon: 'Users' },
        { path: 'deals', label: 'Deals', icon: 'TrendingUp' },
        { path: 'lead-forms', label: 'Lead Forms', icon: 'FileText' },
        { path: 'appointments', label: 'Appointments', icon: 'CalendarCheck' },
        { path: 'calendar', label: 'Calendar', icon: 'CalendarDays' },
        { path: 'broadcasts', label: 'Broadcasts', icon: 'Megaphone' },
        { path: 'automations', label: 'Automations', icon: 'Zap' },
        { path: 'settings', label: 'Settings', icon: 'Settings' },
      ].map(({ path, label, icon }) => {
        const href = `/preview/openkuasa/${path}`;
        return (
          <NavItemLink
            key={path}
            href={href}
            active={pathname === href}
            name={icon}
            label={label}
          />
        );
      })}
      <div role="group" aria-label="Sales" className="flex w-full flex-wrap items-center gap-1 border-t pt-2 mt-1">
        <span className="px-2.5 text-xs font-semibold text-muted-foreground">Sales</span>
        {[
          { path: 'billings', label: 'Billings', icon: 'Receipt' },
          { path: 'products', label: 'Products', icon: 'Boxes' },
          { path: 'customers', label: 'Customers', icon: 'Users' },
          { path: 'quotations', label: 'Quotations', icon: 'FileText' },
          { path: 'invoices', label: 'Invoices', icon: 'FileText' },
          { path: 'credit-notes', label: 'Credit Notes', icon: 'FileMinus' },
          { path: 'payments-in', label: 'Payments In', icon: 'Banknote' },
          { path: 'refunds', label: 'Refunds', icon: 'Undo2' },
        ].map(({ path, label, icon }) => {
          const href = `/preview/openkuasa/${path}`;
          return <NavItemLink key={path} href={href} active={pathname === href} name={icon} label={label} />;
        })}
      </div>
    </nav>
  );
}
