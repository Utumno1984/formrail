import type { CSSProperties } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  FOCUS_RING_FILLED,
  FOCUS_RING_FILLED_XS,
  FOCUS_RING_INSET,
  FOCUS_RING_INSET_DEEP,
  FOCUS_RING_INSET_ERROR,
  FOCUS_RING_OUTSET,
} from '../internal/focus-ring';
import { storyControls } from '../internal/story-docs';

// One sample per ring variant of internal/focus-ring.ts, drawn with the real constants. The ring is keyboard-only, so the
// `play` function Tabs to each sample, asserts the computed colour, and then pins the ring it measured as an inline style:
// the samples keep their ring after the focus moves on, which is what the visual baseline photographs. The theming
// switch redeclares a light primary: the ring (the focus token) must not follow it.

type Surface = 'white' | 'subtle';

interface FocusDemoProps {
  primary: string;
  surface: Surface;
}

interface FocusDemoInternals {
  /** Marks the Inset sample with `data-visual-focus`: the visual test focuses it from the keyboard (`visual-focus`). */
  visualFocus?: boolean;
}

const SURFACE: Record<Surface, string> = { white: 'var(--color-rop-surface)', subtle: 'var(--color-rop-surface-subtle)' };

/** Black or white, whichever reads better on the given #rrggbb colour (WCAG relative luminance). */
function contrastOn(hex: string): string {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
  return lum > 0.179 ? '#1d2d3e' : '#ffffff';
}

const sample: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
  font: 'var(--font-rop-sans)',
  fontSize: 14,
  color: 'var(--color-rop-text)',
};

// The line of FOCUS_RING_INSET_DEEP without the focus.
const PINNED_TAB = `[data-ring='inset-deep'][data-pinned] { position: relative; }
  [data-ring='inset-deep'][data-pinned]::after { content: ''; position: absolute; inset: 3px; border-radius: var(--focus-rop-radius); outline: var(--focus-rop-width) solid var(--color-rop-focus); outline-offset: calc(var(--focus-rop-width) * -1); }`;

function FocusDemo({ primary, surface, visualFocus = false }: FocusDemoProps & FocusDemoInternals) {
  const vars = { '--color-rop-primary': primary, '--color-rop-primary-contrast': contrastOn(primary) } as CSSProperties;
  const filled: CSSProperties = { ...sample, background: 'var(--color-rop-primary)', color: 'var(--color-rop-primary-contrast)', border: '2px solid transparent', borderRadius: 8 };
  return (
    <div
      data-testid="focus-demo"
      style={{ ...vars, display: 'grid', gap: 20, padding: 24, maxWidth: 480, background: SURFACE[surface], color: 'var(--color-rop-text)', fontFamily: 'var(--font-rop-sans)' }}
    >
      <style>{PINNED_TAB}</style>
      <small>Primary: {primary}. The focus ring keeps its colour.</small>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
        <div
          tabIndex={0}
          role="textbox"
          aria-label="Inset"
          data-ring="inset"
          data-visual-focus={visualFocus || undefined}
          className={FOCUS_RING_INSET}
          style={{ ...sample, width: 120, height: 36, border: '1px solid var(--color-rop-border)', borderRadius: 8, background: 'var(--color-rop-surface)' }}
        >
          Inset
        </div>
        <div
          tabIndex={0}
          role="textbox"
          aria-label="Inset error"
          aria-invalid="true"
          data-ring="inset-error"
          className={FOCUS_RING_INSET_ERROR}
          style={{ ...sample, width: 120, height: 36, border: '1px solid var(--color-rop-error)', borderRadius: 8, background: 'var(--color-rop-surface)' }}
        >
          Error
        </div>
        <div tabIndex={0} role="button" aria-label="Filled" data-ring="filled" className={FOCUS_RING_FILLED} style={{ ...filled, width: 120, height: 40 }}>
          Filled
        </div>
        <div tabIndex={0} role="button" aria-label="Filled extra small" data-ring="filled-xs" className={FOCUS_RING_FILLED_XS} style={{ ...filled, width: 28, height: 28, borderRadius: 6 }}>
          xs
        </div>
        <div
          tabIndex={0}
          role="tab"
          aria-label="Deep"
          aria-selected="true"
          data-ring="inset-deep"
          className={FOCUS_RING_INSET_DEEP}
          style={{ ...sample, width: 100, height: 44, borderBottom: '2px solid var(--color-rop-primary)' }}
        >
          Tab
        </div>
        <div
          tabIndex={0}
          role="checkbox"
          aria-checked="false"
          aria-label="Outset"
          data-ring="outset"
          className={FOCUS_RING_OUTSET}
          style={{ ...sample, width: 20, height: 20, border: '1px solid var(--color-rop-text-muted)', borderRadius: 4, background: 'var(--color-rop-surface)' }}
        />
      </div>
    </div>
  );
}

const meta = {
  title: 'Foundations/Focus',
  // A verification and visual story of the internal ring constants, not a documented component: no Docs page (the
  // rule is documented in design principle 6, the overridable token in the core README's token table). The ring is a
  // 2px `outline` under `:focus-visible`, coloured by `--color-rop-focus`, which does not
  // follow `--color-rop-primary`; in forced-colors mode it is the system `Highlight` colour.
  tags: ['!autodocs'],
  parameters: { layout: 'padded' },
  argTypes: storyControls({
    primary: { control: 'color', description: 'Value of `--color-rop-primary` on the demo (the ring must not follow it).' },
    surface: { control: 'radio', options: ['white', 'subtle'], description: 'Background the samples sit on.' },
  }),
  args: { primary: '#0a6ed1', surface: 'white' },
  render: (args) => <FocusDemo {...args} />,
} satisfies Meta<FocusDemoProps>;

export default meta;
type Story = StoryObj<typeof meta>;

/** What `--color-rop-focus` computes to as an outline colour. */
function focusColour(): string {
  const probe = document.createElement('span');
  probe.style.outline = '2px solid var(--color-rop-focus)';
  document.body.append(probe);
  const { outlineColor } = getComputedStyle(probe);
  probe.remove();
  return outlineColor;
}
const WHITE = 'rgb(255, 255, 255)';
const ERROR = 'rgb(210, 10, 10)'; // --color-rop-error (#d20a0a)

/** Tabs to every sample, checks the ring and pins it so that it stays drawn after the focus moves on. */
async function tabThroughSamples(canvasElement: HTMLElement, expected: Record<string, string>, fillContrast: string): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.tab();
  for (const name of ['Inset', 'Inset error', 'Filled', 'Filled extra small', 'Deep', 'Outset']) {
    const el = canvas.getByLabelText(name);
    await expect(el).toHaveFocus();
    const key = el.getAttribute('data-ring')!;
    // The line of a tab is on its `::after`, pinned by the style sheet of the story.
    const pseudo = key === 'inset-deep' ? '::after' : undefined;
    const style = getComputedStyle(el, pseudo);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    await expect(style.outlineColor).toBe(key.startsWith('filled') ? fillContrast : (expected[key] ?? focusColour()));
    if (pseudo) el.setAttribute('data-pinned', '');
    else {
      el.style.outline = `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`;
      el.style.outlineOffset = style.outlineOffset;
    }
    await userEvent.tab();
  }
  (document.activeElement as HTMLElement | null)?.blur();
}

/** The default theme on a white surface: nothing changes against the previous blue ring. */
export const Variants: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => tabThroughSamples(canvasElement, { 'inset-error': ERROR }, WHITE),
};

/** A light primary on the subtle surface: the fills turn yellow, the ring keeps its colour. */
export const LightPrimary: Story = {
  tags: ['visual'],
  args: { primary: '#ffd84d', surface: 'subtle' },
  play: async ({ canvasElement }) => {
    // The filled samples read dark text on the yellow, and so does their inner ring (primary-contrast).
    await tabThroughSamples(canvasElement, { 'inset-error': ERROR }, 'rgb(29, 45, 62)');
    await expect(getComputedStyle(within(canvasElement).getByTestId('focus-demo')).getPropertyValue('--color-rop-primary')).toBe('#ffd84d');
  },
};

/**
 * The real keyboard focus, not a pinned ring: the visual test presses Shift and focuses the Inset sample
 * (`visual-focus`), then photographs it again in forced-colors mode (`visual-forced-colors`), where the ring takes the
 * system `Highlight` colour.
 */
export const KeyboardFocus: Story = {
  tags: ['visual', 'visual-focus', 'visual-forced-colors'],
  render: (args) => <FocusDemo {...args} visualFocus />,
  play: async ({ canvasElement }) => {
    const inset = within(canvasElement).getByLabelText('Inset');
    await userEvent.tab();
    await expect(inset).toHaveFocus();
    await expect(inset.matches(':focus-visible')).toBe(true);
    const style = getComputedStyle(inset);
    await expect(style.outlineColor).toBe(focusColour());
    await expect(style.outlineOffset).toBe('-2px');
    await expect(inset).toHaveAttribute('data-visual-focus');
  },
};
