// Internal fixture of e2e/showcase-docs-lazy.spec.ts (#1112, part 7), not documentation: a Docs page whose stories go
// through the same lazy decorator as the showcase Docs pages (`docsLazyMount`), with one story that focuses an element
// when it mounts (`element.focus()` without `preventScroll`, the case the showcase stories do not reach at mount) and
// one taller than the viewport. Not exported from the package; `internal`: hidden from the public sidebar (#296); no
// `visual` tag: never photographed.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { docsLazyMount } from '../showcase/docs-lazy-mount';

const meta: Meta = {
  title: 'Internal/DocsLazyMountFixture',
  tags: ['autodocs', 'internal'],
  decorators: [docsLazyMount],
  parameters: { layout: 'fullscreen', docsLazyHeight: '100dvh' },
};
export default meta;
type Story = StoryObj;

const block = (height: string): CSSProperties => ({ height, boxSizing: 'border-box', padding: 16, border: '1px solid #c4cdd6', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' });

function Filler({ name, height = '100dvh', children }: { name: string; height?: string; children?: ReactNode }) {
  const [clicks, setClicks] = useState(0);
  return (
    <section data-fixture-story={name} style={block(height)}>
      <button type="button" onClick={() => setClicks(clicks + 1)}>
        {name}: {clicks}
      </button>
      {children}
    </section>
  );
}

/** A block as tall as the viewport, with one control. */
export const FillerOne: Story = { render: () => <Filler name="Filler one" /> };
export const FillerTwo: Story = { render: () => <Filler name="Filler two" /> };

function FocusOnMount() {
  const input = useRef<HTMLInputElement>(null);
  const [calls, setCalls] = useState(0);
  useEffect(() => {
    // At the bottom of the block: a focus that is not undone scrolls the page down to it.
    input.current?.focus();
    setCalls((n) => n + 1);
  }, []);
  return (
    <Filler name="Focus on mount">
      <label>
        Focused on mount <input ref={input} data-focus-calls={calls} />
      </label>
    </Filler>
  );
}

/** Focuses its input when it mounts, as an autofocus demo does. */
export const FocusOnMountStory: Story = { name: 'Focus on mount', render: () => <FocusOnMount /> };

/** Taller than the viewport: it mounts when its top comes near, not when it is fully visible. */
export const TallerThanViewport: Story = {
  parameters: { docsLazyHeight: '150dvh' },
  render: () => <Filler name="Taller than the viewport" height="150dvh" />,
};

export const FillerThree: Story = { render: () => <Filler name="Filler three" /> };
