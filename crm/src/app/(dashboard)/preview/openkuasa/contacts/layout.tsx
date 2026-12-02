// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/layout.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: scope fonts to the protected preview and share navigation across Overview, Contacts and Deals.

import { Lexend, Geist_Mono } from 'next/font/google';
import { requireOpenKuasaPreviewAccess } from '@/lib/openkuasa/crm/preview-access';
import { PreviewNav } from '@/components/openkuasa/crm/preview-nav';
import './theme.css';

const lexend = Lexend({ variable: '--font-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-mono', subsets: ['latin'] });

export default async function ContactsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireOpenKuasaPreviewAccess();
  return (
    <div
      className={`ok-theme ${lexend.variable} ${geistMono.variable}`}
      data-product="crm"
      lang="en"
    >
      <PreviewNav />
      {children}
    </div>
  );
}
