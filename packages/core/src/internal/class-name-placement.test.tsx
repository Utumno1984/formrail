import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  checkCompleteness,
  checkPlacement,
  isTodo,
  PROBE_CLASS,
  type PlacementEntry,
  type PlacementRow,
  type Probe,
} from '../../test/class-name-placement';
import { splitHostClasses } from './margin-classes';
import * as core from '../index';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  ActionBar,
  AppLauncher,
  AppShell,
  AppShellHeader,
  AppShellMain,
  AppShellNav,
  AppShellNavTrigger,
  AppSwitcher,
  Avatar,
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbPage,
  Button,
  Calendar,
  Card,
  CardBody,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  Collapsible,
  Combobox,
  DatePicker,
  CollapsibleTrigger,
  DescriptionList,
  DescriptionListItem,
  DescriptionListStatus,
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Divider,
  Field,
  FieldMessage,
  Icon,
  Input,
  ListReport,
  ListReportFilterBar,
  ListReportTable,
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuLabel,
  MenuLinkItem,
  MenuSeparator,
  MenuTrigger,
  MessageStrip,
  MultiSelect,
  NumberInput,
  ObjectPage,
  ObjectPageFooter,
  ObjectPageHeader,
  ObjectPageSection,
  PageInfo,
  PageLayout,
  Pagination,
  RadioGroup,
  RadioGroupItem,
  Select,
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  Spinner,
  StatusBadge,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Text,
  Title,
  ToastProvider,
  TruncatedText,
  useListReport,
  type ListReportColumn,
  SearchField,
} from '../index';
// part C
import {
  AppShellNavLink,
  BreadcrumbLink,
  CollapsibleContent,
  FileUpload,
  FilterPills,
  ProgressBar,
  Textarea,
} from '../index';

// #1099: where `className` and `style` go, for every runtime export of `@formrail/core`. A component is a row (the
// checks are `test/class-name-placement.ts`) or an exclusion with its reason; a row of a later part of the work is a
// `todo` with the part's name, so the completeness check already counts it. Pro's rows: packages/pro.

/** The first element the rendering put in its container (not a portal): the outermost element of a host component. */
const outer = () => document.body.firstElementChild!.firstElementChild!;
/** The only element of the document that matches `selector` (a portal included). */
const only = (selector: string) => {
  const found = document.querySelectorAll(selector);
  if (found.length !== 1) throw new Error(`${found.length} elements match ${selector}`);
  return found[0]!;
};
/** The `<label>` around an input: the root of a choice control. */
const labelOf = (el: Element) => el.closest('label')!;

interface Row {
  id: string;
  n: string;
}
const COLUMNS: ListReportColumn<Row>[] = [{ id: 'n', header: 'Number', accessor: (r) => r.n }];
const ROWS: Row[] = [{ id: 'a', n: 'INV-1' }];
function ReportHost({ part, probe }: { part: 'report' | 'table' | 'bar'; probe: Probe }) {
  const table = useListReport<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id, searchCommitDelay: null });
  if (part === 'report') return <ListReport table={table} title="Invoices" {...probe} />;
  if (part === 'bar') return <ListReportFilterBar table={table} {...probe} />;
  return <ListReportTable table={table} aria-label="Invoices" {...probe} />;
}

const OPTIONS = [{ value: 'it', label: 'Italy' }];
const svg = <svg viewBox="0 0 16 16" />;

/** One row per component: a host row (no `host`), an inner-target row (`host` and `split`), or a later part's `todo`. */
const ROWS_BY_EXPORT: Record<string, PlacementEntry> = {
  // Inner-target choice controls: className on the native input, margins on the `<label>` row.
  Checkbox: {
    render: (probe) => <Checkbox {...probe}>Email me</Checkbox>,
    target: () => screen.getByRole('checkbox'),
    host: () => labelOf(screen.getByRole('checkbox')),
    split: ['margin'],
  },
  RadioGroupItem: {
    render: (probe) => (
      <RadioGroup aria-label="Plan">
        <RadioGroupItem value="a" {...probe}>
          Basic
        </RadioGroupItem>
      </RadioGroup>
    ),
    target: () => screen.getByRole('radio'),
    host: () => labelOf(screen.getByRole('radio')),
    split: ['margin'],
  },
  Switch: {
    render: (probe) => <Switch {...probe}>Email me</Switch>,
    target: () => screen.getByRole('switch'),
    host: () => labelOf(screen.getByRole('switch')),
    split: ['margin'],
  },

  // part B: inner-target text controls with a wrapper. The margin, width and placement classes go on the root (the
  // popover anchor, the steppers' row); NumberInput keeps the width on the input, whose end edge holds the steppers.
  NumberInput: {
    render: (probe) => <NumberInput aria-label="Quantity" {...probe} />,
    target: () => screen.getByRole('spinbutton'),
    host: () => screen.getByRole('spinbutton').parentElement!,
    split: ['margin', 'placement'],
  },
  DatePicker: {
    render: (probe) => <DatePicker aria-label="Due date" {...probe} />,
    target: () => screen.getByRole('textbox'),
    host: () => screen.getByRole('textbox').parentElement!,
    split: ['margin', 'width', 'placement'],
  },
  Combobox: {
    render: (probe) => <Combobox aria-label="Country" options={OPTIONS} {...probe} />,
    target: () => screen.getByRole('combobox'),
    host: () => screen.getByRole('combobox').parentElement!,
    split: ['margin', 'width', 'placement'],
  },
  MultiSelect: {
    render: (probe) => <MultiSelect aria-label="Countries" options={OPTIONS} {...probe} />,
    // The field box: the bordered element around the chips and the text input.
    target: () => screen.getByRole('combobox').parentElement!,
    host: () => screen.getByRole('combobox').parentElement!.parentElement!,
    split: ['margin', 'width', 'placement'],
  },

  // Part C. ProgressBar with a label: className on the bar, margins on the column of label and bar.
  ProgressBar: {
    render: (probe) => <ProgressBar label="Upload" value={40} {...probe} />,
    target: () => screen.getByRole('progressbar'),
    host: () => screen.getByRole('progressbar').parentElement!,
    split: ['margin'],
  },
  // The root takes className and, since #1099, style (the button takes the `ref` and the other HTML props).
  FileUpload: { render: (probe) => <FileUpload {...probe} />, target: outer },
  // Horizontal: className on the list, margins on the scroll box that also holds the edge indicators.
  TabsList: {
    render: (probe) => (
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections" {...probe}>
          <TabsTrigger value="a">A</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body</TabsContent>
      </Tabs>
    ),
    target: () => screen.getByRole('tablist'),
    host: () => screen.getByRole('tablist').parentElement!,
    split: ['margin'],
  },
  // In the panel presentation the library's size and position classes win (JSDoc of `className`).
  MenuContent: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent {...probe}>
          <MenuItem>Edit</MenuItem>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('menu'),
  },
  // Transparent wrappers: the heading holds the trigger only, the `li` the link only.
  AccordionTrigger: {
    render: (probe) => (
      <Accordion type="single">
        <AccordionItem value="a">
          <AccordionTrigger {...probe}>First</AccordionTrigger>
          <AccordionContent>Body</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
    target: () => screen.getByRole('button'),
  },
  AppShellNavLink: {
    render: (probe) => (
      <AppShell>
        <AppShellNav aria-label="Sections">
          <AppShellNavLink href="/a" {...probe}>
            Section A
          </AppShellNavLink>
        </AppShellNav>
      </AppShell>
    ),
    target: () => screen.getByRole('link', { name: 'Section A', hidden: true }),
  },
  // The content element (its padding sits in an inner `div`).
  AccordionContent: {
    render: (probe) => (
      <Accordion type="single" defaultValue="a">
        <AccordionItem value="a">
          <AccordionTrigger>First</AccordionTrigger>
          <AccordionContent {...probe}>Body</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
    target: () => screen.getByRole('region'),
  },
  CollapsibleContent: {
    render: (probe) => (
      <Collapsible defaultOpen>
        <CollapsibleTrigger>More</CollapsibleTrigger>
        <CollapsibleContent {...probe}>Body</CollapsibleContent>
      </Collapsible>
    ),
    target: () => screen.getByText('Body').parentElement!,
  },
  // The link only: the room around an item is the `BreadcrumbItem`'s (JSDoc of `className`).
  BreadcrumbLink: {
    render: (probe) => (
      <Breadcrumb>
        <BreadcrumbItem>
          <BreadcrumbLink href="/a" {...probe}>
            Home
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbItem>
          <BreadcrumbPage>Here</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>
    ),
    target: () => screen.getByRole('link', { name: 'Home' }),
  },
  Textarea: { render: (probe) => <Textarea aria-label="Notes" autoResize {...probe} />, target: () => screen.getByRole('textbox') },

  // Host components: the outermost element (the `ref` element) takes className and style.
  Button: { render: (probe) => <Button {...probe}>Save</Button>, target: () => screen.getByRole('button') },
  Icon: { render: (probe) => <Icon {...probe}>{svg}</Icon>, target: () => only('svg') },
  Avatar: { render: (probe) => <Avatar name="Ada Lovelace" {...probe} />, target: outer },
  StatusBadge: { render: (probe) => <StatusBadge tone="warning" {...probe}>Late</StatusBadge>, target: outer },
  Spinner: { render: (probe) => <Spinner label="Loading" {...probe} />, target: outer },
  MessageStrip: { render: (probe) => <MessageStrip {...probe}>Saved</MessageStrip>, target: outer },
  Text: { render: (probe) => <Text {...probe}>Body</Text>, target: outer },
  Title: { render: (probe) => <Title level={2} {...probe}>Heading</Title>, target: outer },
  TruncatedText: { render: (probe) => <TruncatedText {...probe}>A long text</TruncatedText>, target: outer },
  Divider: { render: (probe) => <Divider {...probe} />, target: outer },
  Input: { render: (probe) => <Input aria-label="Name" {...probe} />, target: () => screen.getByRole('textbox') },
  Select: { render: (probe) => <Select aria-label="Country" options={OPTIONS} {...probe} />, target: () => screen.getByRole('combobox') },
  Field: {
    render: (probe) => (
      <Field label="Name" {...probe}>
        <Input />
      </Field>
    ),
    target: outer,
  },
  FieldMessage: { render: (probe) => <FieldMessage id="m" tone="error" {...probe}>Required</FieldMessage>, target: outer },
  Calendar: { render: (probe) => <Calendar aria-label="Due" today="2026-03-10" {...probe} />, target: outer },
  Card: { render: (probe) => <Card {...probe}>Body</Card>, target: outer },
  CardHeader: { render: (probe) => <CardHeader {...probe}>Head</CardHeader>, target: outer },
  CardTitle: { render: (probe) => <CardTitle {...probe}>Title</CardTitle>, target: outer },
  CardDescription: { render: (probe) => <CardDescription {...probe}>Text</CardDescription>, target: outer },
  CardBody: { render: (probe) => <CardBody {...probe}>Body</CardBody>, target: outer },
  CardFooter: { render: (probe) => <CardFooter {...probe}>Foot</CardFooter>, target: outer },
  DescriptionList: {
    render: (probe) => (
      <DescriptionList {...probe}>
        <DescriptionListItem label="Total">120</DescriptionListItem>
      </DescriptionList>
    ),
    target: outer,
  },
  DescriptionListItem: {
    render: (probe) => (
      <DescriptionList>
        <DescriptionListItem label="Total" {...probe}>
          120
        </DescriptionListItem>
      </DescriptionList>
    ),
    target: () => outer().firstElementChild!,
  },
  DescriptionListStatus: { render: (probe) => <DescriptionListStatus status="Open" detail="Today" {...probe} />, target: outer },
  Breadcrumb: {
    render: (probe) => (
      <Breadcrumb {...probe}>
        <BreadcrumbItem>
          <BreadcrumbPage>Here</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>
    ),
    target: () => screen.getByRole('navigation'),
  },
  BreadcrumbItem: {
    render: (probe) => (
      <Breadcrumb>
        <BreadcrumbItem {...probe}>
          <BreadcrumbPage>Here</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>
    ),
    target: () => screen.getByRole('listitem'),
  },
  BreadcrumbPage: {
    render: (probe) => (
      <Breadcrumb>
        <BreadcrumbItem>
          <BreadcrumbPage {...probe}>Here</BreadcrumbPage>
        </BreadcrumbItem>
      </Breadcrumb>
    ),
    target: () => screen.getByText('Here'),
  },
  Pagination: { render: (probe) => <Pagination page={2} pageCount={5} {...probe} />, target: () => screen.getByRole('navigation') },
  PageLayout: { render: (probe) => <PageLayout title="Reports" {...probe} />, target: outer },
  PageInfo: { render: (probe) => <PageInfo items={[{ id: 'a', label: 'Open', value: '3' }]} {...probe} />, target: outer },
  ActionBar: {
    render: (probe) => <ActionBar aria-label="Tools" actions={[{ id: 'a', label: 'Add', onSelect: () => {} }]} {...probe} />,
    target: () => screen.getByRole('toolbar'),
  },
  RadioGroup: {
    render: (probe) => (
      <RadioGroup aria-label="Plan" {...probe}>
        <RadioGroupItem value="a">Basic</RadioGroupItem>
      </RadioGroup>
    ),
    target: () => screen.getByRole('radiogroup'),
  },
  Skeleton: { render: (probe) => <Skeleton {...probe} />, target: outer },
  Tabs: {
    render: (probe) => (
      <Tabs defaultValue="a" {...probe}>
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">A</TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body</TabsContent>
      </Tabs>
    ),
    target: outer,
  },
  TabsTrigger: {
    render: (probe) => (
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a" {...probe}>
            A
          </TabsTrigger>
        </TabsList>
        <TabsContent value="a">Body</TabsContent>
      </Tabs>
    ),
    target: () => screen.getByRole('tab'),
  },
  TabsContent: {
    render: (probe) => (
      <Tabs defaultValue="a">
        <TabsList aria-label="Sections">
          <TabsTrigger value="a">A</TabsTrigger>
        </TabsList>
        <TabsContent value="a" {...probe}>
          Body
        </TabsContent>
      </Tabs>
    ),
    target: () => screen.getByRole('tabpanel'),
  },
  Collapsible: {
    render: (probe) => (
      <Collapsible {...probe}>
        <CollapsibleTrigger>More</CollapsibleTrigger>
      </Collapsible>
    ),
    target: outer,
  },
  CollapsibleTrigger: {
    render: (probe) => (
      <Collapsible>
        <CollapsibleTrigger {...probe}>More</CollapsibleTrigger>
      </Collapsible>
    ),
    target: () => screen.getByRole('button'),
  },
  Accordion: {
    render: (probe) => (
      <Accordion type="single" {...probe}>
        <AccordionItem value="a">
          <AccordionTrigger>First</AccordionTrigger>
          <AccordionContent>Body</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
    target: outer,
  },
  AccordionItem: {
    render: (probe) => (
      <Accordion type="single">
        <AccordionItem value="a" {...probe}>
          <AccordionTrigger>First</AccordionTrigger>
          <AccordionContent>Body</AccordionContent>
        </AccordionItem>
      </Accordion>
    ),
    target: () => outer().firstElementChild!,
  },
  AppShell: {
    render: (probe) => (
      <AppShell {...probe}>
        <AppShellMain>Body</AppShellMain>
      </AppShell>
    ),
    target: outer,
  },
  AppShellHeader: {
    render: (probe) => (
      <AppShell>
        <AppShellHeader start={<span>App</span>} {...probe} />
      </AppShell>
    ),
    target: () => screen.getByRole('banner'),
  },
  AppShellMain: {
    render: (probe) => (
      <AppShell>
        <AppShellMain {...probe}>Body</AppShellMain>
      </AppShell>
    ),
    target: () => screen.getByRole('main'),
  },
  AppShellNav: {
    render: (probe) => (
      <AppShell>
        <AppShellHeader start={<AppShellNavTrigger />} />
        <AppShellNav aria-label="Sections" {...probe} />
      </AppShell>
    ),
    target: () => screen.getByRole('navigation', { hidden: true }),
  },
  AppShellNavTrigger: {
    render: (probe) => (
      <AppShell>
        <AppShellHeader start={<AppShellNavTrigger {...probe} />} />
        <AppShellNav aria-label="Sections" />
      </AppShell>
    ),
    target: () => screen.getByRole('button', { hidden: true }),
  },
  AppLauncher: { render: (probe) => <AppLauncher apps={[{ id: 'one', label: 'App one', href: '/one' }]} {...probe} />, target: outer },
  AppSwitcher: {
    render: ({ className }) => <AppSwitcher apps={[{ id: 'one', label: 'App one', href: '/one' }]} currentAppId="one" className={className} />,
    target: () => screen.getByRole('button'),
    noStyle: 'its props are not HTML attributes: className only, on the trigger',
  },
  MenuTrigger: {
    render: (probe) => (
      <Menu>
        <MenuTrigger {...probe}>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem>Edit</MenuItem>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('button'),
  },
  MenuItem: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem {...probe}>Edit</MenuItem>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('menuitem'),
  },
  MenuLinkItem: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuLinkItem href="/a" {...probe}>
            Open
          </MenuLinkItem>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('menuitem'),
  },
  MenuLabel: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuGroup>
            <MenuLabel {...probe}>Group</MenuLabel>
            <MenuItem>Edit</MenuItem>
          </MenuGroup>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByText('Group'),
  },
  MenuSeparator: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuItem>Edit</MenuItem>
          <MenuSeparator {...probe} />
          <MenuItem>Delete</MenuItem>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('separator'),
  },
  MenuGroup: {
    render: (probe) => (
      <Menu defaultOpen>
        <MenuTrigger>Actions</MenuTrigger>
        <MenuContent>
          <MenuGroup {...probe}>
            <MenuItem>Edit</MenuItem>
          </MenuGroup>
        </MenuContent>
      </Menu>
    ),
    target: () => screen.getByRole('group'),
  },
  ListReport: { render: (probe) => <ReportHost part="report" probe={probe} />, target: outer },
  ListReportTable: { render: (probe) => <ReportHost part="table" probe={probe} />, target: outer },
  ListReportFilterBar: { render: (probe) => <ReportHost part="bar" probe={probe} />, target: outer },
  SearchField: {
    render: (probe) => <SearchField table={{ searchDraft: '', setSearchDraft: () => {}, commitSearch: () => {} }} {...probe} />,
    target: outer,
  },
  FilterPills: {
    render: (probe) => <FilterPills table={{ filters: [{ id: 'all', label: 'All' }], filter: 'all', setFilter: () => {} }} {...probe} />,
    target: outer,
  },
  ObjectPage: { render: (probe) => <ObjectPage {...probe} />, target: outer },
  ObjectPageHeader: {
    render: (probe) => (
      <ObjectPage>
        <ObjectPageHeader title="Invoice" {...probe} />
      </ObjectPage>
    ),
    // The header's root: the title sits in its identity block, in the title row.
    target: () => screen.getByRole('heading', { name: 'Invoice' }).parentElement!.parentElement!.parentElement!,
  },
  ObjectPageSection: {
    render: (probe) => (
      <ObjectPage>
        <ObjectPageSection id="general" title="General" {...probe}>
          Body
        </ObjectPageSection>
      </ObjectPage>
    ),
    target: () => only('section'),
  },
  ObjectPageFooter: {
    render: (probe) => (
      <ObjectPage>
        <ObjectPageFooter visible message="Unsaved changes" {...probe} />
      </ObjectPage>
    ),
    target: () => screen.getByText('Unsaved changes').closest('[class~="probe-class"]') ?? screen.getByText('Unsaved changes'),
  },
  ToastProvider: { render: (probe) => <ToastProvider {...probe}>App</ToastProvider>, target: () => screen.getByRole('status').parentElement! },
  DialogContent: {
    render: (probe) => (
      <Dialog defaultOpen>
        <DialogContent {...probe}>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>
    ),
    target: () => screen.getByRole('dialog'),
  },
  ...Object.fromEntries(
    (
      [
        ['DialogHeader', DialogHeader],
        ['DialogTitle', DialogTitle],
        ['DialogDescription', DialogDescription],
        ['DialogBody', DialogBody],
        ['DialogFooter', DialogFooter],
      ] as const
    ).map(([name, Part]) => [
      name,
      {
        render: (probe: Probe) => (
          <Dialog defaultOpen>
            <DialogContent aria-describedby={undefined}>
              {name === 'DialogTitle' ? null : <DialogTitle>Title</DialogTitle>}
              <Part {...probe}>Part</Part>
            </DialogContent>
          </Dialog>
        ),
        target: () => screen.getByText('Part'),
      },
    ]),
  ),
  SheetContent: {
    render: (probe) => (
      <Sheet defaultOpen>
        <SheetContent {...probe}>
          <SheetTitle>Title</SheetTitle>
        </SheetContent>
      </Sheet>
    ),
    target: () => screen.getByRole('dialog'),
  },
  ...Object.fromEntries(
    (
      [
        ['SheetHeader', SheetHeader],
        ['SheetTitle', SheetTitle],
        ['SheetDescription', SheetDescription],
        ['SheetBody', SheetBody],
        ['SheetFooter', SheetFooter],
      ] as const
    ).map(([name, Part]) => [
      name,
      {
        render: (probe: Probe) => (
          <Sheet defaultOpen>
            <SheetContent aria-describedby={undefined}>
              {name === 'SheetTitle' ? null : <SheetTitle>Title</SheetTitle>}
              <Part {...probe}>Part</Part>
            </SheetContent>
          </Sheet>
        ),
        target: () => screen.getByText('Part'),
      },
    ]),
  ),
  DialogTrigger: {
    render: (probe) => (
      <Dialog>
        <DialogTrigger {...probe}>Open</DialogTrigger>
      </Dialog>
    ),
    target: () => screen.getByRole('button'),
  },
  SheetTrigger: {
    render: (probe) => (
      <Sheet>
        <SheetTrigger {...probe}>Open</SheetTrigger>
      </Sheet>
    ),
    target: () => screen.getByRole('button'),
  },
  DialogClose: {
    render: (probe) => (
      <Dialog defaultOpen>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Title</DialogTitle>
          <DialogClose {...probe}>Done</DialogClose>
        </DialogContent>
      </Dialog>
    ),
    target: () => screen.getByRole('button', { name: 'Done' }),
  },
  SheetClose: {
    render: (probe) => (
      <Sheet defaultOpen>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Title</SheetTitle>
          <SheetClose {...probe}>Done</SheetClose>
        </SheetContent>
      </Sheet>
    ),
    target: () => screen.getByRole('button', { name: 'Done' }),
  },
};

const HOOK = 'a hook: it renders no element';
const FUNCTION = 'a function: it renders no element';
/** Runtime exports with no `className` of their own, each with the reason. */
const EXCLUSIONS: Record<string, string> = {
  ConfirmDialog: 'no className: a composed dialog with its own layout (style it through its props)',
  Tooltip: 'no className: the bubble belongs to the library; the trigger is your own child',
  TooltipProvider: 'no element: a context provider',
  ObjectPageActions: 'no className: its place and its look are those of the header it is in',
  EmptyValue: 'no className: the dash takes the classes of the cell around it',
  Dialog: 'no element: the root of a dialog holds state only (DialogContent is the panel)',
  Sheet: 'no element: the root of a sheet holds state only (SheetContent is the panel)',
  Menu: 'no element: the root of a menu holds state only (MenuContent is the panel)',
  ValidationProvider: 'no element: a context provider',
  cn: FUNCTION,
  composeRefs: FUNCTION,
  defaultComboboxFilter: FUNCTION,
  getErrorSummary: FUNCTION,
  numberCell: FUNCTION,
  dateCell: FUNCTION,
  dateTimeCell: FUNCTION,
  statusCell: FUNCTION,
  booleanCell: FUNCTION,
  linkCell: FUNCTION,
  tagsCell: FUNCTION,
  useCombobox: HOOK,
  useConfirmDialog: HOOK,
  useDirtyGuard: HOOK,
  useFieldControl: HOOK,
  useFocusFirstInvalidField: HOOK,
  useListReport: HOOK,
  useListReportScrollRestoration: HOOK,
  useListReportUrlState: HOOK,
  useObjectPageForm: HOOK,
  useToast: HOOK,
};

describe('className and style placement (#1099)', () => {
  it('every runtime export of @formrail/core is a row or an exclusion with a reason', () => {
    checkCompleteness(core, ROWS_BY_EXPORT, EXCLUSIONS);
  });

  for (const [name, entry] of Object.entries(ROWS_BY_EXPORT)) {
    if (isTodo(entry)) it.todo(`${name} (${entry.todo})`);
    else it(name, () => checkPlacement(name, entry));
  }
});

// The checks themselves: a broken row or table fails, so a green contract means something.
describe('the contract checks fail on a broken row or table', () => {
  /** A control drawn as a label (the root) around an input (the target), with `className` split as `margin` asks. */
  const Inner = ({ className, style, margin = true }: Probe & { margin?: boolean }) => {
    const { host, rest } = margin ? splitHostClasses(className, ['margin']) : { host: '', rest: className };
    return (
      <label className={host || undefined}>
        <input aria-label="Probe" className={rest} style={style} />
      </label>
    );
  };
  const input = () => screen.getByRole('textbox');
  const root = () => labelOf(screen.getByRole('textbox'));
  const ok: PlacementRow = { render: (probe) => <Inner {...probe} />, target: input, host: root, split: ['margin'] };

  it('a right row passes', () => expect(() => checkPlacement('right', ok)).not.toThrow());

  // Each broken row breaks one check only, the others pass on it.
  it.each<[string, PlacementRow]>([
    [
      'className on another element',
      {
        ...ok,
        render: ({ className, style }) => {
          const { host, rest } = splitHostClasses(className, ['margin']);
          return (
            <label className={host}>
              <span className={PROBE_CLASS} />
              <input aria-label="Probe" className={rest.replace(PROBE_CLASS, '')} style={style} />
            </label>
          );
        },
      },
    ],
    [
      'style on another element',
      {
        ...ok,
        render: ({ className, style }) => {
          const { host, rest } = splitHostClasses(className, ['margin']);
          return (
            <label className={host} style={style}>
              <input aria-label="Probe" className={rest} />
            </label>
          );
        },
      },
    ],
    ['a split family left on the target', { ...ok, render: (probe) => <Inner {...probe} margin={false} /> }],
    ['a family split by a host row', { render: (probe) => <Inner {...probe} />, target: input }],
    ['a split row whose host is its target', { ...ok, render: (probe) => <Inner {...probe} margin={false} />, host: input }],
  ])('%s fails', (_, row) => expect(() => checkPlacement('broken', row)).toThrow());

  const exports = { One: 1, Two: 2 };
  it('a complete table passes', () => expect(() => checkCompleteness(exports, { One: ok }, { Two: 'a reason' })).not.toThrow());
  it.each<[string, Record<string, PlacementEntry>, Record<string, string>]>([
    ['an export with no row and no exclusion', { One: ok }, {}],
    ['a row of no export', { One: ok, Three: ok }, { Two: 'a reason' }],
    ['an exclusion of no export', { One: ok }, { Two: 'a reason', Three: 'a reason' }],
    ['both a row and an exclusion', { One: ok, Two: ok }, { Two: 'a reason' }],
    ['an exclusion with no reason', { One: ok }, { Two: ' ' }],
  ])('%s fails', (_, rows, exclusions) => expect(() => checkCompleteness(exports, rows, exclusions)).toThrow());
});
