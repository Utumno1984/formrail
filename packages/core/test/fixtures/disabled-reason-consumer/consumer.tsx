// Compiled with `exactOptionalPropertyTypes` against the published types (`tsconfig.json`), and without it by
// the test typecheck of the package. Every `disabledReason` takes what its documentation recommends.
import {
  AccordionItem,
  Button,
  MenuItem,
  MenuLinkItem,
  TabsTrigger,
  type ActionBarAction,
  type AppDescriptor,
  type ListReportRowAction,
} from '@formrail/core';

declare const busy: boolean;
declare const selected: boolean;
declare const onSelect: () => void;

export const acceptedButton = [
  <Button key="0" disabledReason={busy ? 'Saving…' : undefined}>Save</Button>,
  <Button key="1" disabledReason={!selected && 'Select a row'}>Save</Button>,
  <Button key="2" disabledReason={null}>Save</Button>,
  <Button key="omitted">Save</Button>,
];
export const rejectedButton = [
  // @ts-expect-error not a reason
  <Button key="0" disabledReason={1}>Save</Button>,
  // @ts-expect-error not a reason
  <Button key="1" disabledReason={true}>Save</Button>,
  // @ts-expect-error not a reason
  <Button key="2" disabledReason={<b>No</b>}>Save</Button>,
];

export const acceptedMenuItem = [
  <MenuItem key="0" disabledReason={busy ? 'Saving…' : undefined}>Delete</MenuItem>,
  <MenuItem key="1" disabledReason={!selected && 'Select a row'}>Delete</MenuItem>,
  <MenuItem key="2" disabledReason={null}>Delete</MenuItem>,
  <MenuItem key="omitted">Delete</MenuItem>,
];
export const rejectedMenuItem = [
  // @ts-expect-error not a reason
  <MenuItem key="0" disabledReason={1}>Delete</MenuItem>,
  // @ts-expect-error not a reason
  <MenuItem key="1" disabledReason={true}>Delete</MenuItem>,
  // @ts-expect-error not a reason
  <MenuItem key="2" disabledReason={<b>No</b>}>Delete</MenuItem>,
];

export const acceptedMenuLinkItem = [
  <MenuLinkItem href="/billing" key="0" disabledReason={busy ? 'Saving…' : undefined}>Billing</MenuLinkItem>,
  <MenuLinkItem href="/billing" key="1" disabledReason={!selected && 'Select a row'}>Billing</MenuLinkItem>,
  <MenuLinkItem href="/billing" key="2" disabledReason={null}>Billing</MenuLinkItem>,
  <MenuLinkItem href="/billing" key="omitted">Billing</MenuLinkItem>,
];
export const rejectedMenuLinkItem = [
  // @ts-expect-error not a reason
  <MenuLinkItem href="/billing" key="0" disabledReason={1}>Billing</MenuLinkItem>,
  // @ts-expect-error not a reason
  <MenuLinkItem href="/billing" key="1" disabledReason={true}>Billing</MenuLinkItem>,
  // @ts-expect-error not a reason
  <MenuLinkItem href="/billing" key="2" disabledReason={<b>No</b>}>Billing</MenuLinkItem>,
];

export const acceptedTabsTrigger = [
  <TabsTrigger value="a" key="0" disabledReason={busy ? 'Saving…' : undefined}>A</TabsTrigger>,
  <TabsTrigger value="a" key="1" disabledReason={!selected && 'Select a row'}>A</TabsTrigger>,
  <TabsTrigger value="a" key="2" disabledReason={null}>A</TabsTrigger>,
  <TabsTrigger value="a" key="omitted">A</TabsTrigger>,
];
export const rejectedTabsTrigger = [
  // @ts-expect-error not a reason
  <TabsTrigger value="a" key="0" disabledReason={1}>A</TabsTrigger>,
  // @ts-expect-error not a reason
  <TabsTrigger value="a" key="1" disabledReason={true}>A</TabsTrigger>,
  // @ts-expect-error not a reason
  <TabsTrigger value="a" key="2" disabledReason={<b>No</b>}>A</TabsTrigger>,
];

export const acceptedAccordionItem = [
  <AccordionItem value="a" key="0" disabledReason={busy ? 'Saving…' : undefined}>A</AccordionItem>,
  <AccordionItem value="a" key="1" disabledReason={!selected && 'Select a row'}>A</AccordionItem>,
  <AccordionItem value="a" key="2" disabledReason={null}>A</AccordionItem>,
  <AccordionItem value="a" key="omitted">A</AccordionItem>,
];
export const rejectedAccordionItem = [
  // @ts-expect-error not a reason
  <AccordionItem value="a" key="0" disabledReason={1}>A</AccordionItem>,
  // @ts-expect-error not a reason
  <AccordionItem value="a" key="1" disabledReason={true}>A</AccordionItem>,
  // @ts-expect-error not a reason
  <AccordionItem value="a" key="2" disabledReason={<b>No</b>}>A</AccordionItem>,
];

export const acceptedActionBarAction: ActionBarAction[] = [
  { id: 'a', label: 'Save', onSelect, disabledReason: busy ? 'Saving…' : undefined },
  { id: 'a', label: 'Save', onSelect, disabledReason: !selected && 'Select a row' },
  { id: 'a', label: 'Save', onSelect, disabledReason: null },
  { id: 'a', label: 'Save', onSelect },
];
export const rejectedActionBarAction: ActionBarAction[] = [
  // @ts-expect-error not a reason
  { id: 'a', label: 'Save', onSelect, disabledReason: 1 },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Save', onSelect, disabledReason: true },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Save', onSelect, disabledReason: <b>No</b> },
];

export const acceptedListReportRowAction: ListReportRowAction[] = [
  { id: 'a', label: 'Delete', onSelect, disabledReason: busy ? 'Saving…' : undefined },
  { id: 'a', label: 'Delete', onSelect, disabledReason: !selected && 'Select a row' },
  { id: 'a', label: 'Delete', onSelect, disabledReason: null },
  { id: 'a', label: 'Delete', onSelect },
];
export const rejectedListReportRowAction: ListReportRowAction[] = [
  // @ts-expect-error not a reason
  { id: 'a', label: 'Delete', onSelect, disabledReason: 1 },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Delete', onSelect, disabledReason: true },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Delete', onSelect, disabledReason: <b>No</b> },
];

export const acceptedAppDescriptor: AppDescriptor[] = [
  { id: 'a', label: 'Stock', disabledReason: busy ? 'Saving…' : undefined },
  { id: 'a', label: 'Stock', disabledReason: !selected && 'Select a row' },
  { id: 'a', label: 'Stock', disabledReason: null },
  { id: 'a', label: 'Stock' },
];
export const rejectedAppDescriptor: AppDescriptor[] = [
  // @ts-expect-error not a reason
  { id: 'a', label: 'Stock', disabledReason: 1 },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Stock', disabledReason: true },
  // @ts-expect-error not a reason
  { id: 'a', label: 'Stock', disabledReason: <b>No</b> },
];
