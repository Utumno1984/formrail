import { render, screen } from '@testing-library/react';
import type { CSSProperties } from 'react';
import { describe, expect, it } from 'vitest';
import { Menu, MenuContent, MenuItem, MenuLinkItem, MenuTrigger } from '../menu/Menu';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';

// The inline declaration that keeps a declared size whole under an application's border-box reset (#1218). The sizes are
// measured in the browser by e2e/page-reset-heights.spec.ts; here, that the consumer's `style` is kept and wins.
const PARTS = ['content', 'item', 'link', 'header', 'footer'];

const Page = ({ style }: { style: CSSProperties }) => (
  <>
    <Menu defaultOpen>
      <MenuTrigger>Open</MenuTrigger>
      <MenuContent data-testid="content" style={style}>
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
      <ObjectPageFooter visible data-testid="footer" style={style} />
    </ObjectPage>
  </>
);

describe('contentBox', () => {
  it.each(PARTS)('%s: next to the `style` of the consumer', (part) => {
    render(<Page style={{ opacity: 0.5 }} />);
    expect(screen.getByTestId(part).style).toMatchObject({ boxSizing: 'content-box', opacity: '0.5' });
  });

  it.each(PARTS)('%s: a `boxSizing` of the consumer wins', (part) => {
    render(<Page style={{ boxSizing: 'border-box' }} />);
    expect(screen.getByTestId(part).style.boxSizing).toBe('border-box');
  });
});
