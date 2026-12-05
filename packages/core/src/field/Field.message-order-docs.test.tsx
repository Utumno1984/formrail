import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { Input } from '../input/Input';
import { Field } from './Field';

// Guard (#903): the order named in the published `help` JSDoc (dist/index.d.ts) and in the theme comment
// (dist/theme.css) must be the order the Field renders in `aria-describedby`. Needs the build (npm run check
// builds first).
const MARKER = /messages come in this order: ([a-z, ]+?)\./;

function dist(file: string): string {
  return readFileSync(join(import.meta.dirname, '../../dist', file), 'utf8');
}

function namedOrder(text: string): string[] {
  const match = MARKER.exec(text);
  if (!match) throw new Error('The comment no longer names the order of the Field messages.');
  return match[1]!.split(', ');
}

function renderedOrder(): string[] {
  const { container } = render(
    <Field label="Name" state="locked" stateReason="Managed by an administrator" help="Hint" error="Required">
      <Input />
    </Field>,
  );
  const ids = (container.querySelector('input')!.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
  const names: Record<string, string> = { reason: 'state reason', help: 'help', error: 'error' };
  return ids.map((id) => names[id.slice(id.lastIndexOf('-') + 1)]!);
}

describe('Field message order in the published comments (#903)', () => {
  it('renders state reason, help, error', () => {
    expect(renderedOrder()).toEqual(['state reason', 'help', 'error']);
  });

  it('names that order in the help JSDoc of dist/index.d.ts', () => {
    const dts = dist('index.d.ts');
    const jsdoc = /\/\*\*[^]*?\*\/\s*help\?: ReactNode;/.exec(dts);
    expect(jsdoc, 'help JSDoc not found in dist/index.d.ts').not.toBeNull();
    expect(namedOrder(jsdoc![0])).toEqual(renderedOrder());
  });

  it('names that order in the form rhythm comment of dist/theme.css', () => {
    expect(namedOrder(dist('theme.css'))).toEqual(renderedOrder());
  });
});
