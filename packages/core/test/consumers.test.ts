// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures');

function run(file: string): string[] {
  const out = execFileSync(process.execPath, [join(fixtures, file)], {
    cwd: resolve(here, '..'),
    encoding: 'utf8',
  });
  return JSON.parse(out) as string[];
}

const EXPORTS = [
  'Accordion',
  'AccordionContent',
  'AccordionItem',
  'AccordionTrigger',
  'ActionBar',
  'AppLauncher',
  'AppShell',
  'AppShellHeader',
  'AppShellMain',
  'AppShellNav',
  'AppShellNavLink',
  'AppShellNavTrigger',
  'AppSwitcher',
  'Avatar',
  'Breadcrumb',
  'BreadcrumbItem',
  'BreadcrumbLink',
  'BreadcrumbPage',
  'Button',
  'Calendar',
  'Card',
  'CardBody',
  'CardDescription',
  'CardFooter',
  'CardHeader',
  'CardTitle',
  'Checkbox',
  'Collapsible',
  'CollapsibleContent',
  'CollapsibleTrigger',
  'Combobox',
  'ConfirmDialog',
  'DatePicker',
  'DescriptionList',
  'DescriptionListItem',
  'DescriptionListStatus',
  'Dialog',
  'DialogBody',
  'DialogClose',
  'DialogContent',
  'DialogDescription',
  'DialogFooter',
  'DialogHeader',
  'DialogTitle',
  'DialogTrigger',
  'Divider',
  'EmptyValue',
  'Field',
  'FieldMessage',
  'FileUpload',
  'FilterPills',
  'Icon',
  'Input',
  'ListReport',
  'ListReportFilterBar',
  'ListReportTable',
  'Menu',
  'MenuContent',
  'MenuGroup',
  'MenuItem',
  'MenuLabel',
  'MenuLinkItem',
  'MenuSeparator',
  'MenuTrigger',
  'MessageStrip',
  'MultiSelect',
  'NumberInput',
  'ObjectPage',
  'ObjectPageActions',
  'ObjectPageFooter',
  'ObjectPageHeader',
  'ObjectPageSection',
  'PageInfo',
  'PageLayout',
  'Pagination',
  'ProgressBar',
  'RadioGroup',
  'RadioGroupItem',
  'SearchField',
  'Select',
  'Sheet',
  'SheetBody',
  'SheetClose',
  'SheetContent',
  'SheetDescription',
  'SheetFooter',
  'SheetHeader',
  'SheetTitle',
  'SheetTrigger',
  'Skeleton',
  'Spinner',
  'StatusBadge',
  'Switch',
  'Tabs',
  'TabsContent',
  'TabsList',
  'TabsTrigger',
  'Text',
  'Textarea',
  'Title',
  'ToastProvider',
  'Tooltip',
  'TooltipProvider',
  'TruncatedText',
  'ValidationProvider',
  'booleanCell',
  'cn',
  'composeRefs',
  'dateCell',
  'dateTimeCell',
  'defaultComboboxFilter',
  'getErrorSummary',
  'linkCell',
  'numberCell',
  'statusCell',
  'tagsCell',
  'useCombobox',
  'useConfirmDialog',
  'useDirtyGuard',
  'useFieldControl',
  'useFocusFirstInvalidField',
  'useListReport',
  'useListReportScrollRestoration',
  'useListReportUrlState',
  'useObjectPageForm',
  'useToast',
];

describe('built package consumers (requires a prior `npm run build`)', () => {
  it('a CommonJS consumer can require the public export from dist', () => {
    expect(run('consumer.cjs')).toEqual(EXPORTS);
  });

  it('an ESM consumer can import the public export from dist', () => {
    expect(run('consumer.mjs')).toEqual(EXPORTS);
  });

  // The fixture holds the accepted forms and, behind `@ts-expect-error`, the rejected ones: a type too narrow or
  // too wide is a compiler error.
  it('disabledReason accepts what its documentation recommends', () => {
    const tsc = join(dirname(createRequire(import.meta.url).resolve('typescript/package.json')), 'bin', 'tsc');
    const project = join(fixtures, 'disabled-reason-consumer');
    let output: string;
    try {
      output = execFileSync(process.execPath, [tsc, '-p', project, '--listFiles'], { encoding: 'utf8' });
    } catch (error) {
      output = (error as { stdout: string }).stdout;
    }
    expect(output.split('\n').filter((line) => line.includes('error TS'))).toEqual([]);
    // The published declarations, not the sources.
    expect(output).toContain(join('packages', 'core', 'dist', 'index.d.ts'));
  }, 60_000);
});
