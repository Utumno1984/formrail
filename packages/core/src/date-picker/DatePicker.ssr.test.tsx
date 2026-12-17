import { act } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Field } from '../field/Field';
import { DatePicker } from './DatePicker';

// #1094 (spec §1.13.3): the hidden input of a named DatePicker is in the server markup, with the ISO value whatever the
// locale, and hydrates without errors.

afterEach(() => {
  vi.restoreAllMocks();
});

describe('DatePicker: SSR', () => {
  it.each(['it-IT', 'de-DE'])('a named DatePicker hydrates without errors: %s', async (locale) => {
    const onValueChange = vi.fn();
    const element = (
      <form>
        <Field label="Due date" name="dueDate">
          <DatePicker locale={locale} today="2026-03-10" defaultValue="2026-03-15" onValueChange={onValueChange} />
        </Field>
      </form>
    );
    const html = renderToString(element);
    expect(html).toMatch(/type="hidden" name="dueDate" value="2026-03-15"/);
    expect(html.match(/ name="/g)).toHaveLength(1);
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.append(host);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { hydrateRoot } = await import('react-dom/client');
    let root: ReturnType<typeof hydrateRoot> | undefined;
    act(() => {
      root = hydrateRoot(host, element, { onRecoverableError: (e) => console.error(e) });
    });
    expect(error).not.toHaveBeenCalled();
    expect(host.querySelector('input[type="text"]')).toHaveValue(locale === 'it-IT' ? '15/03/2026' : '15.03.2026');
    expect(host.querySelector('input[type="hidden"]')).toHaveValue('2026-03-15');
    expect(new FormData(host.querySelector('form')!).getAll('dueDate')).toEqual(['2026-03-15']);
    expect(onValueChange).not.toHaveBeenCalled();
    act(() => root?.unmount());
    host.remove();
  });

  it('with no locale the hidden value is the ISO date, whatever the runtime locale', () => {
    const element = <DatePicker aria-label="Due date" name="due" today="2026-03-10" defaultValue="2026-03-15" />;
    // The runtime's locale is the default of `Intl.DateTimeFormat`: the server and the client may have different ones.
    const html = (tag: string) => {
      const Original = Intl.DateTimeFormat;
      vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locales?: string | string[], options?: Intl.DateTimeFormatOptions) {
        return new Original(locales ?? tag, options);
      } as unknown as typeof Intl.DateTimeFormat);
      try {
        return renderToString(element);
      } finally {
        vi.restoreAllMocks();
      }
    };
    expect(html('en-US')).toMatch(/value="03\/15\/2026".*type="hidden" name="due" value="2026-03-15"/);
    expect(html('de-DE')).toMatch(/value="15\.03\.2026".*type="hidden" name="due" value="2026-03-15"/);
  });
});
