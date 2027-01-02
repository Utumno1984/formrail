import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState, type ReactElement, type ReactNode, type SVGProps } from 'react';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { Checkbox } from '../checkbox/Checkbox';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { internalIcons } from '../internal/icons';
import { Text } from '../typography/Text';
import { Button, type ButtonIconSize, type ButtonProps, type ButtonSize, type ButtonTextSize, type ButtonVariant } from './Button';

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger'];
const TEXT_SIZES: ButtonTextSize[] = ['sm', 'md', 'lg', 'inline'];
const ICON_SIZES: ButtonIconSize[] = ['icon-xs', 'icon-sm', 'icon-md'];

const STATUSES: ButtonProps['actionStatus'][] = [undefined, 'idle', 'pending', 'success', 'error', 'partial'];

const saveIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round">
    <path d="M5 4h11l4 4v12H4V5zM8 4v5h7V4M8 20v-6h8v6" />
  </svg>
);

const bell = 'M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4';
const bellIcon = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={bell} />
  </svg>
);
const bellOnIcon = (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={bell} />
  </svg>
);

const meta = {
  title: 'Primitives/Button',
  component: Button,
  parameters: { layout: 'padded' },
  argTypes: {
    variant: { control: 'radio', options: VARIANTS },
    // `size`, `aria-label`, `aria-labelledby`: from the TSDoc of the union members (react-docgen-typescript).
    // `disabled` and `onClick` are inherited `<button>` attributes (not in the docgen): described here.
    size: { control: 'select', options: [...TEXT_SIZES, ...ICON_SIZES] },
    disabled: {
      control: 'boolean',
      description: 'Native `disabled`: not focusable, no click. With `asChild` it becomes `aria-disabled` and a blocked click.',
      table: { defaultValue: { summary: 'false' } },
    },
    onClick: { description: 'Click handler. Not called while the button is disabled.' },
    // `disabledReason`: its description comes from the TSDoc of `ButtonProps`.
    disabledReason: { control: 'text' },
    actionStatus: { control: 'radio', options: STATUSES },
    // Needs a single element child: not a Control (a text child would throw). See the AsLink story.
    asChild: { control: false },
    leadingIcon: { control: false },
    trailingIcon: { control: false },
    pressed: { control: 'inline-radio', options: [undefined, false, true] },
    pressedIcon: { control: false },
    labelDisplay: { control: 'inline-radio', options: ['visible', 'auto'] },
    children: { control: 'text' },
  },
  args: { variant: 'secondary', size: 'md', disabled: false, disabledReason: '', children: 'Save', onClick: fn() },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Copy-paste example: a save toolbar with text buttons and an icon-only button named by aria-label. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('Button.example.tsx'),
};

/**
 * Controls: variant, size, disabled, label, `labelDisplay` (`auto`: an icon alone with a mouse and no touch screen), `actionStatus`, `pressed` (`undefined`: not a toggle; for a toggle pick `secondary` or `ghost`). The play function drives what the Controls toggle: a
 * click reaches the Actions panel while enabled, and a disabled button receives neither focus from
 * Tab nor clicks. With `actionStatus` set to `pending` the button keeps the focus and the click runs nothing.
 */
export const Playground: Story = {
  tags: ['playground'],
  args: { variant: 'primary', children: 'Save', leadingIcon: saveIcon },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Save' });
    await expect(button).toHaveAttribute('type', 'button');
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(args.actionStatus === 'pending' ? 0 : 1);
    await expect(button).toHaveFocus();
  },
};

/** Disabled: native `disabled`, skipped by Tab, a click does not invoke `onClick`. */
export const Disabled: Story = {
  args: { disabled: true, children: 'Unavailable' },
  render: (args) => (
    <div style={{ display: 'flex', gap: 8 }}>
      <Button {...args} />
      <Button variant="primary">After</Button>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Unavailable' })).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Unavailable' }));
    await expect(args.onClick).not.toHaveBeenCalled();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'After' })).toHaveFocus();
  },
};

/**
 * `disabledReason`: an unavailable action that says why. "Export" is `aria-disabled` but stays in the Tab order, is
 * described by the reason and shows it in a tooltip on hover, keyboard focus and tap. The play function reaches it
 * with Tab from "Select all", checks the name, the description and the open tooltip, then presses Enter and Space
 * and clicks it: the Actions panel stays empty. Clear the `disabledReason` control and "Export" works again.
 */
export const DisabledReason: Story = {
  tags: ['visual'],
  args: { variant: 'primary', children: 'Export', disabledReason: 'Select at least one record' },
  render: (args) => (
    <div style={{ display: 'flex', gap: 8, paddingTop: 48 }}>
      <Button variant="secondary">Select all</Button>
      <Button {...args} />
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const reason = args.disabledReason;
    if (!reason || !reason.trim() || args.disabled) return;
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const exportButton = canvas.getByRole('button', { name: 'Export' });
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Select all' })).toHaveFocus();
    await userEvent.tab();
    await expect(exportButton).toHaveFocus();
    await expect(exportButton).toHaveAttribute('aria-disabled', 'true');
    await expect(exportButton).not.toHaveAttribute('disabled');
    await expect(exportButton).toHaveAccessibleName('Export');
    await expect(exportButton).toHaveAccessibleDescription(reason);
    await expect(await page.findByRole('tooltip')).toHaveTextContent(reason);
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await expect(args.onClick).not.toHaveBeenCalled();
    await expect(exportButton).toHaveFocus();
  },
};

const toolIcon = (d: string) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);
const refreshIcon = toolIcon('M20 11a8 8 0 1 0-2 6M20 5v6h-6');
const printIcon = toolIcon('M7 9V4h10v5M7 17H4v-7h16v7h-3M7 14h10v6H7z');
const hideIcon = toolIcon('M4 4l16 16M10 6.2A9 9 0 0 1 21 12a14 14 0 0 1-2.4 3M6.5 7.5A14 14 0 0 0 3 12a9.6 9.6 0 0 0 13 5M10 10a3 3 0 0 0 4 4');

/**
 * `labelDisplay="auto"`: the tools of a page keep their label where a finger may need it, and become an icon with the label
 * in a hint where every pointer is a mouse or a trackpad. The form follows the input, not the width of the window: resize it
 * and nothing changes; emulate a phone and reload, and the text is there. The main action keeps its text always. The play
 * function reads the form first, then checks the hint (compact), or that there is none (text), and that a press runs the action.
 */
export const AdaptiveLabel: Story = {
  tags: ['visual'],
  args: { labelDisplay: 'auto', variant: 'secondary', leadingIcon: hideIcon, children: 'Hide values' },
  argTypes: { size: { control: 'radio', options: ['sm', 'md', 'lg'] }, asChild: { table: { disable: true } } },
  render: (args) => {
    const tool = { variant: args.variant, size: args.size, labelDisplay: args.labelDisplay, onClick: args.onClick } as ButtonProps;
    return (
      <div style={{ ...row, gap: 8, paddingTop: 48 }}>
        <Button {...args} />
        <Button {...tool} leadingIcon={refreshIcon}>
          Refresh
        </Button>
        <Button {...tool} leadingIcon={printIcon} disabledReason="Nothing to print yet">
          Print…
        </Button>
        <Button variant="primary" size={args.size as ButtonTextSize}>
          New order
        </Button>
      </div>
    );
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    const label = String(args.children);
    const button = canvas.getByRole('button', { name: label });
    const { width, height } = button.getBoundingClientRect();
    const compact = Math.abs(width - height) < 1;
    if (args.disabled || args.disabledReason) return;
    await userEvent.hover(button);
    if (compact) await expect(await page.findByRole('tooltip')).toHaveTextContent(label);
    await userEvent.unhover(button);
    await waitFor(() => expect(page.queryByRole('tooltip')).toBeNull());
    await userEvent.tab();
    await expect(button).toHaveFocus();
    if (compact) {
      await expect(await page.findByRole('tooltip')).toHaveTextContent(label);
      await expect(button).not.toHaveAccessibleDescription();
      await userEvent.keyboard('{Escape}');
    }
    await expect(page.queryByRole('tooltip')).toBeNull();
    await userEvent.keyboard('{Enter}');
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(page.queryByRole('tooltip')).toBeNull();
  },
};

/** Icon-only: the accessible name is mandatory (type error otherwise, `console.error` in dev). */
export const IconOnly: Story = {
  args: { size: 'icon-md', 'aria-label': 'Close', variant: 'ghost', children: internalIcons.close },
  argTypes: { children: { control: false }, size: { control: 'radio', options: ICON_SIZES } },
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getByRole('button', { name: 'Close' });
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

/** `asChild`: the `<a>` is rendered with the Button classes; no nested `<button>`. */
export const AsLink: Story = {
  args: { variant: 'primary', asChild: true },
  // The render supplies the `<a>` child, so the `children` text control would not reach the DOM.
  parameters: { controls: { exclude: ['children'] } },
  render: (args) => (
    <Button {...args}>
      <a href="#destination" onClick={(e) => e.preventDefault()}>
        Go to details
      </a>
    </Button>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const link = canvas.getByRole('link', { name: 'Go to details' });
    await expect(canvas.queryByRole('button')).toBeNull();
    await userEvent.click(link);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', alignContent: 'flex-start', gap: 12 } as const;

/**
 * Visual matrix: variants x text sizes (plus icons), the icon-only sizes, disabled and focus
 * states, `inline` inside a paragraph, a narrow container with a long label, and the accessible
 * name pitfall (two icon buttons whose names must differ).
 */
export const Overview: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'grid', gap: 24, maxWidth: 640, color: 'var(--color-rop-text)' }}>
      <section aria-label="Variants and sizes" style={{ display: 'grid', gap: 12 }}>
        {VARIANTS.map((variant) => (
          <div key={variant} style={{ display: 'grid', gap: 8 }}>
            <div style={row}>
              {(['sm', 'md', 'lg'] as const).map((size) => (
                <Button key={size} variant={variant} size={size} data-testid={`matrix-${variant}-${size}`}>
                  {variant} {size}
                </Button>
              ))}
              <Button variant={variant} leadingIcon={internalIcons.check} data-testid={`matrix-${variant}-lead`}>
                With icon
              </Button>
              <Button variant={variant} trailingIcon={internalIcons['chevron-down']} data-testid={`matrix-${variant}-trail`}>
                Menu
              </Button>
            </div>
            {/* Own row: wrapping the icon-only sizes into the text-button row above produced orphan
                lines with one or two stray icons once the container ran out of width (#35). */}
            <div style={row}>
              {ICON_SIZES.map((size) => (
                <Button key={size} variant={variant} size={size} aria-label={`Close ${variant} ${size}`}>
                  {internalIcons.close}
                </Button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section aria-label="Disabled and focus" style={row}>
        {VARIANTS.map((variant) => (
          <Button key={variant} variant={variant} disabled>
            {variant} disabled
          </Button>
        ))}
        <Button asChild disabled variant="primary">
          <a href="#x">Link disabled</a>
        </Button>
      </section>

      <section aria-label="Focus" style={{ ...row, overflow: 'hidden', width: 220, padding: 8, border: '1px dashed var(--color-rop-border)' }}>
        <Button data-testid="focus-target" variant="primary">
          Keyboard focus
        </Button>
        {/* Static picture of the keyboard focus indicator of a ghost button (same declaration as :focus-visible). */}
        <Button variant="ghost" style={{ outline: '2px solid currentColor', outlineOffset: -2 }}>
          Focus (baseline)
        </Button>
      </section>

      <section aria-label="Inline in text">
        <Text data-testid="inline-with">
          The document{' '}
          <Button size="inline" variant="ghost" data-testid="inline-button">
            needs a change
          </Button>{' '}
          before confirmation.
        </Text>
        <Text data-testid="inline-without">The document needs a change before confirmation.</Text>
      </section>

      <section aria-label="Consumer override" style={row}>
        {/* styles.css only contains the utilities the library uses. In a real app the host's own
            Tailwind build generates `h-12`; here that is simulated, in the same layer. */}
        <style>{'@layer rop.utilities { .h-12 { height: 3rem; } .h-8 { height: 2rem; } }'}</style>
        <Button className="h-8" data-testid="override-lower">
          Height h-8
        </Button>
        <Button className="h-12" data-testid="override-height">
          Height h-12
        </Button>
        <Button data-testid="no-override">Height md</Button>
      </section>

      <section aria-label="Long label" style={{ width: 160 }}>
        <Button size="sm" data-testid="long-label">
          A very long label that must wrap onto several lines without overflowing the button
        </Button>
      </section>

      <section aria-label="Accessible names" style={row}>
        <Button size="icon-sm" aria-label="Clear row selection">
          {internalIcons.close}
        </Button>
        <Button size="icon-sm" aria-label="Clear filter selection">
          {internalIcons.close}
        </Button>
        <Text variant="caption" as="span">
          Same icon, same effect on screen, different targets: the names must differ.
        </Text>
      </section>
    </div>
  ),
};

/**
 * `inline` in a container narrower than its label: the label never wraps (it stays one line tall)
 * and spills out of the button horizontally instead. Documented trade-off, covered by an e2e; not photographed.
 */
export const InlineNarrow: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div data-testid="narrow" style={{ width: 120, border: '1px dashed var(--color-rop-border)' }}>
      <Text>
        See{' '}
        <Button size="inline" variant="ghost" data-testid="narrow-inline">
          {'a very long inline label'}
        </Button>
      </Text>
    </div>
  ),
};

/**
 * Fixture for the `text-decoration` e2e (#115): inline with and without icons, every other size,
 * icon-only buttons and `asChild` links. Not photographed.
 */
export const TextDecoration: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={{ display: 'grid', gap: 12, color: 'var(--color-rop-text)' }}>
      <div style={row}>
        {(['sm', 'md', 'lg', 'inline'] as const).map((size) => (
          <Button key={size} size={size} variant="ghost" data-testid={`deco-${size}`}>
            {size} label
          </Button>
        ))}
      </div>
      <div style={row}>
        <Button size="inline" variant="ghost" leadingIcon={internalIcons.check} data-testid="deco-inline-lead">
          Inline lead
        </Button>
        <Button
          size="inline"
          variant="ghost"
          trailingIcon={internalIcons['chevron-down']}
          data-testid="deco-inline-trail"
        >
          Inline trail
        </Button>
      </div>
      <div style={row}>
        {ICON_SIZES.map((size) => (
          <Button key={size} size={size} variant="ghost" aria-label={`Close ${size}`} data-testid={`deco-${size}`}>
            {internalIcons.close}
          </Button>
        ))}
      </div>
      <div style={row}>
        <Button asChild size="inline" variant="ghost">
          <a href="#target" data-testid="deco-aschild-inline">
            Inline link
          </a>
        </Button>
        <Button asChild size="md" variant="ghost">
          <a href="#target" data-testid="deco-aschild-md">
            Medium link
          </a>
        </Button>
      </div>
    </div>
  ),
};

type FocusSize = Exclude<ButtonSize, 'inline'>;
const FOCUS_SIZES: FocusSize[] = ['sm', 'md', 'lg', ...ICON_SIZES];

interface FocusStateArgs {
  variant: ButtonVariant;
  size: FocusSize;
  ariaDisabled: boolean;
  onClick: () => void;
}

/** A Button with a text label, or an icon and an `aria-label` on the icon-only sizes. */
function FocusSample({ size, label, ...props }: Omit<ButtonProps, 'size'> & { size: FocusSize; label: string }) {
  const icon = size.startsWith('icon-');
  const own = { ...props, size, 'aria-label': icon ? label : undefined, children: icon ? internalIcons.check : label };
  return <Button {...(own as ButtonProps)} />;
}

/** The offset of the focus line of each family (`internal/focus-ring.ts`). */
const focusOffset = ({ variant, size, ariaDisabled }: FocusStateArgs) =>
  ariaDisabled || variant === 'secondary' || variant === 'ghost' ? '-2px' : size === 'icon-xs' ? '-3px' : '-4px';

/** Pressed, or open (its menu is showing): a transparent or icon-only button is a plate in the colour of its content, a danger icon too. */
export const PressedState: Story = {
  tags: ['visual', 'visual-focus'],
  parameters: { controls: { disable: true } },
  render: () => {
    const danger = { color: 'var(--color-rop-error)' };
    return (
      <div style={row}>
        <Button size="icon-md" aria-label="At rest">
          {internalIcons.close}
        </Button>
        <Button size="icon-md" aria-label="Open" aria-haspopup="menu" data-state="open">
          {internalIcons.close}
        </Button>
        <Button size="icon-md" aria-label="Open with the focus" aria-haspopup="menu" data-state="open" data-visual-focus="">
          {internalIcons.close}
        </Button>
        <Button variant="ghost" size="icon-md" aria-label="Danger at rest" style={danger}>
          {internalIcons.close}
        </Button>
        <Button variant="ghost" size="icon-md" aria-label="Danger open" style={danger} aria-haspopup="menu" data-state="open">
          {internalIcons.close}
        </Button>
        <Button variant="ghost">Columns</Button>
        <Button variant="ghost" aria-haspopup="menu" data-state="open">
          Columns open
        </Button>
      </div>
    );
  },
};

/**
 * Keyboard focus inside the box: light buttons take a line in the focus colour, filled ones a white line inside the
 * fill, transparent and icon-only ones a line in the colour of their content, and a button unavailable with a reason
 * (`ariaDisabled`) the light line. The first button follows the Controls and is the one the visual test focuses; the
 * rows below show every variant and size for Tab. The play function tabs to it, checks the offset of its family and
 * presses Enter: `onClick` runs, unless `ariaDisabled` is on.
 */
export const FocusState: StoryObj<FocusStateArgs> = {
  tags: ['visual', 'visual-focus', 'visual-forced-colors'],
  args: { variant: 'primary', size: 'md', ariaDisabled: false, onClick: fn() },
  // Only the controls this story reads: the others of the page would control nothing here.
  parameters: { controls: { include: ['variant', 'size', 'ariaDisabled', 'onClick'] } },
  argTypes: {
    variant: { control: 'radio', options: VARIANTS },
    size: { control: 'select', options: FOCUS_SIZES },
    ariaDisabled: { control: 'boolean', description: 'Unavailable with a reason (`disabledReason`): `aria-disabled`, still a Tab stop.' },
    onClick: { description: 'Click handler. Not called while the button is unavailable.' },
  },
  render: (args) => (
    <div style={{ display: 'grid', gap: 16, paddingTop: 48 }}>
      <div style={row}>
        <FocusSample
          variant={args.variant}
          size={args.size}
          label="Approve"
          disabledReason={args.ariaDisabled ? 'Select at least one record' : undefined}
          onClick={args.onClick}
          data-testid="focus-marked"
          data-visual-focus=""
        />
      </div>
      {VARIANTS.map((variant) => (
        <div key={variant} style={row}>
          {FOCUS_SIZES.map((size) => (
            <FocusSample key={size} variant={variant} size={size} label={`${variant} ${size}`} data-testid={`focus-${variant}-${size}`} />
          ))}
        </div>
      ))}
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const marked = within(canvasElement).getByTestId('focus-marked');
    await userEvent.tab();
    await expect(marked).toHaveFocus();
    await expect(marked.matches(':focus-visible')).toBe(true);
    await expect(getComputedStyle(marked).outlineStyle).toBe('solid');
    await expect(getComputedStyle(marked).outlineOffset).toBe(focusOffset(args));
    await userEvent.keyboard('{Enter}');
    if (args.ariaDisabled) await expect(args.onClick).not.toHaveBeenCalled();
    else await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(marked).toHaveFocus();
  },
};

interface ToggleArgs {
  variant: 'secondary' | 'ghost';
  initiallyPressed: boolean;
  onClick: (pressed: boolean) => void;
}

/** One toggle as an app writes it: its own state, set in `onClick`. */
function FollowToggle({ variant, initiallyPressed, onClick }: ToggleArgs) {
  const [following, setFollowing] = useState(initiallyPressed);
  return (
    <div style={row}>
      <Button
        variant={variant}
        pressed={following}
        leadingIcon={bellIcon}
        pressedIcon={bellOnIcon}
        onClick={() => {
          setFollowing(!following);
          onClick(!following);
        }}
      >
        Follow
      </Button>
      <Button variant={variant}>Share</Button>
    </div>
  );
}

const TOGGLE_ROWS: { state: string; props: Partial<ButtonProps> }[] = [
  { state: 'Off', props: { pressed: false } },
  { state: 'On', props: { pressed: true } },
  { state: 'On, pending', props: { pressed: true, actionStatus: 'pending' } },
  { state: 'On, disabled', props: { pressed: true, disabled: true } },
];

// A narrow phone, or large text in a narrow frame: the columns no longer fit, so each state is a caption with its buttons below. `rem` in a
// container query follows the text size of the page, which a media query does not.
const TOGGLE_GRID_CSS = `
.rop-demo-toggle { container-type: inline-size; justify-self: stretch; }
.rop-demo-toggle > div { display: grid; grid-template-columns: repeat(4, auto); justify-content: start; align-items: center; gap: 12px 16px; }
.rop-demo-toggle > div > div { display: contents; }
@container (max-width: 21.25rem) {
  .rop-demo-toggle > div { display: flex; flex-wrap: wrap; }
  .rop-demo-toggle > div > span, .rop-demo-toggle > div > div > span { flex-basis: 100%; }
  .rop-demo-toggle [data-column] { display: none; }
}`;

/**
 * A toggle: `pressed` says whether it is on, `onClick` changes it. On, the button is a filled plate with its `pressedIcon`,
 * the same for `secondary`, `ghost` and icon-only; the label and the box never change. The first button works: the play
 * function turns it on and off again, and checks its name, icon, `aria-pressed` and box. Below, every state.
 */
export const Toggle: StoryObj<ToggleArgs> = {
  tags: ['visual', 'visual-focus', 'visual-forced-colors'],
  args: { variant: 'secondary', initiallyPressed: false, onClick: fn() },
  parameters: { controls: { include: ['variant', 'initiallyPressed', 'onClick'] } },
  argTypes: {
    variant: { control: 'radio', options: ['secondary', 'ghost'] },
    initiallyPressed: { control: 'boolean', description: 'Demo: the state the first button starts in.' },
    onClick: { description: 'Click handler: change `pressed` here.' },
  },
  render: (args) => (
    <div style={{ display: 'grid', gap: 24, justifyItems: 'start', color: 'var(--color-rop-text)' }}>
      <FollowToggle key={String(args.initiallyPressed)} {...args} />
      <style>{TOGGLE_GRID_CSS}</style>
      <div className="rop-demo-toggle">
        <div>
          <span data-column="" />
          {['secondary', 'ghost', 'icon'].map((title) => (
            <Text key={title} variant="caption" as="span" data-column="">
              {title}
            </Text>
          ))}
          {TOGGLE_ROWS.map(({ state, props }) => (
            <div key={state}>
              <Text variant="caption" as="span">
                {state}
              </Text>
              {(['secondary', 'ghost'] as const).map((variant) => (
                <Button key={variant} {...(props as object)} variant={variant} leadingIcon={bellIcon} pressedIcon={bellOnIcon}>
                  Follow
                </Button>
              ))}
              <Button {...(props as object)} size="icon-md" aria-label={`Follow, ${state}`} pressedIcon={bellOnIcon}>
                {bellIcon}
              </Button>
            </div>
          ))}
          <Text variant="caption" as="span">
            On, focused
          </Text>
          <Button pressed leadingIcon={bellIcon} pressedIcon={bellOnIcon} data-visual-focus="">
            Follow
          </Button>
        </div>
      </div>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const button = within(canvasElement).getAllByRole('button', { name: 'Follow' })[0]!;
    const box = () => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return [x, y, width, height].map(Math.round);
    };
    const filled = () => button.querySelector('svg')!.getAttribute('fill') !== 'none';
    const rest = box();
    const shows = async (pressed: boolean) => {
      await expect(button).toHaveAttribute('aria-pressed', String(pressed));
      await expect(button).toHaveAccessibleName('Follow');
      await expect(filled()).toBe(pressed);
      await expect(box()).toEqual(rest);
    };
    await shows(args.initiallyPressed);
    for (const pressed of [!args.initiallyPressed, args.initiallyPressed]) {
      await userEvent.click(button);
      await shows(pressed);
      await expect(args.onClick).toHaveBeenLastCalledWith(pressed);
    }
    await expect(args.onClick).toHaveBeenCalledTimes(2);
  },
};

const MATRIX_STATUSES: AsyncActionStatus[] = ['idle', 'pending', 'success', 'error', 'partial'];

/** One row per status, one column per size; the caption of a row is its status. */
function StatusGrid<S extends ButtonSize>({ sizes, render }: { sizes: S[]; render: (size: S, status: AsyncActionStatus) => ReactNode }) {
  return (
    // Tracks as wide as their buttons, so no label breaks, and rows of one height, so two grids side by side line up.
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `auto repeat(${sizes.length}, max-content)`,
        gridTemplateRows: '16px repeat(5, minmax(44px, auto))',
        justifyContent: 'space-between',
        alignItems: 'center',
        justifyItems: 'center',
        gap: 8,
        flex: '1 0 auto',
      }}
    >
      <span />
      {sizes.map((size) => (
        <Text key={size} variant="caption" as="span">
          {size}
        </Text>
      ))}
      {MATRIX_STATUSES.map((status) => (
        <div key={status} style={{ display: 'contents' }}>
          <Text variant="caption" as="span" style={{ justifySelf: 'start' }}>
            {status}
          </Text>
          {sizes.map((size) => (
            <div key={size}>{render(size, status)}</div>
          ))}
        </div>
      ))}
    </div>
  );
}

const matrixBlock = { display: 'grid', alignContent: 'start', gap: 12 } as const;
const matrixTitle = { margin: 0, font: '600 14px/20px var(--font-rop-sans)' } as const;
const matrixGrids = { display: 'flex', flexWrap: 'wrap', gap: 24 } as const;

function MatrixBlock({
  title,
  variant,
  label,
  icon,
  sizes = ['sm', 'md', 'lg'],
}: {
  title: string;
  variant: ButtonVariant;
  label: string;
  icon: ReactElement<SVGProps<SVGSVGElement>>;
  sizes?: ButtonTextSize[];
}) {
  return (
    <section aria-label={title} style={matrixBlock}>
      <h2 style={matrixTitle}>{title}</h2>
      <div style={matrixGrids}>
        <StatusGrid
          sizes={sizes}
          render={(size, status) => (
            <Button variant={variant} size={size} leadingIcon={icon} actionStatus={status}>
              {label}
            </Button>
          )}
        />
        <StatusGrid
          sizes={ICON_SIZES}
          render={(size, status) => (
            <Button variant={variant} size={size} aria-label={label} actionStatus={status}>
              {icon}
            </Button>
          )}
        />
      </div>
    </section>
  );
}

/**
 * `actionStatus`: the five statuses for each variant and size, icon-only included. In each row the buttons keep the box they
 * have at rest. "Approve" has a plain check of its own, which the circled check of a success stays apart from; `inline` sits
 * in a sentence.
 */
export const ActionStates: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div
      style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 440px), 1fr))', gap: 32, color: 'var(--color-rop-text)' }}
    >
      {VARIANTS.map((variant) => (
        <MatrixBlock key={variant} title={variant} variant={variant} label="Save" icon={saveIcon} />
      ))}
      {/* Two text sizes: three of "Approve" do not fit a phone. */}
      <MatrixBlock title="An action with a check of its own" variant="primary" label="Approve" icon={internalIcons.check} sizes={['sm', 'md']} />
      <section aria-label="Inline in a sentence" style={matrixBlock}>
        <h2 style={matrixTitle}>Inline in a sentence</h2>
        {MATRIX_STATUSES.map((status) => (
          <Text key={status}>
            The file was not sent.{' '}
            <Button size="inline" variant="ghost" leadingIcon={saveIcon} actionStatus={status}>
              Send again
            </Button>{' '}
            when ready ({status}).
          </Text>
        ))}
      </section>
    </div>
  ),
};

type Outcome = 'success' | 'error';

interface AsyncActionArgs {
  latencyMs: number;
  holdMs: number;
  outcome: Outcome;
  onSave: () => void;
  onSuccess: () => void;
  onError: () => void;
}

function AsyncActionDemo({ latencyMs, holdMs, outcome, onSave, onSuccess, onError }: AsyncActionArgs) {
  const [status, setStatus] = useState<AsyncActionStatus>('idle');
  const [message, setMessage] = useState('');
  const [fails, setFails] = useState(outcome === 'error');
  // The guard: from the first activation until the outcome, whatever has been rendered meanwhile.
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const save = () => {
    if (running.current) return;
    running.current = true;
    clearTimeout(timer.current);
    // Set at once: a delayed `pending` would leave the button open to a second activation.
    setStatus('pending');
    setMessage('');
    onSave();
    // Stands for the request.
    timer.current = setTimeout(() => {
      running.current = false;
      if (fails) {
        // The cross stays until the next run.
        setStatus('error');
        setMessage('The record was not saved. Try again.');
        onError();
      } else {
        setStatus('success');
        setMessage('Record saved.');
        onSuccess();
        timer.current = setTimeout(() => setStatus('idle'), holdMs);
      }
    }, latencyMs);
  };

  return (
    <div style={{ display: 'grid', gap: 16, justifyItems: 'start', color: 'var(--color-rop-text)' }}>
      <div style={{ ...row, padding: 8, border: '1px dashed var(--color-rop-border)' }}>
        <Text variant="caption" as="span">
          Demo
        </Text>
        <Checkbox checked={fails} onCheckedChange={setFails}>
          The next save fails
        </Checkbox>
      </div>
      <Button variant="primary" leadingIcon={saveIcon} actionStatus={status} onClick={save}>
        Save
      </Button>
      {/* The button announces nothing: the outcome is said here, in a region that is there from the start. */}
      <div role="status">
        <Text>{message}</Text>
      </div>
    </div>
  );
}

/** What tells one shape of the slot from another: its last path. */
const SHAPE_PATH: Record<AsyncActionStatus, string> = {
  idle: 'M5 4h11l4 4v12H4V5zM8 4v5h7V4M8 20v-6h8v6',
  pending: 'M12 3a9 9 0 0 1 9 9',
  success: 'm8 12.5 3 3 5-6',
  error: 'm9 9 6 6m0-6-6 6',
  partial: 'M12 10v5m0 2.5v.01',
};

/**
 * A button that runs an asynchronous action: `pending` is set at once, so a second click starts nothing; a success shows a
 * check for a moment, then the icon; a failure leaves a cross until the next run. The outcome is announced by a status
 * region, and the button never changes its name or its width. The play function runs one cycle of each outcome.
 */
export const AsyncAction: StoryObj<AsyncActionArgs> = {
  args: { latencyMs: 800, holdMs: 1500, outcome: 'success', onSave: fn(), onSuccess: fn(), onError: fn() },
  parameters: { controls: { include: ['latencyMs', 'holdMs', 'outcome', 'onSave', 'onSuccess', 'onError'] } },
  argTypes: {
    latencyMs: { control: { type: 'number', min: 0, step: 100 }, description: 'Demo: how long the request takes.' },
    holdMs: { control: { type: 'number', min: 0, step: 100 }, description: 'Demo: how long the check stays after a success.' },
    outcome: { control: 'radio', options: ['success', 'error'], description: 'Demo: the outcome of the first save.' },
    onSave: { control: false, description: 'Called once for each run.' },
    onSuccess: { control: false, description: 'Called when a run succeeds.' },
    onError: { control: false, description: 'Called when a run fails.' },
  },
  render: (args) => <AsyncActionDemo key={args.outcome} {...args} />,
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole('button', { name: 'Save' });
    const width = button.getBoundingClientRect().width;
    const shows = async (status: AsyncActionStatus) => {
      await waitFor(() => expect(button.querySelector(`path[d="${SHAPE_PATH[status]}"]`)).not.toBeNull(), {
        timeout: args.latencyMs + args.holdMs + 2000,
      });
      await expect(button).toHaveAccessibleName('Save');
      await expect(Math.abs(button.getBoundingClientRect().width - width)).toBeLessThanOrEqual(0.5);
    };
    const first = args.outcome;
    const second: Outcome = first === 'success' ? 'error' : 'success';
    let runs = 0;
    for (const outcome of [first, second]) {
      if (outcome !== first) await userEvent.click(canvas.getByRole('checkbox', { name: 'The next save fails' }));
      await userEvent.dblClick(button);
      runs += 1;
      await shows('pending');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await expect(args.onSave).toHaveBeenCalledTimes(runs);
      await shows(outcome);
      await expect(canvas.getByRole('status')).toHaveTextContent(outcome === 'success' ? 'Record saved.' : 'The record was not saved.');
      await expect(outcome === 'success' ? args.onSuccess : args.onError).toHaveBeenCalledTimes(1);
      if (outcome === 'success') await shows('idle');
    }
  },
};
