import { useEffect, useState } from 'react';
import { Button } from '../button/Button';
import { funnelIcon } from '../internal/icons';
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '../sheet/Sheet';
import { FilterPills } from './ListReportFilterBar';
import { filtersButtonClass, panelBodyClass, panelClass, panelHeaderClass } from './list-report-filter-bar-styles';
import { getNumberFormat } from './number-format';
import type { UseListReportReturn } from './types';

export interface ListReportFiltersPanelProps<Row> {
  table: UseListReportReturn<Row>;
  label: string;
  closeLabel: string;
  /** The report is wide: the pills are in the bar. */
  wide: boolean;
}

/** @internal How many pills narrow the list: the chosen one, when it has a predicate ("All" has none). */
export function activeFilterCount<Row>({ filters, filter }: UseListReportReturn<Row>): number {
  return filters.some((f) => f.id === filter && f.predicate) ? 1 : 0;
}

/**
 * @internal The button "Filters (n)" of a narrow List Report and the panel it opens, with the same pills as the bar of a
 * wide one. A report that becomes wide closes it, and the focus goes to the checked pill of the bar.
 */
export function ListReportFiltersPanel<Row>({ table, label, closeLabel, wide }: ListReportFiltersPanelProps<Row>) {
  const [open, setOpen] = useState(false);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (wide) setOpen(false);
  }, [wide]);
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
