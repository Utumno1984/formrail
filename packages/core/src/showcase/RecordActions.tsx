// Story-only (#1185): the header actions of a record page, used by the shell and by the modules. Not exported by the package.
import type { ActionBarAction } from '../action-bar/ActionBar';
import { ObjectPageActions } from '../object-page/ObjectPageActions';

/**
 * The header actions of a record page, as data: the ones that do not fit, and the destructive ones, are behind "⋯". A single
 * action has no menu: a destructive one is then a plain button, not the most prominent thing of the page. It still asks first.
 */
export function RecordActions({ items }: { items: readonly ActionBarAction[] }) {
  return <ObjectPageActions items={items.length === 1 ? items.map((action) => ({ ...action, tone: 'default' as const })) : items} />;
}
