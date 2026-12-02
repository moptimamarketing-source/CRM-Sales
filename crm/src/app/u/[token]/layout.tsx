// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/app/layout.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: scope source fonts and tokens to the public unsubscribe page, without the signed-in preview guard or navigation.

import { Lexend, Geist_Mono } from 'next/font/google';
import './theme.css';

const lexend = Lexend({ variable: '--font-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-mono', subsets: ['latin'] });

export default function UnsubscribeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`ok-theme ok-public ${lexend.variable} ${geistMono.variable}`} lang="en">
      {children}
    </div>
  );
}
