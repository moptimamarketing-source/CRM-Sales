import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { parseSweepResult } from '@/lib/leads/automation'

/**
 * POST /api/leads/sweep — run the lead automation sweep now, for the
 * caller's own account only. Admins only.
 *
 * Lets an admin see the rules work without waiting for the scheduler
 * (and lets a local setup with no scheduler use them at all). The sweep
 * function is not executable by signed-in users directly, so the role
 * is checked here and the call is made with the service role, pinned to
 * the caller's account id.
 */
export async function POST() {
  try {
    const { accountId } = await requireRole('admin')
    const { data, error } = await supabaseAdmin().rpc('run_lead_automation_sweep', {
      p_account_id: accountId,
    })
    if (error) {
      console.error('[leads/sweep] sweep failed:', error.message)
      return NextResponse.json({ error: 'Sweep failed' }, { status: 500 })
    }
    return NextResponse.json(parseSweepResult(data))
  } catch (err) {
    return toErrorResponse(err)
  }
}
