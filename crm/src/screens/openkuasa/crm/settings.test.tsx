import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { CrmSettingsOverview } from '@/lib/openkuasa/crm/settings';
import { CrmSettingsView } from './settings';

vi.mock('@/components/openkuasa/ui/animated-icon', () => ({
  AnimatedIcon: () => null,
}));

const overview: CrmSettingsOverview = {
  companyName: 'Pilot workspace',
  registrationNo: '',
  members: 3,
  contacts: 26,
  pipelines: [{ id: 'sales', name: 'Sales', isDefault: true, stages: 5 }],
};

function render(current = overview, requireLostReason = true) {
  return renderToStaticMarkup(
    <CrmSettingsView
      overview={current}
      settings={{ requireLostReason }}
      saveRules={async () => ({ ok: true })}
      canExport
      exportLimit={50000}
    />
  );
}

describe('CRM settings view', () => {
  it('renders the live workspace, enabled rule form, pipelines and export', () => {
    const html = render();
    for (const text of [
      'Pilot workspace',
      '3 people have access to this workspace',
      '26 contacts in this workspace',
      '5 stages · the default for new deals',
      'Export contacts (CSV)',
      '50,000 contacts',
    ]) expect(html).toContain(text);
    expect(html).toMatch(/name="requireLostReason"[^>]*checked=""/);
    expect(html).toContain('type="submit"');
    expect(html).not.toContain('disabled=""');
    expect(html).toContain('href="/settings?tab=members"');
    expect(html).toContain('href="/preview/openkuasa/deals"');
    expect(html).not.toMatch(/My notifications|Connections|Kasturi|Chatbot|registration number|Reg\. no|Edit company|\/account\//);
  });

  it('preserves unknown counts and empty pipelines without inventing totals', () => {
    const html = render({ ...overview, contacts: null, members: null, pipelines: [] }, false);
    expect(html).toContain('Your contacts');
    expect(html).toContain('Some people have access');
    expect(html).toContain('No pipeline yet.');
    expect(html).toContain('Open Deals to set one up');
    expect(html).not.toMatch(/>0 contacts in this workspace|>0 people have|checked=""/);
  });

  it('shows a registration number only when present and reports a missing default', () => {
    const html = render({
      ...overview,
      registrationNo: '123456',
      pipelines: [{ ...overview.pipelines[0], isDefault: false }],
    });
    expect(html).toContain('Reg. no 123456');
    expect(html).toContain('No pipeline is marked as the default.');
  });
});
