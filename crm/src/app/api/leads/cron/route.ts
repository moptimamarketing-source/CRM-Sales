import { NextResponse } from 'next/server'
import { authorizeCronRequest } from '@/lib/cron/auth'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { parseSweepResult } from '@/lib/leads/automation'

/**
 * GET /api/leads/cron — the lead automation sweep for every account
 * (migration 059): notify owners of follow-ups that fell due, give
 * silent leads a follow-up task, move long-silent leads to the cold
 * stage.
 *
 * Same scheduler contract as /api/automations/cron: `x-cron-secret`
 * (AUTOMATION_CRON_SECRET) or `Authorization: Bearer` (CRON_SECRET),
 * 503 until one is set. Every action in the sweep is guarded, so a
 * schedule of every 15–60 minutes is safe.
 */
export async function GET(request: Request) {
  const auth = authorizeCronRequest(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const { data, error } = await supabaseAdmin().rpc('run_lead_automation_sweep')
  if (error) {
    console.error('[leads/cron] sweep failed:', error.message)
    return NextResponse.json({ error: 'Sweep failed' }, { status: 500 })
  }
  return NextResponse.json(parseSweepResult(data))
}
