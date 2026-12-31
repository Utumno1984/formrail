// @vitest-environment node
// Not named `.ssr.test.tsx` while the hook is internal: those files are the public list of the Introduction (`SSR_MODULES`).
import { renderToString } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { useOverlayPresentation, type OverlayPresentationPreference } from './presentation';

it('renders on the server, closed and open: the popover, or the form that is asked for', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const Control = ({ preference, open }: { preference: OverlayPresentationPreference; open: boolean }) => <>{useOverlayPresentation(preference, open)}</>;
  for (const open of [false, true]) {
    expect(renderToString(<Control preference="auto" open={open} />)).toBe('popover');
    expect(renderToString(<Control preference="sheet" open={open} />)).toBe('sheet');
  }
  expect(error).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
