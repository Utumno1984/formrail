import { render, screen } from '@testing-library/react';
import type { CSSProperties } from 'react';
import { describe, expect, it } from 'vitest';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger, type MenuPresentation } from '../menu/Menu';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';

// The inline declaration that keeps a declared size whole under an application's border-box reset (#1218) wins over the
// consumer's classes too: only the rows of a menu shown as a panel have it among the elements that take a `className`. The
// sizes are measured in the browser by e2e/page-reset-heights.spec.ts.
const Page = ({ style, presentation }: { style?: CSSProperties; presentation: MenuPresentation }) => (
  <>
    <Menu defaultOpen>
      <MenuTrigger>Open</MenuTrigger>
      <MenuContent data-testid="content" title="Actions" presentation={presentation} style={style}>
        <MenuItem data-testid="item" style={style}>
          Copy
        </MenuItem>
        <MenuLinkItem data-testid="link" href="#a" style={style}>
          Leave
        </MenuLinkItem>
      </MenuContent>
    </Menu>
    <ObjectPage>
      <ObjectPageHeader data-testid="header" title="Record" style={style} />
    </ObjectPage>
  </>
);

describe('contentBox', () => {
  it.each(['item', 'link'])('%s of a panel: next to the `style` of the consumer', (part) => {
    render(<Page presentation="sheet" style={{ opacity: 0.5 }} />);
    expect(screen.getByTestId(part).style).toMatchObject({ boxSizing: 'content-box', opacity: '0.5' });
  });

  it.each(['item', 'link'])('%s of a panel: a `boxSizing` of the consumer wins', (part) => {
    render(<Page presentation="sheet" style={{ boxSizing: 'border-box' }} />);
    expect(screen.getByTestId(part).style.boxSizing).toBe('border-box');
  });

  it.each([
    ['content', 'menu'],
    ['item', 'menu'],
    ['link', 'menu'],
    ['header', 'menu'],
    ['content', 'sheet'],
  ] as const)('%s (%s): the box is the application\'s to choose, by class too', (part, presentation) => {
    render(<Page presentation={presentation} style={{ opacity: 0.5 }} />);
    expect(screen.getByTestId(part).style).toMatchObject({ boxSizing: '', opacity: '0.5' });
  });

  // The cap of a row given the whole width of the list: only where the row has the inline box, which would add its padding.
  const capped = (part: string) => screen.getByTestId(part).className.includes('[&[role][role]]:max-w-');

  it.each(['item', 'link'])('%s of a panel: capped to the list less its padding', (part) => {
    render(<Page presentation="sheet" />);
    expect(capped(part)).toBe(true);
  });

  it.each([
    ['item', 'sheet', { boxSizing: 'border-box' }],
    ['link', 'sheet', { boxSizing: 'border-box' }],
    ['item', 'menu', undefined],
    ['link', 'menu', undefined],
    ['item', 'menu', { boxSizing: 'content-box' }],
  ] as const)('%s (%s, %o): no cap without the inline box of the library', (part, presentation, style) => {
    render(<Page presentation={presentation} style={style} />);
    expect(capped(part)).toBe(false);
  });
});
