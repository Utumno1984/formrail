// Internal fixtures for the Spinner position measurements (e2e/spinner.spec.ts): the spinner outside
// a line of text, where it must stay centred on its own box. Not exported from the package, not a
// documented story, deliberately NOT tagged `visual` (geometry fixture, measured in numbers).
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { CSSProperties } from 'react';
import { Spinner } from '../spinner/Spinner';

const meta = {
  title: 'Internal/SpinnerFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'padded', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const overlay = { position: 'absolute', top: '50%', left: '50%', translate: '-50% -50%' } as const;

/**
 * Positions outside a line of text: an absolutely centred overlay at every size and at a custom size
 * (`--rop-spinner-size`), a flex row with a custom size, a consumer `align-*` class, and a narrow
 * `overflow: hidden` container. Outside text the ring stays on the centre of its box (the cap-height
 * rule only acts inside a line of text), so nothing is shifted or clipped.
 */
export const OutsideText: Story = {
  render: () => (
    <div className="font-rop-sans text-rop-body text-rop-text" style={{ display: 'grid', gap: 16, justifyItems: 'start' }}>
      {(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((s) => (
        <div key={s} data-testid={`overlay-${s}`} style={{ position: 'relative', width: 80, height: 60 }}>
          <Spinner size={s} decorative style={overlay} data-testid={`overlay-spinner-${s}`} />
        </div>
      ))}
      <div data-testid="overlay-custom" style={{ position: 'relative', width: 80, height: 60 }}>
        <Spinner
          size="md"
          decorative
          style={{ ...overlay, '--rop-spinner-size': '40px' } as CSSProperties}
          data-testid="overlay-spinner-custom"
        />
      </div>
      <div data-testid="flex-custom" style={{ display: 'flex', alignItems: 'center', gap: 8, height: 56 }}>
        <Spinner size="md" decorative style={{ '--rop-spinner-size': '40px' } as CSSProperties} data-testid="flex-spinner-custom" />
        Saving
      </div>
      <div data-testid="flex-size-utility" style={{ display: 'flex', alignItems: 'center', gap: 8, height: 56 }}>
        <Spinner size="md" decorative className="size-10" data-testid="flex-spinner-size-utility" />
        Saving
      </div>
      <p className="m-0" data-testid="consumer-align">
        <style>{'.fixture-consumer-align-top { vertical-align: top; }'}</style>
        text <Spinner size="sm" decorative className="fixture-consumer-align-top" data-testid="consumer-align-spinner" />
      </p>
      <div data-testid="clip" style={{ display: 'flex', alignItems: 'center', overflow: 'hidden', width: 24, height: 16 }}>
        <Spinner size="sm" decorative data-testid="clip-spinner" />
      </div>
    </div>
  ),
};
