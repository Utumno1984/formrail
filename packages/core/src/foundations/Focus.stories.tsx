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
// switch redeclares a light primary: the ring (blue-600 by default) must not follow it.

type Surface = 'white' | 'subtle';

interface FocusDemoProps {
  primary: string;
  surface: Surface;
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

function FocusDemo({ primary, surface }: FocusDemoProps) {
  const vars = { '--color-rop-primary': primary, '--color-rop-primary-contrast': contrastOn(primary) } as CSSProperties;
  const filled: CSSProperties = { ...sample, background: 'var(--color-rop-primary)', color: 'var(--color-rop-primary-contrast)', border: '2px solid transparent', borderRadius: 8 };
  return (
    <div
      data-testid="focus-demo"
      style={{ ...vars, display: 'grid', gap: 20, padding: 24, maxWidth: 480, background: SURFACE[surface], color: 'var(--color-rop-text)', fontFamily: 'var(--font-rop-sans)' }}
    >
      <small>Primary: {primary}. The focus ring stays blue-600.</small>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center' }}>
        <div
          tabIndex={0}
          role="textbox"
          aria-label="Inset"
          data-ring="inset"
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
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component: [
          'The keyboard focus ring: a 2px line drawn with `outline` under `:focus-visible`, coloured by `--color-rop-focus` (blue-600 by default).',
          'The token does not follow `--color-rop-primary`, so a light primary keeps a ring that is at least 3:1 on the surfaces and on the tinted selection fills.',
          'Each sample uses one constant of `internal/focus-ring.ts` (inset, inset error, filled, filled extra small, inset deep, outset).',
          'In forced-colors mode the ring is the system `Highlight` colour. Design principle 6.',
        ].join('\n'),
      },
    },
  },
  argTypes: storyControls({
    primary: { control: 'color', description: 'Value of `--color-rop-primary` on the demo (the ring must not follow it).' },
    surface: { control: 'radio', options: ['white', 'subtle'], description: 'Background the samples sit on.' },
  }),
  args: { primary: '#0a6ed1', surface: 'white' },
  render: (args) => <FocusDemo {...args} />,
} satisfies Meta<FocusDemoProps>;

export default meta;
type Story = StoryObj<typeof meta>;

const FOCUS = 'rgb(10, 110, 209)';
const WHITE = 'rgb(255, 255, 255)';
const ERROR = 'rgb(179, 18, 94)';

/** Tabs to every sample, checks the ring and pins it so that it stays drawn after the focus moves on. */
async function tabThroughSamples(canvasElement: HTMLElement, expected: Record<string, string>, fillContrast: string): Promise<void> {
  const canvas = within(canvasElement);
  await userEvent.tab();
  for (const name of ['Inset', 'Inset error', 'Filled', 'Filled extra small', 'Deep', 'Outset']) {
    const el = canvas.getByLabelText(name);
    await expect(el).toHaveFocus();
    const style = getComputedStyle(el);
    const key = el.getAttribute('data-ring')!;
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    await expect(style.outlineColor).toBe(key.startsWith('filled') ? fillContrast : (expected[key] ?? FOCUS));
    el.style.outline = `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`;
    el.style.outlineOffset = style.outlineOffset;
    await userEvent.tab();
  }
  (document.activeElement as HTMLElement | null)?.blur();
}

/** The default theme on a white surface: nothing changes against the previous blue ring. */
export const Variants: Story = {
  tags: ['visual'],
  play: async ({ canvasElement }) => tabThroughSamples(canvasElement, { 'inset-error': ERROR }, WHITE),
};

/** A light primary on the subtle surface: the fills turn yellow, the ring stays blue-600. */
export const LightPrimary: Story = {
  tags: ['visual'],
  args: { primary: '#ffd84d', surface: 'subtle' },
  play: async ({ canvasElement }) => {
    // The filled samples read dark text on the yellow, and so does their inner ring (primary-contrast).
    await tabThroughSamples(canvasElement, { 'inset-error': ERROR }, 'rgb(29, 45, 62)');
    await expect(getComputedStyle(within(canvasElement).getByTestId('focus-demo')).getPropertyValue('--color-rop-primary')).toBe('#ffd84d');
  },
};
