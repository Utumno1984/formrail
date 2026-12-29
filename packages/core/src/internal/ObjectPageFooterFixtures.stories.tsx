// Internal fixture for the actions of the Object Page footer (e2e/object-page-footer.spec.ts): labels that do and
// do not fit the bar, children that are not buttons, a message. Not exported from the package, not a documented story,
// not photographed.
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { Button } from '../button/Button';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';

const buttons = (...labels: string[]) => sized([], ...labels);

/** The same, each button with the `className` an app gives it (by position). */
const sized = (classNames: string[], ...labels: string[]) =>
  labels.map((label, i) => (
    <Button key={label} className={classNames[i]} variant={i === labels.length - 1 ? 'primary' : 'secondary'}>
      {label}
    </Button>
  ));

// The app's own utilities, in the `utilities` layer of a Tailwind app, after the layers of the library. The stylesheet
// of the library has no class that only a story uses (stories are not scanned).
const BREAKPOINTS = { sm: '40rem', md: '48rem', lg: '64rem', xl: '80rem', '2xl': '96rem' };
const APP_CSS = `@layer utilities { .w-40 { width: 10rem } .w-full { width: 100% } ${Object.entries(BREAKPOINTS)
  .map(([name, min]) => {
    // A class that starts with a digit is escaped by its code point.
    const prefix = name.replace(/^2/, '\\32 ');
    return `@media (min-width: ${min}) { .${prefix}\\:w-40 { width: 10rem } .${prefix}\\:w-auto { width: auto } }`;
  })
  .join(' ')} }`;

const SETS: Record<string, ReactNode> = {
  one: buttons('Submit'),
  two: buttons('Reject', 'Approve'),
  three: buttons('Skip', 'Reject', 'Approve'),
  large: (
    <>
      <Button size="lg" variant="secondary">
        Reject
      </Button>
      <Button size="lg" variant="primary">Approve</Button>
    </>
  ),
  long: buttons('Reject', 'Approve and schedule payment'),
  longer: buttons('Reject', 'Approve this record and schedule its payment for the next working day'),
  five: buttons('Request more information', 'Put on hold', 'Reject', 'Forward', 'Approve and schedule payment'),
  mixed: (
    <>
      <a href="#terms">Terms of the agreement</a>
      <Button variant="secondary" disabledReason="Only the owner can reject this record">
        Reject this record
      </Button>
      <Button variant="secondary" size="icon-md" aria-label="More">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="2" />
        </svg>
      </Button>
      <Button variant="primary">Approve and pay</Button>
    </>
  ),
  // Widths of the app's own.
  full: sized(['w-full', 'w-full'], 'Reject', 'Approve and schedule payment'),
  fullPhoneOnly: sized(['w-full sm:w-40', 'w-full sm:w-auto'], 'Reject', 'Approve'),
  // The first action: `w-full` below a breakpoint, a fixed width from it on (`full-sm` to `full-2xl`). Beside a plain
  // `w-full` one: two actions with the same width would get it also with the rule wrongly applied to both.
  ...Object.fromEntries(
    Object.keys(BREAKPOINTS).map((name) => [`full-${name}`, sized([`w-full ${name}:w-40`, 'w-full'], 'Reject', 'Approve')]),
  ),
  fullMdAuto: sized(['w-full md:w-auto', 'w-full md:w-auto'], 'Reject', 'Approve and schedule payment'),
  fullLonger: sized(['w-full', 'w-full'], 'Reject', 'Approve this record and schedule its payment for the next working day'),
  // The breakpoint width first in the class list, on a child that is not a button.
  xlFirst: (
    <>
      <a href="#terms" className="xl:w-40 w-full">
        Terms
      </a>
      <Button className="w-full" variant="primary">
        Approve
      </Button>
    </>
  ),
  fixed: sized(['w-40', 'min-w-32'], 'Reject', 'Approve'),
  // A child of the app's own that truncates its text: it needs to be narrower than that text.
  truncated: (
    <>
      <div>
        <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {'Last saved by the night import. '.repeat(6)}
        </span>
      </div>
      <Button variant="primary">Approve</Button>
    </>
  ),
};

interface Args {
  actions: string;
  visible: boolean;
  message: string;
  messageTone: 'error' | 'info';
}

const meta = {
  title: 'Internal/ObjectPageFooterFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen' },
  argTypes: {
    actions: { control: 'select', options: Object.keys(SETS) },
    visible: { control: 'boolean' },
    message: { control: 'text' },
    messageTone: { control: 'radio', options: ['error', 'info'] },
  },
} satisfies Meta<Args>;

export default meta;

export const Actions: StoryObj<Args> = {
  args: { actions: 'long', visible: true, message: '', messageTone: 'error' },
  render: ({ actions, visible, message, messageTone }) => (
    <div style={{ height: '100dvh' }}>
      <style>{APP_CSS}</style>
      <ObjectPage>
        <ObjectPageHeader title="Record 42" />
        <ObjectPageFooter visible={visible} message={message} messageTone={messageTone}>
          {SETS[actions]}
        </ObjectPageFooter>
        <ObjectPageSection id="general" title="General">
          <div style={{ height: 900 }}>General</div>
          <Field label="Last field">
            <Input />
          </Field>
        </ObjectPageSection>
      </ObjectPage>
    </div>
  ),
};
