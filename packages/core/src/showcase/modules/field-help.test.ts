import { describe, expect, it } from 'vitest';
import { helpProps } from './field-help';

describe('helpProps', () => {
  it('no help function, or no help for the path: no prop at all', () => {
    expect(helpProps(undefined, 'name')).toEqual({});
    for (const none of [undefined, null, false]) expect(helpProps(() => none, 'name')).toEqual({});
  });

  it('a help takes the room of the error line and keeps the distance to the next Field (#729)', () => {
    const props = helpProps((path) => `Help for ${path}`, 'billingAddress.city');
    expect(props.help).toBe('Help for billingAddress.city');
    expect(props.reserveMessageSpace).toBe(false);
    // The same bottom margin the Field gives itself with the reserved line, from the same token.
    expect(props.style).toEqual({
      marginBottom: 'calc(var(--space-rop-field-gap) - var(--text-rop-caption--line-height) - 0.5rem)',
    });
  });
});
