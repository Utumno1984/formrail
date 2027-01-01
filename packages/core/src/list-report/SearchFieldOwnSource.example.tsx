import { useRef, useState } from 'react';
import { SearchField } from '@formrail/core';

const NAMES = ['Amber Plan', 'Café Report', 'Delta Summary'];

export function OwnSearchSource() {
  const [searchDraft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  // The ref holds the text as soon as it is set, before React renders again.
  const latest = useRef('');
  const table = {
    searchDraft,
    setSearchDraft: (next: string) => {
      latest.current = next;
      setDraft(next);
    },
    commitSearch: () => setQuery(latest.current),
  };
  const found = NAMES.filter((name) => name.toLowerCase().includes(query.toLowerCase()));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <SearchField table={table} label="Search names" />
      <ul aria-label="Names">
        {found.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </div>
  );
}
