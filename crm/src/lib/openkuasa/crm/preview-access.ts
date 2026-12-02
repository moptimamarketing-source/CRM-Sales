// ============================================================
// Server-side gate for the OpenKuasa preview pages (CRM pilot).
//
// The pilot copies OpenKuasa screens into CRM under /preview/openkuasa/*
// so the owner can compare them with the originals before anything
// replaces a page staff use. Only owners and admins may open them.
//
// Signed-out callers are sent to /login. Signed-in callers below admin
// get the normal 404, so the preview's existence is not advertised to
// agents and viewers. middleware.ts also lists /preview as protected;
// this check is the one that enforces the role.
//
// Server-only: requireRole reads cookies through the SSR client.
// ============================================================

import { notFound, redirect } from "next/navigation";

import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  type AccountContext,
} from "@/lib/auth/account";
import { hasMinRole, type AccountRole } from "@/lib/auth/roles";

/** Lowest role that may open an OpenKuasa preview page. */
export const OPENKUASA_PREVIEW_MIN_ROLE: AccountRole = "admin";

/** True when `role` may open the OpenKuasa preview pages. */
export function canOpenOpenKuasaPreview(role: AccountRole): boolean {
  return hasMinRole(role, OPENKUASA_PREVIEW_MIN_ROLE);
}

/**
 * Call at the top of every preview page or layout. Returns the caller's
 * account context (RLS-scoped Supabase client included) when allowed;
 * otherwise redirects to /login or renders the 404 page.
 */
export async function requireOpenKuasaPreviewAccess(): Promise<AccountContext> {
  try {
    return await requireRole(OPENKUASA_PREVIEW_MIN_ROLE);
  } catch (err) {
    if (err instanceof UnauthorizedError) redirect("/login");
    if (err instanceof ForbiddenError) notFound();
    throw err;
  }
}
