import { Input, PageInfo, PageLayout, Title } from '@formrail/core';

const ITEMS = [
  { id: 'open', label: 'Open', value: 12 },
  { id: 'overdue', label: 'Overdue', value: 3 },
  // A string is shown as is; a number is formatted in `locale`.
  { id: 'total', label: 'Total', value: '€ 4,200' },
  // An absent value shows a dash, read as `labels.empty`.
  { id: 'updated', label: 'Last update', value: null },
];

export function ReportSummary() {
  return (
    <div style={{ display: 'grid', gap: 32 }}>
      {/* `flat` (the default): a line of running text, for a few short figures that support the title. */}
      <PageLayout title={<Title level={1}>Invoices</Title>} info={<PageInfo items={ITEMS} locale="en-US" />}>
        <p style={{ margin: 0 }}>The body of the page.</p>
      </PageLayout>
      {/* `cards`: one small card per figure, when the figures are what the user came to read. On a narrow
          container they stay on one line and scroll sideways, with a shade on each clipped side. */}
      <PageLayout
        title={<Title level={1}>Invoices</Title>}
        info={<PageInfo variant="cards" label="Invoice figures" items={ITEMS} locale="en-US" />}
        filters={<Input aria-label="Search invoices" placeholder="Search invoices" />}
      >
        <p style={{ margin: 0 }}>The body of the page.</p>
      </PageLayout>
    </div>
  );
}
