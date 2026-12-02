import { describe, expect, it } from 'vitest';
import tokensCss from './tokens.css?raw';

const stackOf = (token: string) => {
  const m = tokensCss.match(new RegExp(`${token}:\\s*([^;]+);`));
  if (!m) throw new Error(`missing token ${token}`);
  return m[1]!.split(',').map((f) => f.trim());
};

describe('--font-rop-sans', () => {
  const stack = stackOf('--font-rop-sans');

  it('is the named platform UI stack', () => {
    expect(stack).toEqual([
      '-apple-system',
      'BlinkMacSystemFont',
      "'Segoe UI'",
      'Roboto',
      "'Noto Sans'",
      "'Helvetica Neue'",
      'Arial',
      "'Liberation Sans'",
      'sans-serif',
    ]);
  });

  it('never uses system-ui, which can be a CJK face', () => {
    expect(stack).not.toContain('system-ui');
    expect(tokensCss).not.toMatch(/system-ui/);
  });
});
