import type { ReactNode } from 'react';
import { StatusBadge } from '../../status-badge/StatusBadge';
import { TruncatedText } from '../../truncated-text/TruncatedText';
import { cn } from '../../utils/cn';
import { isAbsent } from './absent';
import { EmptyValue } from './EmptyValue';
import { MORE_ROOM, MoreTags } from './MoreTags';
import { shownText } from './shown-text';
import type { CellPresetBase } from './types';
import { warnOnce } from './warn-once';

export interface TagsCellOptions<Row> extends CellPresetBase {
  /** The tags of a row, shown in the order given, duplicates included. */
  value: (row: Row) => readonly string[] | null | undefined;
  /**
   * How many tags show before the "+N" button: a whole number from 1 up (the default is used for any other one).
   * @default 2
   */
  max?: number;
  /** `more`: the accessible name of the "+N" button, `2 more: Urgent, Export` when not given or blank. */
  labels?: { more?: (hidden: readonly string[]) => string };
}

const DEFAULT_MAX = 2;

/**
 * The `cell` of a column of tags: the first `max` of them, each cut with a tooltip when it does not fit, then a "+N"
 * button that names the others and shows them on hover, on keyboard focus, and on a click or a tap. `null`, `undefined`
 * and `[]` show `EmptyValue`.
 *
 * It is made for a few tags a row: the panel of the hidden ones does not scroll, so tens of them can go past the window.
 *
 * A blank tag is left out, a tag that is not a string shows as it is, and so does a value that is not an array; each
 * warns once in development. When nothing is left to show, the cell shows `EmptyValue`.
 *
 * The options are read when `tagsCell` is called, and table rows are memoized: a new `max` or new `labels` reach the
 * cells only through a new `columns` array, built with them as a `useMemo` dependency. The column keeps `accessor`:
 * return a text from it, such as the tags joined, to sort and search.
 */
export function tagsCell<Row>(options: TagsCellOptions<Row>): (row: Row) => ReactNode {
  const { value, max = DEFAULT_MAX, labels, empty } = options;
  const warn = warnOnce('tagsCell');
  const valid = Number.isInteger(max) && max >= 1;
  if (!valid) warn(`\`max\` must be a whole number from 1 up, not ${String(max)}: ${DEFAULT_MAX} is used.`);
  const shown = valid ? max : DEFAULT_MAX;

  const nameOf = (hidden: readonly string[]): string => {
    const fallback = `${hidden.length} more: ${hidden.join(', ')}`;
    if (!labels?.more) return fallback;
    const name: unknown = labels.more(hidden);
    if (typeof name === 'string' && name.trim()) return name;
    warn('`labels.more` returned a blank name or not a text: the default one is used.');
    return fallback;
  };

  return (row) => {
    const raw: unknown = value(row);
    if (isAbsent(raw)) return <EmptyValue label={empty} />;
    if (!Array.isArray(raw)) {
      const text = shownText(raw);
      warn(`value() returned a value of type ${typeof raw}, not an array: ${text ? `shown as it is (${text})` : 'it has nothing to show, the dash is shown'}.`);
      return text ? <TruncatedText>{text}</TruncatedText> : <EmptyValue label={empty} />;
    }
    const all: unknown[] = raw;
    if (all.some((tag) => typeof tag !== 'string' || !tag.trim())) {
      warn('value() returned a tag that is blank or not a string: a blank one is left out, any other shows as it is.');
    }
    const tags = all.map((tag) => (isAbsent(tag) ? '' : shownText(tag))).filter(Boolean);
    if (tags.length === 0) return <EmptyValue label={empty} />;
    const hidden = tags.slice(shown);
    return (
      // Only the tags give way in a narrow column: the "+N" keeps its box. The grid hands the room out evenly up to the
      // width of each tag, so a short tag stays whole beside a long one. The "+N" also takes the room of its hit area.
      <span className={cn('inline-flex max-w-full items-center gap-1 align-top', hidden.length > 0 && MORE_ROOM)}>
        <span className="grid min-w-0 auto-cols-[minmax(0,max-content)] grid-flow-col gap-1 overflow-hidden">
          {tags.slice(0, shown).map((tag, index) => (
            // `dir="auto"`: a right-to-left tag is cut at its own end.
            <StatusBadge key={index} className="max-w-40">
              <TruncatedText dir="auto">{tag}</TruncatedText>
            </StatusBadge>
          ))}
        </span>
        {hidden.length > 0 ? <MoreTags hidden={hidden} label={nameOf(hidden)} /> : null}
      </span>
    );
  };
}
