import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';

// Fixture of e2e/object-page-focus-not-obscured.spec.ts (#683): a save bar that grows while the user types. The
// field takes up to 3 characters; from the 4th the bar shows an error long enough to need its details button.

const ERROR =
  '1 invalid field. The reference is longer than the three characters the registry accepts: shorten it, or ask the registry to widen the code before saving the supplier.';

function GrowingSaveBarPage() {
  const [value, setValue] = useState('');
  return (
    <div style={{ height: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <ObjectPage>
        <ObjectPageHeader title="Supplier" />
        <ObjectPageSection id="details" title="Details">
          <div style={{ height: 600 }}>Other details of the supplier.</div>
          <Field label="Reference">
            <Input value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <div style={{ height: 600 }}>History of the supplier.</div>
        </ObjectPageSection>
        <ObjectPageFooter visible label="Save actions" message={value.length > 3 ? ERROR : undefined} messageTone="error">
          <Button variant="secondary">Cancel</Button>
          <Button variant="primary">Apply</Button>
        </ObjectPageFooter>
      </ObjectPage>
    </div>
  );
}

const meta: Meta = {
  title: 'Internal/GrowingSaveBarFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
  render: () => <GrowingSaveBarPage />,
};

export default meta;
/** No play function: the e2e tests type in it. */
export const Manual: StoryObj = {};
