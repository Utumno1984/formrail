import { useEffect, useState } from 'react';
import { Button } from '../button/Button';
import { isLaidOut } from '../internal/focus';
import { funnelIcon } from '../internal/icons';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { FilterPills } from './ListReportFilterBar';
import { useResizeAndMutationEffect } from '../utils/use-resize-and-mutation-effect';
import { filtersButtonClass, panelBodyClass, panelClass, panelHeaderClass } from './list-report-filter-bar-styles';
import { isFilterActive } from './active-filter';
import { getNumberFormat } from './number-format';
import type { UseListReportReturn } from './types';

export interface ListReportFiltersPanelProps<Row> {
  table: UseListReportReturn<Row>;
  label: string;
  closeLabel: string;
}

/** @internal A property of an element as the CSS of this width has it; `''` on a server. */
export function useComputedStyle(el: Element | null, property: 'display' | 'flexDirection'): string {
  const [value, setValue] = useState('');
  useResizeAndMutationEffect(() => (el ? { target: el, update: () => setValue(getComputedStyle(el)[property]) } : undefined), [el, property]);
  return value;
}

/** @internal How many pills narrow the list: the chosen one, when it does (see `isFilterActive`). */
export function activeFilterCount<Row>(table: UseListReportReturn<Row>): number {
  return isFilterActive(table) ? 1 : 0;
}

/**
 * @internal The button "Filters (n)" of a List Report too narrow for the pills and the panel it opens, with the same pills
 * as the bar of a wide one, where the button is not displayed. A report that becomes wide closes it, and the focus goes to the checked pill of the bar;
 * one that becomes narrow gives the focus of a pill to the button.
 */
export function ListReportFiltersPanel<Row>({ table, label, closeLabel }: ListReportFiltersPanelProps<Row>) {
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const wide = useComputedStyle(trigger, 'display') === 'none';
  useEffect(() => {
    if (wide) setOpen(false);
  }, [wide]);
  // A report that becomes narrow hides the pills: the focus of one of them goes to the button.
  useEffect(() => {
    const search = wide && trigger?.closest('[role="search"]');
    if (!search) return undefined;
    let pill: Element | null = null;
    const onFocus = ({ type, target }: Event) => {
      if (type === 'focusin') pill = (target as Element).closest('[role="radio"]');
      else if (isLaidOut(target as Element)) pill = null;
    };
    search.addEventListener('focusin', onFocus);
    search.addEventListener('focusout', onFocus);
    return () => {
      search.removeEventListener('focusin', onFocus);
      search.removeEventListener('focusout', onFocus);
      if (pill && [pill, document.body].includes(document.activeElement!)) trigger?.focus();
    };
  }, [wide, trigger]);
  const active = activeFilterCount(table);
  const pillRef = {
    get current() {
      return trigger?.closest('[role="search"]')?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]') ?? null;
    },
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {/* Wide, it is not displayed: disabled too, so that the focus of a panel closed by the change goes to the pill. */}
        <Button ref={setTrigger} leadingIcon={funnelIcon} disabled={wide} className={filtersButtonClass}>
          {active > 0 ? `${label} (${getNumberFormat(table.locale).format(active)})` : label}
        </Button>
      </SheetTrigger>
      <SheetContent side="bottom" className={panelClass} returnFocusRef={pillRef} labels={{ close: closeLabel }}>
        <SheetHeader className={panelHeaderClass}>
          <SheetTitle>{label}</SheetTitle>
        </SheetHeader>
        <SheetBody className={panelBodyClass}>
          <FilterPills table={table} label={label} />
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
