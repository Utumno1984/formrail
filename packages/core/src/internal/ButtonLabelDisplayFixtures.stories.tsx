// Internal fixtures for `labelDisplay` (#1117), used by e2e/button-label-display.spec.ts: the same button with and without the
// prop, the classes a consumer adds, and what a press, a popup, a dialog or `disabled` does to the hint. Not exported from the
// package, and not tagged `visual`.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { Button, type ButtonProps } from '../button/Button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { Tooltip } from '../tooltip/Tooltip';
import { internalIcons } from './icons';

const meta: Meta = {
  title: 'Internal/ButtonLabelDisplayFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'padded', controls: { disable: true } },
};

export default meta;
type Story = StoryObj;

const icon = internalIcons.check;
const row = { display: 'flex', alignItems: 'center', gap: 12 } as const;
const auto = { labelDisplay: 'auto', leadingIcon: icon } as const;

const STATES: [string, Partial<ButtonProps>][] = [
  ['rest', {}],
  ['pending', { actionStatus: 'pending' }],
  ['success', { actionStatus: 'success' }],
  ['pressed', { pressed: true, pressedIcon: internalIcons.close }],
  ['trailing', { trailingIcon: internalIcons['chevron-down'] }],
];

/** Each size, variant and state, plain and with the prop. */
export const Pairs: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 8 }}>
      {(['sm', 'md', 'lg'] as const).map((size) => (
        <div key={size} style={{ ...row, flexWrap: 'wrap' }}>
          {STATES.map(([state, props]) => (
            <span key={state} style={row}>
              <Button {...({ size, leadingIcon: icon, ...props } as ButtonProps)} data-testid={`plain-${size}-${state}`}>
                Hide values
              </Button>
              <Button {...({ ...auto, size, ...props } as ButtonProps)} data-testid={`auto-${size}-${state}`}>
                Hide values
              </Button>
            </span>
          ))}
        </div>
      ))}
      <div style={row}>
        {(['primary', 'secondary', 'ghost', 'danger'] as const).map((variant) => (
          <span key={variant} style={row}>
            <Button variant={variant} leadingIcon={icon} data-testid={`plain-${variant}`}>
              Hide values
            </Button>
            <Button variant={variant} {...auto} data-testid={`auto-${variant}`}>
              Hide values
            </Button>
          </span>
        ))}
      </div>
    </div>
  ),
};

const CLASSES = ['', 'w-full', 'min-w-32', 'px-6', 'md:px-6', 'h-12', 'flex-1', 'justify-start'];
const LAYOUTS: Record<string, React.CSSProperties> = {
  row: { display: 'flex' },
  column: { display: 'flex', flexDirection: 'column' },
  grid: { display: 'grid', gridTemplateColumns: '1fr 1fr', justifyItems: 'stretch' },
};

/** The classes of a consumer, whose CSS the spec adds to the layer of the library. */
export const ConsumerClasses: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16 }}>
      {Object.entries(LAYOUTS).map(([layout, style]) =>
        CLASSES.map((className) => (
          <div key={`${layout}-${className}`} style={style}>
            <Button {...auto} className={className} data-testid={`${layout}-${className || 'none'}`}>
              Hide values
            </Button>
          </div>
        )),
      )}
      <div style={{ position: 'relative', height: 60 }}>
        <Button {...auto} className="absolute" data-testid="absolute">
          Hide values
        </Button>
      </div>
      <Button {...auto} className="sticky" data-testid="sticky">
        Hide values
      </Button>
      <Button {...auto} style={{ width: 200 }} data-testid="inline-style">
        Hide values
      </Button>
      <Button {...auto} className="w-full!" data-testid="important">
        Hide values
      </Button>
    </div>
  ),
};

const scroller = { width: 120, height: 60, overflow: 'auto', whiteSpace: 'nowrap' } as const;
const pusher = { display: 'inline-block', width: 300, height: 200 } as const;

/** A button at the far end of a scroll area, and an icon-only one with the same box. */
export const ScrollArea: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={scroller} data-testid="scroller-auto">
        <span style={pusher} />
        <Button {...auto}>A label much longer than the button that hides it</Button>
      </div>
      <div style={scroller} data-testid="scroller-icon">
        <span style={pusher} />
        <Button size="icon-md" aria-label="Hide values">
          {icon}
        </Button>
      </div>
    </div>
  ),
};

function Card({ children }: { children: (bump: () => void) => ReactNode }) {
  const [clicks, setClicks] = useState(0);
  const [card, setCard] = useState(0);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div onClick={() => setCard((n) => n + 1)} style={{ display: 'grid', gap: 24, justifyItems: 'start', paddingTop: 48 }}>
      {children(() => setClicks((n) => n + 1))}
      <output data-testid="clicks">{clicks}</output>
      <output data-testid="card">{card}</output>
    </div>
  );
}

function Hints() {
  const [disabled, setDisabled] = useState(false);
  return (
    <Card>
      {(bump) => (
        <>
          {/* Wraps: a row wider than a phone would scroll the page, and a hint is placed inside the viewport. */}
          <div style={{ ...row, flexWrap: 'wrap' }}>
            <Button onClick={() => setDisabled((value) => !value)}>Switch disabled</Button>
            <Button {...auto} disabled={disabled} onClick={bump}>
              Hide values
            </Button>
            <Button {...auto} onClick={bump}>
              Refresh
            </Button>
            <Tooltip content="A tooltip">
              <Button>Plain</Button>
            </Tooltip>
            <Button {...auto} disabledReason="Nothing selected">
              Delete…
            </Button>
            <Button {...auto} aria-expanded="true" data-state="open">
              Side panel
            </Button>
          </div>
          <div style={{ ...row, flexWrap: 'wrap' }}>
            {[true, false].map((modal) => (
              <Menu key={String(modal)} modal={modal}>
                <MenuTrigger asChild>
                  <Button {...auto} trailingIcon={internalIcons['chevron-down']}>
                    {modal ? 'Export' : 'Share'}
                  </Button>
                </MenuTrigger>
                <MenuContent>
                  <MenuItem>As CSV</MenuItem>
                  <MenuItem>As PDF</MenuItem>
                </MenuContent>
              </Menu>
            ))}
            <Dialog>
              <DialogTrigger asChild>
                <Button {...auto}>Settings</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogTitle>Settings</DialogTitle>
                <Button {...auto}>Reset</Button>
                <DialogClose asChild>
                  <Button>Done</Button>
                </DialogClose>
              </DialogContent>
            </Dialog>
          </div>
        </>
      )}
    </Card>
  );
}

/** The hint by what happens to its button, in a card that counts the clicks that reach it. */
export const HintStates: Story = { render: () => <Hints /> };

/** In the header of an Object Page, whose actions share the line of a narrow window. */
export const InHeader: Story = {
  render: () => (
    <ObjectPageHeader
      // Long enough for the actions to take a line of their own.
      title="Order 4711 for the spring collection of the northern shops"
      actions={
        <>
          <Button data-testid="header-plain">Edit</Button>
          <Button {...auto} data-testid="header-auto">
            Hide values
          </Button>
        </>
      }
    />
  ),
};
