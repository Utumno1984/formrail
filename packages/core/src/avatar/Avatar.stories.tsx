import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { exampleStory } from '../internal/example-story';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { CLASS_NAME_ARG, storyControl } from '../internal/story-docs';
import { Avatar, type AvatarProps, type AvatarShape, type AvatarSize } from './Avatar';

const SIZES: AvatarSize[] = ['xs', 'sm', 'md', 'lg', 'xl'];
const SHAPES: AvatarShape[] = ['circle', 'square'];
const SOURCES = ['image ok', 'slow', 'broken', 'none'] as const;
type Source = (typeof SOURCES)[number];

// Local, deterministic asset (an inline SVG, 1:2 aspect on purpose so that `object-fit: cover`
// is visible): no network, identical in every environment.
const PHOTO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="192" viewBox="0 0 96 192"><rect width="96" height="192" fill="#0a6ed1"/><circle cx="48" cy="72" r="28" fill="#fff"/><rect x="12" y="112" width="72" height="80" rx="36" fill="#fff"/></svg>',
)}`;
const BROKEN = '/__avatar-missing-image__.png';
const SLOW_MS = 1500;

interface DemoArgs extends AvatarProps {
  /** Which image the demo requests (story-only control). */
  source: Source;
}

/** "slow": the image is requested only after a delay, so initials show first. */
function useDemoSrc(source: Source, src: string | undefined): string | undefined {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setReady(false);
    if (source !== 'slow') return undefined;
    const timer = setTimeout(() => setReady(true), SLOW_MS);
    return () => clearTimeout(timer);
  }, [source, src]);
  const url = src && src !== '' ? src : PHOTO;
  if (source === 'image ok') return url;
  if (source === 'slow') return ready ? url : undefined;
  if (source === 'broken') return BROKEN;
  return undefined;
}

function Demo({ source, src, ...args }: DemoArgs) {
  const [broken, setBroken] = useState(false);
  const resolved = useDemoSrc(broken ? 'broken' : source, src);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <Avatar {...args} src={resolved} data-testid="avatar" />
      <button type="button" onClick={() => setBroken(true)}>
        Break the image
      </button>
    </div>
  );
}

const meta = {
  title: 'Primitives/Avatar',
  component: Avatar,
  parameters: { layout: 'padded' },
  argTypes: {
    name: { control: 'text' },
    src: { control: 'text' },
    size: { control: 'radio', options: SIZES },
    shape: { control: 'radio', options: SHAPES },
    loading: { control: 'radio', options: ['lazy', 'eager'] },
    decorative: { control: 'boolean' },
    onLoadingStatusChange: { action: 'onLoadingStatusChange' },
    className: CLASS_NAME_ARG,
    source: storyControl({
      control: 'select',
      options: SOURCES,
      description: 'What the image request does in the demo (`slow`: initials first; `broken`: a failing URL). With `src` empty the demo uses a local sample photo.',
    }),
  },
  args: {
    name: 'Ada Lovelace',
    src: '',
    size: 'md',
    shape: 'circle',
    loading: 'lazy',
    decorative: false,
    source: 'image ok',
    onLoadingStatusChange: fn(),
  },
  render: (args) => <Demo {...args} />,
} satisfies Meta<DemoArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

const box = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { w: r.width, h: r.height };
};

/** Copy-paste example: initials, a photo and a square avatar; the name is the accessible name. */
export const Example: Story = {
  tags: ['example', '!visual'],
  ...exampleStory('Avatar.example.tsx'),
};

/** Controls: name, src, size, shape, decorative, image behaviour (no play function: free to drive). */
export const Playground: Story = { tags: ['playground'] };

/**
 * The play function waits for the photo, then clicks "Break the image" (the `src` changes to a URL
 * that fails): the initials come back, the status goes through `loading` to `error`, and the box
 * keeps its exact size.
 */
export const BreakingImage: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const avatar = canvas.getByTestId('avatar');
    await waitFor(() => expect(avatar).toHaveAttribute('data-rop-avatar-status', 'loaded'));
    await expect(avatar).toHaveAccessibleName('Ada Lovelace');
    await expect(avatar).toHaveTextContent('');
    const before = box(avatar);
    await userEvent.click(canvas.getByRole('button', { name: 'Break the image' }));
    await waitFor(() => expect(avatar).toHaveAttribute('data-rop-avatar-status', 'error'));
    await expect(avatar).toHaveTextContent('AL');
    const after = box(avatar);
    await expect(Math.abs(after.w - before.w)).toBeLessThanOrEqual(0.5);
    await expect(Math.abs(after.h - before.h)).toBeLessThanOrEqual(0.5);
    await waitFor(() => expect(args.onLoadingStatusChange).toHaveBeenLastCalledWith('error'));
    await expect(args.onLoadingStatusChange).toHaveBeenCalledWith('loaded');
  },
};

const stack = { display: 'grid', gap: 16, color: 'var(--color-rop-text)' } as const;
const row = { display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' } as const;

/**
 * Visual matrix: every size x shape for initials, generic icon and image, plus a decorative avatar
 * next to a written name and a failed image. Photographed once every image has loaded.
 */
export const Overview: Story = {
  tags: ['visual'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div style={stack}>
      {SHAPES.map((shape) => (
        <section key={shape} aria-label={shape} style={stack}>
          <div style={row} data-testid={`initials-${shape}`}>
            {SIZES.map((size) => (
              <Avatar key={size} name="Élodie Ünal" size={size} shape={shape} data-testid={`initials-${shape}-${size}`} />
            ))}
          </div>
          <div style={row} data-testid={`icon-${shape}`}>
            {SIZES.map((size) => (
              <Avatar key={size} decorative size={size} shape={shape} data-testid={`icon-${shape}-${size}`} />
            ))}
          </div>
          <div style={row} data-testid={`image-${shape}`}>
            {SIZES.map((size) => (
              <Avatar key={size} name="Ada Lovelace" src={PHOTO} size={size} shape={shape} data-testid={`image-${shape}-${size}`} />
            ))}
          </div>
        </section>
      ))}
      <div style={row}>
        <Avatar decorative name="Ada Lovelace" data-testid="decorative" />
        <span>Ada Lovelace</span>
        <Avatar name="Grace Hopper" src={BROKEN} data-testid="broken" />
        <Avatar name="Single" size="lg" shape="square" data-testid="one-word" />
      </div>
      <div data-testid="narrow" style={{ display: 'flex', width: 16, outline: '1px dashed var(--color-rop-border)' }}>
        <Avatar name="Narrow Cell" data-testid="narrow-avatar" />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const pending = canvasElement.querySelectorAll('[data-rop-avatar-status="loading"]');
      if (pending.length > 0) throw new Error(`${pending.length} avatars still loading`);
    });
  },
};

const PEOPLE = 200;
// One URL per row, served by the Storybook itself (`.storybook/public`): the Network panel shows which
// rows asked for their image. Not a `data:` URL, which a browser does not defer.
const rowPhoto = (row: number) => `./avatar-sample.svg?row=${row}`;

function People() {
  // One token per mount: a re-run of the `play` in the same page must not find the images already loaded.
  const [run] = useState(() => Date.now());
  return (
    <div
      role="region"
      aria-label="People"
      // A scroll region takes the focus so that the keyboard can scroll it (nothing in it is focusable).
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      data-testid="scroller"
      style={{ height: 240, width: 240, overflow: 'auto' }}
    >
      {Array.from({ length: PEOPLE }, (_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, height: 48 }}>
          <Avatar name={`Person ${i + 1}`} src={`${rowPhoto(i + 1)}&run=${run}`} data-testid={`person-${i + 1}`} />
          <span>Person {i + 1}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * 200 avatars in a scroller. Images load lazily: the rows near the visible area request theirs, the
 * others keep the initials, in a box of the same size, until they are scrolled close. The `play`
 * function checks that the last image is still loading, scrolls to the end and waits for it.
 */
export const LongList: Story = {
  tags: ['!visual'],
  parameters: { controls: { disable: true } },
  render: () => <People />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const scroller = canvas.getByTestId('scroller');
    const last = canvas.getByTestId(`person-${PEOPLE}`);
    const before = box(last);
    // Before the scroll the last image is still not requested. The pause lets a list that asks for every
    // image at once (`eager`) finish, so that it fails here.
    await waitFor(() => expect(canvas.getByTestId('person-1')).toHaveAttribute('data-rop-avatar-status', 'loaded'), { timeout: 5000 });
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await expect(last).toHaveAttribute('data-rop-avatar-status', 'loading');
    scroller.scrollTop = scroller.scrollHeight;
    await waitFor(() => expect(last).toHaveAttribute('data-rop-avatar-status', 'loaded'), { timeout: 5000 });
    await expect(box(last)).toEqual(before);
  },
};

/** Fixture of the e2e suite: `LongList` as it opens, before any scroll. */
export const LongListNoPlay: Story = { ...LongList, tags: ['internal', '!visual'], play: undefined };
