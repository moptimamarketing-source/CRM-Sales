import { describe, expect, it } from 'vitest';
import {
  buildCloseReasons,
  buildFunnel,
  buildStaffRows,
  isColdStage,
  isTceStage,
  periodStart,
  type ReportLead,
  type ReportStage,
  type ReportStageEvent,
} from './report';
import { deriveResponseSamples } from '@/lib/ops/response-time';

// Rekaan sahaja: stage ikut draf Task 3 (belum muktamad).
const stages: ReportStage[] = [
  { id: 's1', name: 'Lead baru', color: '#000', position: 0 },
  { id: 's2', name: 'Dah berbual', color: '#000', position: 1 },
  { id: 's3', name: 'Intro / TCE ditempah', color: '#000', position: 2 },
  { id: 's4', name: 'Daftar', color: '#000', position: 3 },
  {
    id: 'cold',
    name: 'Sejuk / tutup',
    color: '#000',
    position: 4,
    is_cold_stage: true,
  },
];

const T0 = '2026-11-01T00:00:00Z';
const day = (n: number) =>
  new Date(Date.parse(T0) + n * 86_400_000).toISOString();

function lead(
  id: string,
  stage_id: string,
  assigned_to: string | null = null
): ReportLead {
  return { id, stage_id, assigned_to, created_at: T0 };
}

describe('stage rules', () => {
  it('finds cold and TCE stages by flag or name', () => {
    expect(isColdStage(stages[4])).toBe(true);
    expect(isColdStage({ ...stages[0], name: 'Sejuk' })).toBe(true);
    expect(isColdStage(stages[3])).toBe(false);
    expect(isTceStage(stages[2])).toBe(true);
    expect(isTceStage({ ...stages[2], name: 'Trial class' })).toBe(true);
    expect(isTceStage(stages[1])).toBe(false);
  });
});

describe('buildFunnel', () => {
  it('counts each lead at every step up to the furthest one it reached', () => {
    const leads = [
      lead('a', 's1'),
      lead('b', 's2'),
      lead('c', 's3'),
      lead('d', 's4'),
    ];
    const { steps, summary } = buildFunnel(stages, leads, []);
    expect(steps.map((s) => s.name)).toEqual([
      'Lead baru',
      'Dah berbual',
      'Intro / TCE ditempah',
      'Daftar',
    ]);
    expect(steps.map((s) => s.reached)).toEqual([4, 3, 2, 1]);
    expect(steps.map((s) => s.pctOfTop)).toEqual([100, 75, 50, 25]);
    expect(steps.map((s) => s.pctOfPrev)).toEqual([null, 75, 67, 50]);
    expect(steps[2].isTce).toBe(true);
    expect(summary).toMatchObject({
      leads: 4,
      cold: 0,
      open: 3,
      reachedTce: 2,
      registered: 1,
      leadToTcePct: 50,
      tceToRegisteredPct: 50,
      leadToRegisteredPct: 25,
      tceStageName: 'Intro / TCE ditempah',
      finalStageName: 'Daftar',
    });
  });

  it('keeps the furthest stage of a lead that later went cold', () => {
    const leads = [lead('a', 'cold')];
    const events: ReportStageEvent[] = [
      { deal_id: 'a', to_stage_id: 's1', created_at: day(0) },
      { deal_id: 'a', to_stage_id: 's3', created_at: day(2) },
      { deal_id: 'a', to_stage_id: 'cold', created_at: day(20) },
    ];
    const { steps, summary } = buildFunnel(stages, leads, events);
    expect(steps.map((s) => s.reached)).toEqual([1, 1, 1, 0]);
    expect(summary.cold).toBe(1);
    expect(summary.open).toBe(0);
    expect(summary.reachedTce).toBe(1);
    // Skipped "Dah berbual" counts as passed on the day TCE was reached.
    expect(steps[1].medianDaysToReach).toBe(2);
    expect(summary.medianDaysToTce).toBe(2);
  });

  it('does not move a lead backwards when it is dragged back a stage', () => {
    const leads = [lead('a', 's2')];
    const events: ReportStageEvent[] = [
      { deal_id: 'a', to_stage_id: 's3', created_at: day(1) },
      { deal_id: 'a', to_stage_id: 's2', created_at: day(2) },
    ];
    const { steps } = buildFunnel(stages, leads, events);
    expect(steps.map((s) => s.reached)).toEqual([1, 1, 1, 0]);
    expect(steps.map((s) => s.currentlyHere)).toEqual([0, 1, 0, 0]);
  });

  it('cold lead with no history still counts once at the first step', () => {
    const { steps, summary } = buildFunnel(stages, [lead('a', 'cold')], []);
    expect(steps[0].reached).toBe(1);
    expect(steps[1].reached).toBe(0);
    expect(summary.leadToRegisteredPct).toBe(0);
  });

  it('shows no TCE figures when no stage is named TCE', () => {
    const noTce = stages.map((s) =>
      s.id === 's3' ? { ...s, name: 'Kelas intro' } : s
    );
    const { summary } = buildFunnel(noTce, [lead('a', 's4')], []);
    expect(summary.reachedTce).toBeNull();
    expect(summary.leadToTcePct).toBeNull();
    expect(summary.registered).toBe(1);
  });

  it('handles no leads', () => {
    const { steps, summary } = buildFunnel(stages, [], []);
    expect(steps.every((s) => s.reached === 0 && s.pctOfTop === null)).toBe(
      true
    );
    expect(summary.leadToRegisteredPct).toBeNull();
  });
});

describe('buildStaffRows', () => {
  const people = [
    { id: 'p1', user_id: 'u1', full_name: 'Staf Satu', email: null },
    { id: 'p2', user_id: 'u2', full_name: 'Staf Dua', email: null },
    { id: 'p3', user_id: 'u3', full_name: null, email: 'tiga@contoh.test' },
  ];

  it('splits leads and replies by staff, with a no-owner row last', () => {
    const leads = [
      lead('a', 's4', 'p1'),
      lead('b', 's3', 'p1'),
      lead('c', 'cold', 'p2'),
      lead('d', 's1', null),
    ];
    const samples = deriveResponseSamples([
      {
        conversation_id: 'x',
        sender_type: 'customer',
        created_at: '2026-11-02T01:00:00Z',
      },
      {
        conversation_id: 'x',
        sender_type: 'agent',
        sender_id: 'u1',
        created_at: '2026-11-02T01:02:00Z',
      },
      {
        conversation_id: 'y',
        sender_type: 'customer',
        created_at: '2026-11-02T01:00:00Z',
      },
      {
        conversation_id: 'y',
        sender_type: 'agent',
        sender_id: 'u3',
        created_at: '2026-11-02T01:04:00Z',
      },
      {
        conversation_id: 'z',
        sender_type: 'customer',
        created_at: '2026-11-02T01:00:00Z',
      },
      {
        conversation_id: 'z',
        sender_type: 'bot',
        created_at: '2026-11-02T01:00:30Z',
      },
    ]);
    const rows = buildStaffRows(
      stages,
      leads,
      [],
      people,
      samples,
      undefined,
      'Tiada owner'
    );

    expect(rows.map((r) => r.name)).toEqual([
      'Staf Satu',
      'Staf Dua',
      'tiga@contoh.test',
      'Tiada owner',
    ]);
    const [one, two, three, none] = rows;
    expect(one).toMatchObject({
      leads: 2,
      reachedTce: 2,
      registered: 1,
      cold: 0,
      conversionPct: 50,
    });
    expect(one.response.answered).toBe(1);
    expect(two).toMatchObject({
      leads: 1,
      reachedTce: 0,
      registered: 0,
      cold: 1,
      conversionPct: 0,
    });
    expect(two.response.answered).toBe(0);
    // Replied but owns no lead: still listed so the reply is credited.
    expect(three).toMatchObject({ leads: 0, conversionPct: null });
    expect(three.response.answered).toBe(1);
    expect(none).toMatchObject({ profileId: null, leads: 1 });
  });
});

describe('buildCloseReasons', () => {
  it('groups presets, folds free text into other, counts blanks', () => {
    expect(
      buildCloseReasons([
        'registered',
        'registered',
        'Ibu pindah negeri',
        'notInterested',
        null,
      ])
    ).toEqual([
      { key: 'registered', count: 2 },
      { key: 'other', count: 1 },
      { key: 'notInterested', count: 1 },
      { key: null, count: 1 },
    ]);
  });
});

describe('periodStart', () => {
  it('returns undefined for all time', () => {
    const now = new Date('2026-12-03T00:00:00Z');
    expect(periodStart(0, now)).toBeUndefined();
    expect(periodStart(7, now)?.toISOString()).toBe('2026-11-26T00:00:00.000Z');
  });
});
