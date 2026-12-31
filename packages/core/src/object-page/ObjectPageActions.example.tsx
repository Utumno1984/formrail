import { useState } from 'react';
import { ObjectPage, ObjectPageActions, ObjectPageHeader, ObjectPageSection } from '@formrail/core';

export function RecordPage() {
  const [last, setLast] = useState('');
  // The primary action is always in view. The others go into "⋯" when the header is narrow, the lowest
  // `priority` first; a destructive one is always there.
  const items = [
    { id: 'approve', label: 'Approve', emphasis: 'primary' as const, onSelect: () => setLast('Approve') },
    { id: 'edit', label: 'Edit', priority: 1, onSelect: () => setLast('Edit') },
    { id: 'duplicate', label: 'Duplicate', onSelect: () => setLast('Duplicate') },
    {
      id: 'export',
      label: 'Export',
      disabledReason: 'Approve the record first',
      onSelect: () => setLast('Export'),
    },
    { id: 'delete', label: 'Delete…', tone: 'danger' as const, onSelect: () => setLast('Delete') },
  ];

  return (
    <div style={{ height: 320 }}>
      <ObjectPage>
        <ObjectPageHeader
          title="Record REC-0042"
          subtitle="Riverside warehouse"
          actions={<ObjectPageActions items={items} />}
        />
        <ObjectPageSection id="general" title="General">
          <p role="status">{last ? `Chosen: ${last}` : 'Choose an action'}</p>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  );
}
