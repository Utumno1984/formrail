import { useState } from 'react';
import { ActionBar } from '@formrail/core';

export function RecordActions() {
  const [last, setLast] = useState('');
  // The bar takes the width of its container: make it narrower, and the actions that do not fit go into
  // "More actions", "Save" last. A destructive action is always in the menu.
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 480 }}>
      <ActionBar
        aria-label="Record actions"
        actions={[
          { id: 'save', label: 'Save', emphasis: 'primary', onSelect: () => setLast('Save') },
          { id: 'duplicate', label: 'Duplicate', onSelect: () => setLast('Duplicate') },
          { id: 'export', label: 'Export', emphasis: 'tertiary', onSelect: () => setLast('Export') },
          {
            id: 'publish',
            label: 'Publish',
            disabledReason: 'Save your changes first',
            onSelect: () => setLast('Publish'),
          },
          { id: 'delete', label: 'Delete…', tone: 'danger', onSelect: () => setLast('Delete') },
        ]}
      />
      <span role="status">{last ? `Chosen: ${last}` : ''}</span>
    </div>
  );
}
