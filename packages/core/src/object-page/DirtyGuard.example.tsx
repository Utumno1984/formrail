import { useState } from 'react';
import {
  Button,
  Field,
  Input,
  ObjectPage,
  ObjectPageHeader,
  ObjectPageSection,
  useDirtyGuard,
} from '@formrail/core';

const saved = 'Rossi Construction';

export function GuardedEditor() {
  const [name, setName] = useState(saved);
  const [left, setLeft] = useState(false);
  // While `when` is true, `guard(action)` asks first; Back/Forward and a reload are intercepted too.
  const { guard, dialog } = useDirtyGuard({ when: name !== saved });

  if (left) {
    return (
      <Button
        onClick={() => {
          setName(saved);
          setLeft(false);
        }}
      >
        Open the supplier again
      </Button>
    );
  }
  return (
    <div style={{ height: 320 }}>
      <ObjectPage sectionNavigation="none">
        {/* Your router's navigation goes inside `guard`: it runs at once when nothing is dirty. */}
        <ObjectPageHeader
          title={saved}
          back={{ label: 'Back to list', onNavigate: () => guard(() => setLeft(true)) }}
        />
        <ObjectPageSection id="general" title="General">
          <div style={{ display: 'grid', maxWidth: 420 }}>
            <Field label="Supplier name" name="name">
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
          </div>
        </ObjectPageSection>
      </ObjectPage>
      {/* The confirmation dialog: render it anywhere in the page. */}
      {dialog}
    </div>
  );
}
