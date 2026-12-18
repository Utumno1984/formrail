// Internal fixture for the TruncatedText whose tooltip mounts at the first gesture (#1112): texts nobody has touched
// yet (no play function, so the first hover or Tab of a test is the first gesture), a page of texts driven by random
// gesture sequences, one hint at a time with a Tooltip and a `disabledReason`, and texts inside a link and a button.
// Driven by `e2e/truncated-text.spec.ts` and `e2e/truncated-text-random.spec.ts`.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage } from '../breadcrumb/Breadcrumb';
import { Button } from '../button/Button';
import { StatusBadge } from '../status-badge/StatusBadge';
import { Tooltip, TooltipProvider } from '../tooltip/Tooltip';
import { TruncatedText } from '../truncated-text/TruncatedText';

const PAGE: CSSProperties = { padding: 24, fontFamily: 'var(--font-rop-sans)', fontSize: 14 };
const BOX: CSSProperties = { border: '1px dashed var(--color-rop-border)', width: 160 };

/** Distinct texts: a tooltip tells by its content which text it belongs to. */
const GESTURE_TEXTS = [
  'Harbourline Traders - order 2026/0042 waiting for the warehouse',
  'Contoso Pharmaceuticals - invoice 2026/0173 approved by finance',
  'Fabrikam Logistics - delivery note 2026/0311 signed at the gate',
];

function Page({ children }: { children?: ReactNode }) {
  return <main style={PAGE}>{children}</main>;
}

/** Three truncated texts with `tabIndex={0}` and one that fits, between two buttons; no provider (default delays). */
function FirstGesture() {
  return (
    <Page>
      <button type="button">Start</button>
      <div style={{ display: 'grid', gap: 48, marginTop: 72 }}>
        {GESTURE_TEXTS.map((text, i) => (
          <div key={text} style={BOX} data-testid={`box-${i}`}>
            <TruncatedText data-testid={`text-${i}`} tabIndex={0}>
              {text}
            </TruncatedText>
          </div>
        ))}
        <div style={{ ...BOX, width: 400 }}>
          <TruncatedText data-testid="fits" tabIndex={0}>
            Fits in its box
          </TruncatedText>
        </div>
      </div>
      <button type="button" style={{ marginTop: 24 }}>
        End
      </button>
    </Page>
  );
}

interface FixtureWindow {
  __truncatedFixture?: { setText: (index: number, text: string) => void };
}

/**
 * The page of the random sequences: three texts with `tabIndex={0}` in boxes whose width a test changes, inside a
 * scrollable ancestor, between two buttons. `window.__truncatedFixture.setText(i, text)` re-renders text `i` with a
 * new text. A short hover delay (100 ms) keeps the sequences fast.
 */
function RandomGestures() {
  const [texts, setTexts] = useState(GESTURE_TEXTS);
  useEffect(() => {
    (window as FixtureWindow).__truncatedFixture = {
      setText: (index, text) => setTexts((current) => current.map((t, i) => (i === index ? text : t))),
    };
    return () => {
      delete (window as FixtureWindow).__truncatedFixture;
    };
  }, []);
  return (
    <TooltipProvider delayDuration={100}>
      <Page>
        <button type="button">Start</button>
        <div data-testid="scroller" style={{ height: 420, overflow: 'auto', marginTop: 16, border: '1px solid var(--color-rop-border)' }}>
          <div style={{ display: 'grid', gap: 110, padding: '120px 24px 600px' }}>
            {texts.map((text, i) => (
              <div key={i} style={BOX} data-testid={`box-${i}`}>
                <TruncatedText data-testid={`text-${i}`} tabIndex={0}>
                  {text}
                </TruncatedText>
              </div>
            ))}
          </div>
        </div>
        <button type="button" style={{ marginTop: 16 }}>
          End
        </button>
      </Page>
    </TooltipProvider>
  );
}

/** A truncated text, a `Tooltip` on a button and a button with a `disabledReason`: one hint at a time. */
function OneAtATime() {
  return (
    <Page>
      <div style={{ display: 'grid', gap: 64, marginTop: 72, justifyItems: 'start' }}>
        <div style={BOX}>
          <TruncatedText data-testid="text" tabIndex={0}>
            {GESTURE_TEXTS[0]}
          </TruncatedText>
        </div>
        <Tooltip content="Archive the order">
          <Button>Archive</Button>
        </Tooltip>
        <Button disabled disabledReason="Approval is pending">
          Approve
        </Button>
        <div style={BOX}>
          <TruncatedText data-testid="second" tabIndex={0}>
            {GESTURE_TEXTS[1]}
          </TruncatedText>
        </div>
      </div>
    </Page>
  );
}

/** Truncated texts inside interactive elements: a breadcrumb link and page, and the text of a status badge in a button. */
function InsideInteractive() {
  return (
    <Page>
      <div style={{ width: 320, marginTop: 72 }} data-testid="breadcrumb-box">
        <Breadcrumb>
          <BreadcrumbItem>
            <BreadcrumbLink href="#orders">Orders of the northern warehouse and its suppliers</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbPage>Order 2026/0042 for Harbourline Traders, second delivery</BreadcrumbPage>
          </BreadcrumbItem>
        </Breadcrumb>
      </div>
      <button type="button" style={{ width: 140, marginTop: 72, display: 'block' }} data-testid="badge-button">
        <StatusBadge tone="warning">
          <TruncatedText data-testid="badge-text">Waiting for approval from the purchasing department</TruncatedText>
        </StatusBadge>
      </button>
    </Page>
  );
}

const meta: Meta = {
  title: 'Internal/TruncatedTextGestureFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
};

export default meta;
type Story = StoryObj;

export const Untouched: Story = { render: () => <FirstGesture /> };
export const Random: Story = { render: () => <RandomGestures /> };
export const OneHintAtATime: Story = { render: () => <OneAtATime /> };
export const InsideInteractiveElements: Story = { render: () => <InsideInteractive /> };
