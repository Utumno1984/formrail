// Internal fixture of `pressed` on Button (e2e/button-pressed.spec.ts). The test sets the state with a `rop-pressed` event
// on the window, so nothing on the page takes the focus or the pointer for it. Not documented, not photographed, no `play`
// function.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { Button, type ButtonIconSize, type ButtonTextSize, type ButtonVariant } from '../button/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { searchIcon, trashIcon } from './icons';

const meta = {
  title: 'Internal/ButtonPressedFixtures',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { controls: { disable: true }, layout: 'fullscreen' },
} satisfies Meta;
export default meta;

function usePressed() {
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    const set = (event: Event) => setPressed((event as CustomEvent<boolean>).detail);
    window.addEventListener('rop-pressed', set);
    return () => window.removeEventListener('rop-pressed', set);
  }, []);
  return [pressed, setPressed] as const;
}

const VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'danger'];
const SIZES: Exclude<ButtonTextSize, 'inline'>[] = ['sm', 'md', 'lg'];
const ICON_SIZES: ButtonIconSize[] = ['icon-xs', 'icon-sm', 'icon-md'];
const line = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 } as const;

/** Every variant and size, and the layouts where a change of state could move something. `data-neighbour`: what must not move. */
function GeometryDemo() {
  const [pressed] = usePressed();
  const of = { pressed, leadingIcon: trashIcon, pressedIcon: searchIcon };
  return (
    // The font of a `Text`, which the `inline` buttons inherit.
    <div style={{ display: 'grid', gap: 12, padding: 8, color: 'var(--color-rop-text)', font: '400 0.875rem/1.25rem var(--font-rop-sans)' }}>
      {VARIANTS.map((variant) => (
        <div key={variant} style={line}>
          {SIZES.map((size) => (
            <Button key={size} {...of} variant={variant} size={size} data-testid={`${variant}-${size}`}>
              Follow
            </Button>
          ))}
          {ICON_SIZES.map((size) => (
            <Button
              key={size}
              pressed={pressed}
              pressedIcon={searchIcon}
              variant={variant}
              size={size}
              aria-label={`Pin ${variant} ${size}`}
              data-testid={`${variant}-${size}`}
            >
              {trashIcon}
            </Button>
          ))}
          <Button {...of} variant={variant} size="inline" data-testid={`${variant}-inline`}>
            Show
          </Button>
          <span data-neighbour="">after</span>
        </div>
      ))}
      <p>
        The comments are hidden,{' '}
        <Button pressed={pressed} size="inline" variant="ghost">
          show them
        </Button>{' '}
        <span data-neighbour="">when ready</span>.
      </p>
      <div style={line}>
        <Button pressed={pressed}>No icon</Button>
        <Button {...of} leadingIcon={<svg viewBox="0 0 24 24" className="size-6" />}>
          Own size
        </Button>
        <Button {...of} className="p-0">
          No padding
        </Button>
        <span data-neighbour="">after</span>
      </div>
      <div style={{ ...line, alignItems: 'flex-start' }}>
        <div style={{ width: 120 }}>
          <Button {...of} data-testid="two-lines">
            Follow all selected records
          </Button>
        </div>
        <span data-neighbour="">after</span>
      </div>
      <div dir="rtl" style={line}>
        <Button {...of} data-testid="rtl">
          Follow
        </Button>
        <span data-neighbour="">record</span>
      </div>
    </div>
  );
}
export const Geometry: StoryObj = { render: () => <GeometryDemo /> };

/** The states a toggle can be in besides on and off, all on once the event says so. */
function StatesDemo() {
  const [pressed] = usePressed();
  const of = { pressed, leadingIcon: trashIcon, pressedIcon: searchIcon };
  return (
    <div style={{ ...line, padding: 40 }}>
      <Button {...of} data-testid="disabled" disabled>
        Disabled
      </Button>
      <Button {...of} data-testid="reason" disabledReason="Not now">
        Reason
      </Button>
      <Button {...of} data-testid="pending" actionStatus={pressed ? 'pending' : 'idle'}>
        Pending
      </Button>
      <Button {...of} data-testid="consumer" variant="ghost" className="text-rop-error">
        Own colour
      </Button>
      <Button data-testid="raw" variant="secondary" aria-pressed={pressed}>
        Raw attribute
      </Button>
      <Button data-testid="plain" variant="secondary">
        Raw attribute
      </Button>
      <Menu>
        <MenuTrigger asChild>
          <Button {...of} data-testid="menu" variant="ghost">
            Columns
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={() => undefined}>Reset</MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}
export const States: StoryObj = { render: () => <StatesDemo /> };

/** One toggle that counts its clicks. */
function ActivationDemo() {
  const [pressed, setPressed] = usePressed();
  const [clicks, setClicks] = useState(0);
  const toggle = () => {
    setClicks((n) => n + 1);
    setPressed((value) => !value);
  };
  return (
    <div style={{ ...line, padding: 40 }}>
      <Button pressed={pressed} leadingIcon={trashIcon} pressedIcon={searchIcon} onClick={toggle}>
        Follow
      </Button>
      <output data-testid="clicks">{`clicks ${clicks}`}</output>
    </div>
  );
}
export const Activation: StoryObj = { render: () => <ActivationDemo /> };
