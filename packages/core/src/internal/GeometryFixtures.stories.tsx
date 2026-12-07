// Internal fixtures for the geometry helpers' self-tests (e2e/geometry.spec.ts): each helper
// has a "healthy" fixture that must pass and a "broken" one that must fail. Not exported from
// the package, and deliberately NOT tagged `visual` (several are broken on purpose).
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useLayoutEffect, type ReactNode } from 'react';

const meta = {
  title: 'Internal/GeometryFixtures',
  // Test fixture / state matrix, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal'],
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const box = { width: 240, height: 120, border: '1px solid #888' } as const;
const tall = { height: 400 } as const;

/** One scroller only: the outer box scrolls, the inner content does not. */
export const SingleScrollerHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflowY: 'auto' }}>
      <div style={tall}>content</div>
    </div>
  ),
};

/** Double scroll: the outer box AND a nested box both scroll vertically. */
export const DoubleScroll: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflowY: 'auto' }}>
      <div style={{ height: 300 }}>
        <div style={{ height: 80, overflowY: 'auto' }}>
          <div style={tall}>inner</div>
        </div>
      </div>
    </div>
  ),
};

/** No horizontal overflow: everything fits in the container. */
export const NoOverflowHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'hidden' }}>
      <div style={{ width: '100%' }}>fits</div>
    </div>
  ),
};

/** The container itself has horizontally scrollable content (scrollWidth > clientWidth). */
export const HorizontalScroll: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflowX: 'auto' }}>
      <div style={{ width: 600 }}>too wide</div>
    </div>
  ),
};

/** The container clips nothing, but a descendant sticks out of its bounding box. */
export const DescendantSticksOut: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ position: 'relative', left: 200, width: 100 }}>sticks out</div>
    </div>
  ),
};

const focusCss = `
  .geo-btn:focus-visible { outline: 3px solid #1a56db; outline-offset: 2px; }
`;

/** The focus ring has room: the wrapper pads the button by more than the ring extent. */
export const FocusRingVisible: Story = {
  render: () => (
    <>
      <style>{focusCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 12, width: 160 }}>
        <button type="button" className="geo-btn" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

/** The focus ring is cut off by an ancestor with overflow: hidden and no padding. */
export const FocusRingClipped: Story = {
  render: () => (
    <>
      <style>{focusCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 0, width: 160 }}>
        <button type="button" className="geo-btn" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

/** No focus indicator at all (outline: none): the helper must fail, not pass vacuously. */
export const FocusRingMissing: Story = {
  render: () => (
    <div data-testid="root" style={{ overflow: 'hidden', padding: 12, width: 160 }}>
      <button type="button" data-testid="target" style={{ outline: 'none' }}>
        Focus me
      </button>
    </div>
  ),
};

/** Page scroll + inner scroller: a tall page AND a panel with its own overflow:auto (2 scrollers). */
export const PageAndPanelScroll: Story = {
  render: () => (
    <div data-testid="root" style={{ minHeight: 2000 }}>
      <div style={{ ...box, overflowY: 'auto' }}>
        <div style={tall}>panel</div>
      </div>
    </div>
  ),
};

/** Only the page scrolls (tall content, no inner scroller): healthy. */
export const PageScrollOnlyHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ minHeight: 2000 }}>
      tall page
    </div>
  ),
};

/** Intentional horizontal scroll wrapper (scrollable table): must NOT count as overflow. */
export const ScrollableTableWrapperHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, width: 300, overflow: 'visible' }}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: 800 }}>
          <tbody>
            <tr>
              <td>wide</td>
              <td>table</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  ),
};

/** Ellipsis-truncated cell whose inner span is wider than the cell: must NOT count. */
export const TruncatedCellHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <span style={{ display: 'inline-block' }}>a very long value that does not fit in the cell</span>
      </div>
    </div>
  ),
};

/** Visually hidden text parked off-screen with left:-9999px: must NOT count. */
export const OffscreenTextHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, position: 'relative', overflow: 'visible' }}>
      <span style={{ position: 'absolute', left: -9999 }}>skip to content</span>
      visible text
    </div>
  ),
};

/** Wide content in a wrapper that does NOT clip (overflow: visible): a real overflow. */
export const UnclippedWideWrapper: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ overflowX: 'visible' }}>
        <div style={{ width: 600 }}>too wide, nobody clips it</div>
      </div>
    </div>
  ),
};

const transitionCss = `
  .geo-trans { outline: none; transition: box-shadow 5s linear 2s; }
  .geo-trans:focus-visible { box-shadow: 0 0 0 4px #1a56db; }
`;

/** Real focus ring (box-shadow) that fades in via a long CSS transition: must pass. */
export const FocusRingWithTransition: Story = {
  render: () => (
    <>
      <style>{transitionCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 12, width: 160 }}>
        <button type="button" className="geo-trans" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

/**
 * Real ring that fades in via a transition AND is clipped (no padding, overflow:hidden). Read
 * mid-transition its spread is ~0, so a helper that does not freeze transitions misses the clip.
 */
export const FocusRingClippedWithTransition: Story = {
  render: () => (
    <>
      <style>{transitionCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 0, width: 160 }}>
        <button type="button" className="geo-trans" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

/** A faint box-shadow that is ALWAYS there (no focus style at all): not an indicator. */
export const FocusRingPermanentShadow: Story = {
  render: () => (
    <div data-testid="root" style={{ overflow: 'hidden', padding: 12, width: 160 }}>
      <button
        type="button"
        data-testid="target"
        style={{ outline: 'none', boxShadow: '0 0 2px 1px rgba(0,0,0,0.2)' }}
      >
        Focus me
      </button>
    </div>
  ),
};

const transparentOutlineCss = `
  .geo-tw:focus-visible { outline: 2px solid transparent; outline-offset: 2px; }
`;

/** Tailwind v3 `outline-none`: a present but fully transparent outline. Invisible. */
export const FocusRingTransparentOutline: Story = {
  render: () => (
    <>
      <style>{transparentOutlineCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 12, width: 160 }}>
        <button type="button" className="geo-tw" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

const insetClippedCss = `
  .geo-in:focus-visible { outline: 4px solid #1a56db; outline-offset: -1px; }
`;

/** Real inner ring (negative offset) that still pokes 3px out and is cut by overflow:hidden. */
export const FocusRingInsetOffsetClipped: Story = {
  render: () => (
    <>
      <style>{insetClippedCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 0, width: 160 }}>
        <button type="button" className="geo-in" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

const fullyInsideCss = `
  .geo-ins:focus-visible { outline: 2px solid #1a56db; outline-offset: -2px; }
`;

/**
 * Vertical-only panel (overflow-y:auto => computed overflow-x:auto) holding a row that is too
 * wide: a real, unwanted horizontal overflow. Must FAIL (a scroll wrapper is not a free pass).
 */
export const VerticalPanelWithWideRow: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ height: 80, overflowY: 'auto' }}>
        <div style={{ width: 600 }}>row that is far too wide</div>
        <div style={tall}>and tall content, so the panel scrolls vertically</div>
      </div>
    </div>
  ),
};

/** Negative `left` that still lands on screen (not far enough to leave the page): a real overflow. */
export const NegativeLeftStillVisible: Story = {
  render: () => (
    <div style={{ paddingLeft: 400 }}>
      <div data-testid="root" style={{ ...box, position: 'relative', overflow: 'visible' }}>
        <span style={{ position: 'absolute', left: -300, width: 100 }}>still on screen</span>
        visible text
      </div>
    </div>
  ),
};

/**
 * Absolute box whose containing block (the positioned `C`) sits INSIDE a clipping ancestor `W`:
 * W clips it, so nothing sticks out of the root. Must pass.
 */
export const AbsoluteClippedByAncestorOfContainingBlockHealthy: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ width: 100, overflow: 'hidden' }}>
        <div style={{ position: 'relative', height: 20 }}>
          <div style={{ position: 'absolute', left: 0, width: 300 }}>dropdown clipped by W</div>
        </div>
      </div>
    </div>
  ),
};

/**
 * Absolute box whose containing block is the root (positioned); the static overflow:hidden
 * wrapper `W` between them does NOT clip it (CSS), so it really sticks out. Must FAIL.
 */
export const AbsoluteEscapesStaticClipper: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, position: 'relative', overflow: 'visible' }}>
      <div style={{ width: 100, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', left: 0, width: 300 }}>dropdown not clipped by W</div>
      </div>
    </div>
  ),
};

/**
 * Static wide child inside a narrow absolute box `A`; above `A` sits a static overflow:hidden
 * wrapper `W`. `A`'s containing block is the page (W is static), so W does NOT clip the child:
 * its chain is A -> page. Really sticks out of the root. Must FAIL.
 */
export const StaticChildInAbsoluteBoxEscapesStaticWrapper: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ width: 100, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', width: 100 }}>
          <div style={{ width: 400 }}>wide static child</div>
        </div>
      </div>
    </div>
  ),
};

/**
 * Absolute box inside a 0x0 absolute anchor, under a static overflow:hidden wrapper `W`. The
 * anchor is the containing block (a 0x0 box is still one) and W is not on the chain, so the box
 * really sticks out of the root. Must FAIL.
 */
export const AbsoluteInZeroSizeAnchorEscapesStaticWrapper: Story = {
  render: () => (
    <div data-testid="root" style={{ ...box, overflow: 'visible' }}>
      <div style={{ width: 100, overflow: 'hidden' }}>
        <div style={{ position: 'absolute', width: 0, height: 0 }}>
          <div style={{ position: 'absolute', left: 0, width: 400 }}>popup from a 0x0 anchor</div>
        </div>
      </div>
    </div>
  ),
};

function BodyScrollLock({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return <>{children}</>;
}

/** Dialog-like scroll lock (body overflow:hidden) with ONE inner scroll panel: single scroller. */
export const BodyScrollLockedSinglePanelHealthy: Story = {
  render: () => (
    <BodyScrollLock>
      <div data-testid="root" style={{ minHeight: 2000 }}>
        <div style={{ ...box, overflowY: 'auto' }}>
          <div style={tall}>panel</div>
        </div>
      </div>
    </BodyScrollLock>
  ),
};

/** Real inner ring fully inside the border box (offset <= -width): visible and not clippable. */
export const FocusRingFullyInsideHealthy: Story = {
  render: () => (
    <>
      <style>{fullyInsideCss}</style>
      <div data-testid="root" style={{ overflow: 'hidden', padding: 0, width: 160 }}>
        <button type="button" className="geo-ins" data-testid="target">
          Focus me
        </button>
      </div>
    </>
  ),
};

// ---------------------------------------------------------------------------------------------------------------------
// Fixtures of `expectFocusRingInside` and `expectFocusContrastChange` (#864): e2e/focus-indicator-helpers.spec.ts and
// e2e/visual/focus-contrast.spec.ts. Each one passes or fails as its comment says. The focus colour is the real token.

const focusInsideCss = `
  .fi-row { display: flex; align-items: center; gap: 12px; padding: 16px; background: #ffffff; }
  .fi-btn {
    all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center;
    height: 36px; padding: 0 12px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff;
    color: #1d2d3e; font: 14px/1 sans-serif; cursor: default;
  }
  .fi-in:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .fi-out:focus-visible { outline: 2px solid var(--color-rop-focus); outline-offset: 2px; }
  .fi-none:focus-visible { outline: none; }
  .fi-faint:focus-visible { outline: 2px solid #b8c4d0; outline-offset: -2px; }
  .fi-open:focus-visible {
    outline: none;
    box-shadow: inset 0 1px 0 var(--color-rop-focus), inset 1px 0 0 var(--color-rop-focus), inset -1px 0 0 var(--color-rop-focus);
  }
  .fi-underline:focus-visible { outline: none; box-shadow: inset 0 -2px 0 var(--color-rop-focus); }
  .fi-highlight:focus-visible { outline: none; background: var(--color-rop-surface-subtle); }
  .fi-ring-highlight:focus-visible { background: var(--color-rop-surface-subtle); }
  .fi-shift:focus-visible { padding: 0 20px; }
  .fi-trans { outline: 2px solid transparent; outline-offset: -2px; transition: outline-color 5s linear 2s; }
  .fi-trans:focus-visible { outline-color: var(--color-rop-focus); }
  .fi-check {
    all: unset; box-sizing: border-box; display: inline-block; width: 20px; height: 20px;
    border: 1px solid #7b8fa5; border-radius: 4px; background: #ffffff;
  }
  .fi-table { border-collapse: separate; border-spacing: 0; font: 14px/1 sans-serif; color: #1d2d3e; background: #ffffff; }
  .fi-table td { padding: 8px 12px; height: 36px; background: #ffffff; }
  .fi-table td:has(> button:focus-visible) { outline: 2px solid var(--color-rop-focus); outline-offset: -2px; }
  .fi-region { position: relative; width: 280px; margin: 16px; border: 1px solid #7b8fa5; border-radius: 8px; background: #ffffff; }
  .fi-region:has(> .fi-scroller:focus-visible)::after {
    content: ''; position: absolute; inset: 0; border-radius: 7px; pointer-events: none;
    outline: 2px solid var(--color-rop-focus); outline-offset: -2px;
  }
  .fi-scroller { height: 120px; overflow: auto; outline: none; border-radius: 7px; font: 14px/1.5 sans-serif; color: #1d2d3e; }
  .fi-scroller header { position: sticky; top: 0; padding: 8px 12px; background: #f5f6f7; }
  .fi-scroller p { margin: 0; padding: 8px 12px; }
  .fi-sticky-scroller { overflow: auto; width: max-content; background: #ffffff; }
  .fi-sticky-scroller td { padding: 4px 12px; font: 14px/1 sans-serif; }
  .fi-sticky-scroller td.fi-sticky { position: sticky; right: 0; padding: 4px 4px 4px 0; border-left: 1px solid #7b8fa5; background: #ffffff; }
  .fi-sticky-scroller td.fi-sticky-before { position: sticky; right: 0; padding: 4px 4px 4px 1px; background: #ffffff; }
  .fi-sticky-before::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 1px; background: #7b8fa5; }
  .fi-sticky-scroller td.fi-sticky-shadow { position: sticky; right: 0; padding: 4px 4px 4px 1px; background: #ffffff; box-shadow: inset 1px 0 0 #7b8fa5; }
  .fi-thin:focus-visible { outline: 1px solid var(--color-rop-focus); outline-offset: -2px; }
  .fi-square { border-radius: 0; }
  .fi-two-sides:focus-visible { outline: none; box-shadow: inset 0 2px 0 var(--color-rop-focus), inset 0 -2px 0 var(--color-rop-focus); }
  .fi-three-sides:focus-visible {
    outline: none;
    box-shadow: inset 0 2px 0 var(--color-rop-focus), inset 2px 0 0 var(--color-rop-focus), inset -2px 0 0 var(--color-rop-focus);
  }
  .fi-cover { position: relative; display: inline-flex; }
  .fi-cover > span { position: absolute; top: -1px; bottom: -1px; width: 5px; background: #ffffff; }
  .fi-contour { box-sizing: border-box; width: 60px; height: 36px; box-shadow: 0 0 0 1px #7b8fa5; }
  .fi-btn.fi-contour-btn { width: auto; border: none; box-shadow: 0 0 0 1px #7b8fa5; }
  .fi-separator { position: relative; width: 40px; height: 36px; }
  .fi-separator::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 1px; background: #7b8fa5; }
  .fi-quiet { position: relative; padding: 16px; background: #ffffff; }
  .fi-quiet::before { content: ''; position: absolute; inset: 0; background: rgb(10 110 209 / 0.04); pointer-events: none; }
  .fi-quiet::after { content: ''; display: block; height: 2px; margin-top: 16px; background: #7b8fa5; }
  .fi-quiet .fi-row { padding: 0; background: transparent; }
  .fi-elevated { box-sizing: border-box; width: 60px; height: 36px; border-radius: 8px; background: #ffffff; box-shadow: 0 2px 8px rgb(0 0 0 / 0.25); }
  .fi-same-strip { position: relative; width: 40px; height: 36px; }
  .fi-same-strip::before { content: ''; position: absolute; right: 0; top: 0; bottom: 0; width: 2px; background: #ffffff; }
`;

function FocusFixture({ children }: { children: ReactNode }) {
  return (
    <>
      <style>{focusInsideCss}</style>
      {children}
    </>
  );
}

/** A -2px ring (the focus token) with 12px around the button: passes both helpers. */
export const FocusInsideHealthy: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" data-testid="root">
        <button type="button" className="fi-btn">
          Before
        </button>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn">
          After
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A +2px ring with the next button 4px away: outside the box, and touching the neighbour (0px). Fails. */
export const FocusInsideOutsetTouching: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 4 }}>
        <button type="button" className="fi-btn fi-out" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring, but the next button touches the box (no gap): 0px from the neighbour. Fails. */
export const FocusInsideTouchingNeighbour: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 0 }}>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring next to a plain text label with no gap (the label paints nothing but its words): 0px from the text. Fails. */
export const FocusInsideTouchingText: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 0, font: '14px/36px sans-serif', color: '#1d2d3e' }}>
        <span>Quantity</span>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** The same in RTL: the next button sits on the LEFT of the target; the contact is measured on the mirrored side. Fails. */
export const FocusInsideTouchingNeighbourRtl: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" dir="rtl" style={{ gap: 0 }}>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

/** An unlabelled choice control with a +2px ring and 12px around it: passes with `allowOutset: 2`. */
export const FocusInsideChoiceHealthy: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn">
          Before
        </button>
        <button type="button" role="checkbox" aria-checked="false" aria-label="Select row" className="fi-check fi-out" data-testid="target" />
        <button type="button" className="fi-btn">
          After
        </button>
      </div>
    </FocusFixture>
  ),
};

/** The same with a neighbour 5px away: the ring keeps 1px, not the 2px an outset ring needs. Fails with `allowOutset: 2`. */
export const FocusInsideChoiceTight: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 5 }}>
        <button type="button" role="checkbox" aria-checked="false" aria-label="Select row" className="fi-check fi-out" data-testid="target" />
        <button type="button" className="fi-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

function CellTable({ doubleRing }: { doubleRing: boolean }) {
  return (
    <FocusFixture>
      <div style={{ padding: 16, background: '#ffffff' }}>
        <table className="fi-table">
          <tbody>
            <tr>
              <td>Alpha</td>
              <td>Beta</td>
              <td>Gamma</td>
            </tr>
            <tr>
              <td>Delta</td>
              <td data-testid="cell">
                <button type="button" className={`fi-btn ${doubleRing ? 'fi-in' : 'fi-none'}`} data-testid="target">
                  Sort
                </button>
              </td>
              <td>Epsilon</td>
            </tr>
            <tr>
              <td>Zeta</td>
              <td>Eta</td>
              <td>Theta</td>
            </tr>
          </tbody>
        </table>
      </div>
    </FocusFixture>
  );
}

/**
 * The cell draws the ring (-2px) of the control inside it, whose own ring is suppressed: passes with `owner: cell`. Every
 * cell has the same white background as the table around it: touching it is not a contact.
 */
export const FocusInsideCellOwner: Story = { render: () => <CellTable doubleRing={false} /> };

/** The cell draws the ring, but the control inside keeps its own too (two rings): fails with `owner: cell`. */
export const FocusInsideCellDoubleRing: Story = { render: () => <CellTable doubleRing /> };

/** A region ring drawn by the `::after` of a non-scrolling wrapper; the scroller itself has `outline: none`. Passes with `owner: wrapper`. */
export const FocusInsideRegionAfter: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-region" data-testid="wrapper">
        {/* A scrollable region is focusable, so the keyboard can scroll it. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div className="fi-scroller" tabIndex={0} role="region" aria-label="Notes" data-testid="target">
          <header>Sticky header</header>
          <p>First paragraph of a region that scrolls.</p>
          <p>Second paragraph of a region that scrolls.</p>
          <p>Third paragraph of a region that scrolls.</p>
        </div>
      </div>
    </FocusFixture>
  ),
};

/** The region ring rule forgets `content`: the `::after` is never generated, so the wrapper draws nothing. Fails. */
export const FocusInsideRegionAfterWithoutContent: Story = {
  render: () => (
    <FocusFixture>
      <style>{'.fi-region.fi-no-content:has(> .fi-scroller:focus-visible)::after { content: none; }'}</style>
      <div className="fi-region fi-no-content" data-testid="wrapper">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <div className="fi-scroller" tabIndex={0} role="region" aria-label="Notes" data-testid="target">
          <header>Sticky header</header>
          <p>First paragraph of a region that scrolls.</p>
        </div>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring on a button flush with the start line of a sticky cell: 0px from the sticky column line. Fails. */
export const FocusInsideStickyLine: Story = {
  render: () => (
    <FocusFixture>
      <div style={{ padding: 16 }}>
        <div className="fi-sticky-scroller">
          <table className="fi-table">
            <tbody>
              <tr>
                <td>Record 1001</td>
                <td>Approved</td>
                <td className="fi-sticky">
                  <button type="button" className="fi-btn fi-in" aria-label="Delete 1001" data-testid="target">
                    Del
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </FocusFixture>
  ),
};

/** A menu item whose keyboard position is a background only (about 1.08:1 on white): no ring. Fails both helpers. */
export const FocusInsideBackgroundOnly: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" role="menu" aria-label="Actions" style={{ flexDirection: 'column', alignItems: 'stretch', width: 200 }}>
        <div role="menuitem" tabIndex={0} className="fi-btn fi-highlight" style={{ border: 'none' }} data-testid="target">
          Duplicate
        </div>
        <div role="menuitem" tabIndex={-1} className="fi-btn" style={{ border: 'none' }}>
          Archive
        </div>
      </div>
    </FocusFixture>
  ),
};

/** The owner has `overflow: hidden` and a -2px ring, inside a padded parent: its own overflow does not clip its ring. Passes. */
export const FocusInsideOwnerOverflowHidden: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ overflow: 'hidden' }}>
        <button type="button" className="fi-btn fi-in" style={{ overflow: 'hidden' }} data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring on a button that fills a parent with `overflow: hidden` and no padding: 0px from the clip edge. Fails. */
export const FocusInsideClipEdge: Story = {
  render: () => (
    <FocusFixture>
      <div style={{ padding: 16, background: '#ffffff' }}>
        <div style={{ overflow: 'hidden', display: 'inline-flex' }}>
          <button type="button" className="fi-btn fi-in" data-testid="target">
            Focus me
          </button>
        </div>
      </div>
    </FocusFixture>
  ),
};

/** The ring is inside, but focusing widens the button (its padding grows): the next button moves. Fails. */
export const FocusInsideShift: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-in fi-shift" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

/** The ring fades in through a 5s transition after a 2s delay: read at its final value, it passes. */
export const FocusInsideTransition: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-trans" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring in a light grey-blue (about 1.8:1 on white): the geometry passes, the 3:1 pixel check fails. */
export const FocusContrastFaint: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-faint" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A 1px line in the focus colour on three sides only (no bottom): it spans the box, but is shorter than its perimeter. Fails the pixel check. */
export const FocusContrastOpenRing: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-open" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** An inset underline in the focus colour: 3:1, but only along the bottom edge. Fails the pixel check. */
export const FocusContrastUnderline: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-underline" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A real ring plus a background highlight (about 1.08:1) inside it: the highlight pixels change below 3:1. Fails the pixel check. */
export const FocusContrastRingAndHighlight: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-in fi-ring-highlight" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

// Fixtures of the second set of checks (#864): the width of the line, every side of the ring in the pixels, and the
// lines drawn by box-shadows and pseudo-elements around the ring.

/** A 1px focus line at -2px over a 1px grey border: inside the box, but not the 2px line of principle 6. Fails the geometry. */
export const FocusInsideThinRing: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-thin" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A 2px line at the top and the bottom only (inset box-shadows, square corners): no line on the left and the right. Fails both helpers. */
export const FocusContrastTwoSides: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-square fi-two-sides" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A 2px line on three sides (inset box-shadows, square corners): no line at the bottom. Fails both helpers. */
export const FocusContrastThreeSides: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <button type="button" className="fi-btn fi-square fi-three-sides" data-testid="target">
          Focus me
        </button>
      </div>
    </FocusFixture>
  ),
};

/**
 * A -2px ring whose left and right sides are painted over by two white strips placed 4px into the box (positioned
 * siblings, painted after the button): enough pixels for the perimeter, but two sides open. Fails the pixel check.
 */
export const FocusContrastSidesPaintedOver: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row">
        <span className="fi-cover">
          <button type="button" className="fi-btn fi-in" style={{ width: 200 }} data-testid="target">
            Focus me
          </button>
          <span style={{ left: -1 }} />
          <span style={{ right: -1 }} />
        </span>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring next to a box whose contour is a 1px box-shadow (`0 0 0 1px`), with no gap: the shadow overlaps the ring. Fails. */
export const FocusInsideShadowContourNeighbour: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 0 }}>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <div className="fi-contour" />
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring 1px from a button whose contour is a 1px box-shadow: the box keeps 1px, the shadow line 0px. Fails. */
export const FocusInsideShadowContourButton: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 1 }}>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <button type="button" className="fi-btn fi-contour-btn">
          Neighbour
        </button>
      </div>
    </FocusFixture>
  ),
};

/** A -2px ring flush with a separator drawn by the `::before` of the next element (absolutely positioned, 1px wide). Fails. */
export const FocusInsideSeparatorBefore: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-row" style={{ gap: 0 }}>
        <button type="button" className="fi-btn fi-in" data-testid="target">
          Focus me
        </button>
        <span className="fi-separator" data-testid="separator" />
      </div>
    </FocusFixture>
  ),
};

function StickyLineTable({ cell }: { cell: string }) {
  return (
    <FocusFixture>
      <div style={{ padding: 16 }}>
        <div className="fi-sticky-scroller">
          <table className="fi-table">
            <tbody>
              <tr>
                <td>Record 1001</td>
                <td>Approved</td>
                <td className={cell}>
                  <button type="button" className="fi-btn fi-in" aria-label="Delete 1001" data-testid="target">
                    Del
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </FocusFixture>
  );
}

/** A sticky cell whose column line is drawn by its own `::before` (as the List Report draws its column shadows); the button sits 0px from it. Fails. */
export const FocusInsideStickyLineBefore: Story = { render: () => <StickyLineTable cell="fi-sticky-before" /> };

/** A sticky cell whose column line is an inset box-shadow (`inset 1px 0 0`); the button sits 0px from it. Fails. */
export const FocusInsideStickyLineShadow: Story = { render: () => <StickyLineTable cell="fi-sticky-shadow" /> };

/**
 * No false contact: an ancestor with a translucent `::before` layer over the whole row (a backdrop, not a line) and an
 * in-flow `::after` line well below it (it cannot be measured, and is left out), a card with a blurred elevation shadow
 * 4px away (an elevation fades, it is not a line), and a white strip drawn by a neighbour's `::before` on the white
 * row, touching the ring (same colour as the backdrop). Passes.
 */
export const FocusInsideQuietSurroundings: Story = {
  render: () => (
    <FocusFixture>
      <div className="fi-quiet" data-testid="quiet">
        <div className="fi-row" style={{ gap: 0 }}>
          <span className="fi-same-strip" />
          <button type="button" className="fi-btn fi-in" data-testid="target">
            Focus me
          </button>
          <span style={{ width: 4 }} />
          <div className="fi-elevated" />
        </div>
      </div>
    </FocusFixture>
  ),
};
