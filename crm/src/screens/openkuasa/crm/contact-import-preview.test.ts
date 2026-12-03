import { describe, expect, it } from 'vitest';
import { planContactImport } from '@/lib/openkuasa/crm/contact-writes';
import {
  guessMapping,
  IMPORT_FIELDS,
  parseCsv,
  planImport,
} from './contact-import-preview';

describe('Contacts import preview', () => {
  it('reads BOM, quoted commas, embedded newlines, CRLF and escaped quotes', () => {
    expect(
      parseCsv(
        '\uFEFFName,Phone,Company\r\n"Aina, Test",+60120001001,"Line 1\n""Line 2"""\r\n'
      )
    ).toEqual([
      ['Name', 'Phone', 'Company'],
      ['Aina, Test', '+60120001001', 'Line 1\n"Line 2"'],
    ]);
  });

  it.each([';', '\t'])('reads a %j-delimited export', (delimiter) => {
    expect(
      parseCsv(`Name${delimiter}Phone\nAina${delimiter}+60120001001`)
    ).toEqual([
      ['Name', 'Phone'],
      ['Aina', '+60120001001'],
    ]);
  });

  it('requires name and phone, accepts no email, and maps country, status and score', () => {
    expect(
      IMPORT_FIELDS.filter((field) => field.required).map((field) => field.key)
    ).toEqual(['firstName', 'phone']);
    const table = [
      ['Full name', 'WhatsApp', 'Country', 'Status', 'Lead score'],
      ['Aina Test', '+60120001001', 'MY', 'customer', '80'],
    ];
    const mapping = guessMapping(table[0]);
    expect(mapping).toMatchObject({
      firstName: 0,
      phone: 1,
      email: null,
      country: 2,
      status: 3,
      leadScore: 4,
    });
    const plan = planImport(table, mapping);
    expect(plan.rows).toEqual([
      {
        name: 'Aina Test',
        phone: '+60120001001',
        email: null,
        company: null,
        tags: [],
        country: 'MY',
        leadStatus: 'customer',
        leadScore: 80,
      },
    ]);
    expect(plan).toEqual(planContactImport(table, mapping));
  });

  it('agrees with CRM on duplicates, validation errors, empty rows and tag normalization', () => {
    const table = [
      ['First name', 'Last name', 'Phone', 'Email', 'Company', 'Tags'],
      ['Aina', 'Test', '+60 12000 1001', '', '', ' VIP, vip, Trial '],
      ['Duplicate', '', '60120001001', '', '', ''],
      ['Email', '', '60120001002', 'bad-email', '', ''],
      ['', '', '60120001003', '', '', ''],
      ['Phone', '', '12', '', '', ''],
      ['Long tag', '', '60120001004', '', '', 'x'.repeat(31)],
      [
        'Too many tags',
        '',
        '60120001005',
        '',
        '',
        Array.from({ length: 11 }, (_, i) => `tag${i}`).join(','),
      ],
      ['', '', '', '', '', ''],
      [
        'Farid',
        'Test',
        '60120001006',
        'FARID@EXAMPLE.TEST',
        'Company',
        'new   lead',
      ],
    ];
    const mapping = guessMapping(table[0]);
    const preview = planImport(table, mapping);
    expect(preview.rows).toHaveLength(2);
    expect(preview.skipped).toHaveLength(6);
    expect(preview).toEqual(planContactImport(table, mapping));
  });

  it.each([
    ['lead', '', 'lead', 0],
    [' Contacted ', '39.5', 'contacted', 40],
    ['Qualified', '99.4', 'qualified', 99],
    ['customer', '101', 'customer', 100],
    ['archived', '-5', 'archived', 0],
    ['New leads', 'NaN', 'lead', 0],
    ['Customers', 'Infinity', 'customer', 0],
    ['unknown', 'not a score', 'lead', 0],
    ['', '', 'lead', 0],
  ])(
    'matches CRM normalization for status %j and score %j',
    (status, score, leadStatus, leadScore) => {
      const table = [
        ['First name', 'Last name', 'Phone', 'Country code', 'Stage', 'Score'],
        [
          ' Aina ',
          ' Test ',
          '+60120001001',
          ' my ',
          String(status),
          String(score),
        ],
      ];
      const mapping = guessMapping(table[0]);
      const preview = planImport(table, mapping);
      expect(preview.rows[0]).toMatchObject({
        name: 'Aina Test',
        country: 'MY',
        leadStatus,
        leadScore,
      });
      expect(preview).toEqual(planContactImport(table, mapping));
    }
  );

  it('keeps blank countries for phone inference and rejects invalid country codes', () => {
    const table = [
      ['Name', 'Phone', 'Country'],
      ['Blank country', '+65120001001', ''],
      ['Invalid length', '+60120001002', 'MYS'],
      ['Invalid characters', '+60120001003', 'M1'],
      ['Valid country', '+60120001004', 'sg'],
    ];
    const mapping = guessMapping(table[0]);
    const preview = planImport(table, mapping);
    expect(preview.rows.map((row) => row.country)).toEqual([null, 'SG']);
    expect(preview.skipped).toEqual([
      { line: 3, reason: 'Use a two-letter country code, such as MY.' },
      { line: 4, reason: 'Use a two-letter country code, such as MY.' },
    ]);
    expect(preview).toEqual(planContactImport(table, mapping));
  });

  it('agrees with CRM on the 500-row limit and missing phone column', () => {
    const table = [
      ['Name', 'Phone'],
      ...Array.from({ length: 501 }, (_, i) => [
        `Person ${i}`,
        `6012${String(i).padStart(7, '0')}`,
      ]),
    ];
    const mapping = guessMapping(table[0]);
    expect(planImport(table, mapping)).toEqual(
      planContactImport(table, mapping)
    );
    expect(planImport(table, mapping).rows).toHaveLength(500);
    expect(() => planImport(table, { ...mapping, phone: null })).toThrow(
      'first name and phone'
    );
  });
});
