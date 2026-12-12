import type { CSSProperties, ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Button } from '../button/Button';
import { DatePicker } from '../date-picker/DatePicker';
import { Field } from '../field/Field';
import { FileUpload } from '../file-upload/FileUpload';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { internalIcons } from './icons';

/**
 * One ink and one stroke for a light bordered control (#932, design principle 8): the controls the check
 * `e2e/control-ink.spec.ts` reads, at rest and disabled, on the three backgrounds a secondary Button is drawn on.
 * Adding a control to the check takes two steps (TSDoc of `e2e/helpers/control-ink.ts`): a cell here, with the test
 * id `ink-<case>-<background>` (and `ink-<case>-disabled-<background>` for its disabled twin), and one entry in
 * `CONTROL_INK_CASES`. The controls that live in an overlay (ConfirmDialog, Toast, the save bar error panel, the Pro
 * RebaseNotice) are read in their own stories.
 */
const meta: Meta = {
  title: 'Internal/ControlInk',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj;

// Inline styles: the stories are not scanned by Tailwind.
const BACKGROUNDS = [
  ['surface', 'var(--color-rop-surface)'],
  ['subtle', 'var(--color-rop-surface-subtle)'],
  ['selected', 'var(--color-rop-primary-subtle)'],
] as const;
type Background = (typeof BACKGROUNDS)[number][0];

const COLUMNS: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
  fontFamily: 'var(--font-rop-sans)',
  color: 'var(--color-rop-text)',
};
const COLUMN: CSSProperties = { padding: 16, display: 'grid', gap: 12, alignContent: 'start', minWidth: 0 };
const ROW: CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 };
const HEADING: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600 };
const CAPTION: CSSProperties = { margin: 0, fontSize: 12, color: 'var(--color-rop-text-muted)' };

function Row({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div style={{ display: 'grid', gap: 4 }}>
      <p style={CAPTION}>{caption}</p>
      <div style={ROW}>{children}</div>
    </div>
  );
}

/** The cells of one background: every control at rest, then its disabled twin. */
function Column({ bg }: { bg: Background }) {
  const id = (name: string) => `ink-${name}-${bg}`;
  const off = (name: string) => `ink-${name}-disabled-${bg}`;
  return (
    <section style={{ ...COLUMN, background: BACKGROUNDS.find(([name]) => name === bg)![1] }} aria-label={`On ${bg}`}>
      <h2 style={HEADING}>{bg === 'selected' ? 'On a selected row' : bg === 'subtle' ? 'On surface-subtle' : 'On surface'}</h2>
      <Row caption="Text sizes">
        <Button size="sm" leadingIcon={internalIcons.check} data-testid={id('sm')}>
          Small
        </Button>
        <Button size="md" leadingIcon={internalIcons.check} data-testid={id('md')}>
          Medium
        </Button>
        <Button size="lg" trailingIcon={internalIcons.check} data-testid={id('lg')}>
          Large
        </Button>
      </Row>
      <Row caption="Icon only">
        <Button size="icon-xs" aria-label="Close" data-testid={id('icon-xs')}>
          {internalIcons.close}
        </Button>
        <Button size="icon-sm" aria-label="Close" data-testid={id('icon-sm')}>
          {internalIcons.close}
        </Button>
        <Button size="icon-md" aria-label="Close" data-testid={id('icon-md')}>
          {internalIcons.close}
        </Button>
      </Row>
      <Row caption="Inline and as a link">
        <span>
          Totals are{' '}
          <Button size="inline" data-testid={id('inline')}>
            recalculated
          </Button>{' '}
          on save.
        </span>
        <Button asChild data-testid={id('as-child')}>
          <a href="#ink">Open record</a>
        </Button>
      </Row>
      <Row caption="Built on the secondary">
        <MenuTriggerCase testId={id('menu-trigger')} />
        <div style={{ width: 220 }} data-testid={id('date-picker')}>
          <Field label="Due date">
            <DatePicker locale="en-US" />
          </Field>
        </div>
        <Field label="Attachments">
          <FileUpload locale="en" data-testid={id('file-upload')} />
        </Field>
        <Field label="Signed contract" state="forced" stateReason="Decided by the framework agreement.">
          <FileUpload locale="en" data-testid={id('file-upload-forced')} />
        </Field>
      </Row>
      <Row caption="Disabled">
        <Button disabled leadingIcon={internalIcons.check} data-testid={off('md')}>
          Medium
        </Button>
        <Button disabledReason="Select a record first." leadingIcon={internalIcons.check} data-testid={off('reason')}>
          With a reason
        </Button>
        <Button size="icon-md" disabled aria-label="Close" data-testid={off('icon-md')}>
          {internalIcons.close}
        </Button>
        <Button asChild disabled data-testid={off('as-child')}>
          <a href="#ink">Open record</a>
        </Button>
        <Field label="Attachments" state="disabled">
          <FileUpload locale="en" data-testid={off('file-upload')} />
        </Field>
      </Row>
    </section>
  );
}

function MenuTriggerCase({ testId }: { testId: string }) {
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button trailingIcon={internalIcons.info} data-testid={testId}>
          Actions
        </Button>
      </MenuTrigger>
      <MenuContent>
        <MenuItem>Duplicate</MenuItem>
      </MenuContent>
    </Menu>
  );
}

export const Matrix: Story = {
  tags: ['visual'],
  render: () => (
    <div style={COLUMNS}>
      {BACKGROUNDS.map(([bg]) => (
        <Column key={bg} bg={bg} />
      ))}
    </div>
  ),
  // The rule itself on one control: the border of the secondary is the colour of its label, and a disabled one is grey.
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByTestId('ink-md-surface');
    const style = getComputedStyle(button);
    await expect(style.borderTopColor).toBe(style.color);
    await expect(style.borderTopWidth).toBe('1px');
    const disabled = getComputedStyle(canvas.getByTestId('ink-md-disabled-surface'));
    await expect(disabled.borderTopColor).toBe(disabled.color);
    await expect(disabled.color).not.toBe(style.color);
  },
};
