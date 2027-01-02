// Internal fixture for the condensed header of the Object Page (e2e/object-page-condensed-header.spec.ts): the popups
// opened from the `status` of the header; for the header of a phone (e2e/object-page-header-phone.spec.ts); and pages
// with one to four actions in the header and no footer, whatever the documented stories show (#1201). Not exported from the package, not a documented story, not photographed.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { StrictMode, useEffect, useState, type ReactNode } from 'react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { AsyncActionStatus } from '../async-action/async-action-status';
import { Button } from '../button/Button';
import { Combobox } from '../combobox/Combobox';
import { DatePicker } from '../date-picker/DatePicker';
import { Dialog, DialogBody, DialogContent, DialogTitle, DialogTrigger } from '../dialog/Dialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../menu/Menu';
import { MultiSelect } from '../multi-select/MultiSelect';
import { Divider } from '../divider/Divider';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { RECORD_STATUS_LABEL, RECORD_STATUS_TONE, getRecordDetail } from './demo-data';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageActions } from '../object-page/ObjectPageActions';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { Select } from '../select/Select';
import { StatusBadge } from '../status-badge/StatusBadge';

const meta = {
  title: 'Internal/ObjectPageHeaderFixtures',
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ['!autodocs', 'internal', '!visual'],
  parameters: { layout: 'fullscreen', controls: { disable: true } },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const OPTIONS = [
  { value: 'pending', label: 'Pending' },
  { value: 'approved', label: 'Approved' },
];

const page = (status: ReactNode) => (
  <div style={{ height: '100dvh' }}>
    <ObjectPage>
      <ObjectPageHeader
        title="Record with a name that takes quite a few lines of a phone, as it is the name of the whole group"
        subtitle="Batch 42"
        status={status}
        actions={<Button variant="primary">Back to list</Button>}
      />
      {['General', 'Details', 'Notes'].map((title) => (
        <ObjectPageSection key={title} id={title.toLowerCase()} title={title}>
          <div style={{ height: 400 }}>{title}</div>
        </ObjectPageSection>
      ))}
    </ObjectPage>
  </div>
);

/** The menu is anchored to its trigger, which the condensed header of a phone puts out of sight without the focus in it. */
export const MenuInStatus: Story = {
  render: () =>
    page(
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary">Pending</Button>
        </MenuTrigger>
        <MenuContent presentation="menu" align="start">
          <MenuItem>Approve</MenuItem>
          <MenuItem>Reject</MenuItem>
        </MenuContent>
      </Menu>,
    ),
};

/** A combobox with no `aria-haspopup`: its role says that it has a list. */
export const SelectInStatus: Story = {
  render: () => page(<Select aria-label="Status" defaultValue="pending" options={OPTIONS} />),
};

export const MultiSelectInStatus: Story = {
  render: () => page(<MultiSelect aria-label="Status" defaultValue={['pending']} options={OPTIONS} />),
};

export const ComboboxInStatus: Story = {
  render: () => page(<Combobox aria-label="Status" presentation="popover" defaultValue="pending" options={OPTIONS} />),
};

export const DatePickerInStatus: Story = {
  render: () => page(<DatePicker aria-label="Due date" />),
};

export const DialogInStatus: Story = {
  render: () =>
    page(
      <Dialog>
        <DialogTrigger asChild>
          <Button variant="secondary">Pending</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogTitle>Status</DialogTitle>
          <DialogBody>
            <Button variant="secondary">Approve</Button>
          </DialogBody>
        </DialogContent>
      </Dialog>,
    ),
};

const choice = (name: string, form?: string) => (
  <fieldset style={{ display: 'flex', margin: 0, border: 0, padding: 0 }}>
    {['low', 'high'].map((value) => (
      <label key={value}>
        <input type="radio" name={name} value={value} form={form} defaultChecked={value === 'high'} />
        {value}
      </label>
    ))}
  </fieldset>
);

/** Native choices already made when the page is mounted: of a form elsewhere in the page, and of the form the page is in. */
export const RadioInStatus: Story = {
  render: () => (
    <>
      <form id="elsewhere" />
      <form id="around">
        {page(
          <>
            {choice('priority', 'elsewhere')}
            {choice('channel')}
          </>,
        )}
      </form>
    </>
  ),
};

interface PhoneArgs {
  headingLevel: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  /** The `className` of the header. */
  className: string;
  actions: 'none' | 'icon' | 'one' | 'edit' | 'approve' | 'two' | 'three' | 'four' | 'divided' | 'image' | 'many' | 'nothing' | 'silent' | 'hollow' | 'hidden' | 'gone';
  status: boolean;
  /** Why the icon-only action is unavailable; empty when it is available. */
  reason: string;
  /** The name of the way back; empty: none. */
  back: string;
  /** Where it leads; empty: a button. */
  href: string;
  /** A link at the end of the title. */
  link: boolean;
  /** Empty: the direction of the document. */
  dir: '' | 'rtl';
  onNavigate: () => void;
}

const more = (reason: string) => (
  <Button size="icon-md" variant="secondary" aria-label="More actions" disabledReason={reason || undefined}>
    <svg viewBox="0 0 16 16" fill="currentColor">
      <circle cx="3" cy="8" r="1.5" />
      <circle cx="8" cy="8" r="1.5" />
      <circle cx="13" cy="8" r="1.5" />
    </svg>
  </Button>
);
const Nothing = () => null;
const phoneActions = (reason: string): Record<PhoneArgs['actions'], ReactNode> => ({
  none: undefined,
  icon: more(reason),
  one: <Button variant="secondary">Back to list</Button>,
  edit: <Button variant="secondary">Edit</Button>,
  approve: <Button variant="primary">Approve</Button>,
  two: (
    <>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  three: (
    <>
      <Button variant="secondary">Edit</Button>
      <Button variant="secondary">Duplicate</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  four: (
    <>
      <Button variant="secondary">Edit</Button>
      <Button variant="secondary">Duplicate</Button>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve</Button>
    </>
  ),
  divided: (
    <>
      <Button variant="secondary">Edit</Button>
      <Divider orientation="vertical" spacing="none" />
      <Divider orientation="vertical" spacing="none" decorative />
      <Divider spacing="none" className="w-6" />
      <Button variant="primary">Approve</Button>
    </>
  ),
  image: (
    <Button size="icon-md" variant="secondary" aria-label="More actions">
      <img alt="" width="16" height="16" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" />
    </Button>
  ),
  many: (
    <>
      <Button variant="secondary">Request more information</Button>
      <Button variant="secondary">Put on hold</Button>
      <Button variant="secondary">Reject</Button>
      <Button variant="primary">Approve and schedule payment</Button>
      {more(reason)}
    </>
  ),
  nothing: <Nothing />,
  // Nothing to see: a status for assistive technology alone, an empty element, an action hidden in the two ways.
  silent: <span role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Saved</span>,
  hollow: <span />,
  hidden: <button hidden>Edit</button>,
  gone: <Button style={{ display: 'none' }}>Edit</Button>,
});

/** The size of the title and the place of the actions: the test chooses the level, the title and the actions. */
export const Phone: StoryObj<PhoneArgs> = {
  args: { headingLevel: 1, title: 'SO-2026-14207', subtitle: 'Riverside warehouse', className: '', actions: 'one', status: false, reason: '', back: '', href: '', link: false, dir: '', onNavigate: fn() },
  render: ({ headingLevel, title, subtitle, className, actions, status, reason, back, href, link, dir, onNavigate }) => (
    <div dir={dir || undefined} style={{ height: '100dvh' }}>
      <ObjectPage headingLevel={headingLevel}>
        <ObjectPageHeader
          className={className}
          back={back ? { label: back, href, onNavigate } : undefined}
          title={
            link ? (
              <>
                {title} <a href="#details">Details</a>
              </>
            ) : (
              title
            )
          }
          subtitle={subtitle}
          status={status ? 'Waiting for approval' : undefined}
          actions={phoneActions(reason)[actions]}
        />
        {['General', 'Details', 'Notes'].map((name) => (
          <ObjectPageSection key={name} id={name.toLowerCase()} title={name}>
            <div style={{ height: 400 }}>{name}</div>
          </ObjectPageSection>
        ))}
      </ObjectPage>
    </div>
  ),
};

const RECORD = getRecordDetail('rec-42');
const LONG_TITLE = `Record ${RECORD.code}: a deliberately long name that wraps over several lines because a title is never truncated, kept by its owner for the whole group`;
const LONG_SUBTITLE = `Owner: ${RECORD.ownerName} · Due ${RECORD.dueOn}`;
const SECTION_TITLES = ['General', 'Details', 'Location', 'Items', 'Tags', 'Attachments', 'Notes', 'History'];
const statusBadge = <StatusBadge tone={RECORD_STATUS_TONE[RECORD.status]}>{RECORD_STATUS_LABEL[RECORD.status]}</StatusBadge>;

/** Sections of different heights; the last one holds a Field. */
const sections = (count: number) =>
  SECTION_TITLES.slice(0, count).map((title, i) => (
    <ObjectPageSection key={title} id={`section-${i + 1}`} title={title}>
      <div style={{ height: 80 + (i % 4) * 90, background: 'var(--color-rop-blue-50, #eef5fc)', borderRadius: 8, padding: 12, boxSizing: 'border-box' }}>
        Content of {title}
      </div>
      {i === count - 1 ? (
        <div style={{ marginTop: 12 }}>
          <Field label="Internal notes" help="Visible to the team only.">
            <Input />
          </Field>
        </div>
      ) : null}
    </ObjectPageSection>
  ));

const FRAME = { height: '100dvh', boxSizing: 'border-box', background: 'var(--color-rop-surface, #fff)' } as const;

/** A long title, a status and two actions in the header; six sections, no footer. */
export const TwoActions: Story = {
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={LONG_TITLE}
          subtitle={LONG_SUBTITLE}
          status={statusBadge}
          actions={
            <>
              <Button variant="secondary">Export</Button>
              <Button variant="primary">Archive</Button>
            </>
          }
        />
        {sections(6)}
      </ObjectPage>
    </div>
  ),
};

/** Four actions with long labels in the header: more than a row of a phone holds. */
export const ManyActions: Story = {
  render: () => (
    <div style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={LONG_TITLE}
          subtitle={LONG_SUBTITLE}
          status={statusBadge}
          actions={
            <>
              <Button variant="secondary">Request more information</Button>
              <Button variant="secondary">Put on hold</Button>
              <Button variant="secondary">Export</Button>
              <Button variant="primary">Archive and schedule a review</Button>
            </>
          }
        />
        {sections(2)}
      </ObjectPage>
    </div>
  ),
};

interface ChangingArgs {
  headingLevel: 1 | 2 | 3 | 4;
  sectionCount: number;
  title: string;
  subtitle: string;
  showActions: boolean;
  showStatus: boolean;
  onExport: () => void;
  onArchive: () => void;
}

/** The test changes the title, the subtitle, the status, the two actions and the number of sections. The play leaves the page scrolled to its last field. */
export const ChangingHeader: StoryObj<ChangingArgs> = {
  args: {
    headingLevel: 1,
    sectionCount: 4,
    title: `Record ${RECORD.code}`,
    subtitle: RECORD.name,
    showActions: true,
    showStatus: true,
    onExport: fn(),
    onArchive: fn(),
  },
  render: ({ headingLevel, sectionCount, title, subtitle, showActions, showStatus, onExport, onArchive }) => (
    <div style={FRAME}>
      <ObjectPage headingLevel={headingLevel}>
        <ObjectPageHeader
          title={title}
          subtitle={subtitle}
          status={showStatus ? statusBadge : undefined}
          actions={
            showActions ? (
              <>
                <Button variant="secondary" onClick={onExport}>
                  Export
                </Button>
                <Button variant="primary" onClick={onArchive}>
                  Archive
                </Button>
              </>
            ) : undefined
          }
        />
        {sections(sectionCount)}
      </ObjectPage>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const scroller = canvasElement.querySelector('[data-object-page-scroller]') as HTMLElement;
    const field = canvas.getByRole('textbox', { name: 'Internal notes' });
    await userEvent.click(field);
    await expect(field).toHaveFocus();
    await waitFor(() => {
      const box = field.getBoundingClientRect();
      const area = scroller.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(area.top);
      expect(box.bottom).toBeLessThanOrEqual(area.bottom);
    });
    if (args.showActions) {
      await userEvent.click(canvas.getByRole('button', { name: 'Archive' }));
      await expect(args.onArchive).toHaveBeenCalledTimes(1);
    }
  },
};

interface DataArgs {
  /** The labels of the actions; one that ends in "!" is the primary, in "~" destructive, in "?" unavailable with a reason. */
  labels: string[];
  /** The same actions as `ObjectPageActions`, or as buttons in the order the bar draws them. */
  as: 'data' | 'nodes';
  title: string;
  status: boolean;
  back: boolean;
  dir: '' | 'rtl';
  sectionHeight: number;
  onAction: (label: string) => void;
}

const parse = (text: string) => ({ label: text.replace(/[!~?]$/, ''), primary: text.endsWith('!'), danger: text.endsWith('~'), reason: text.endsWith('?') });

function DataPage({ labels, as, title, status, back, dir, sectionHeight, onAction }: DataArgs) {
  const [asked, setAsked] = useState('');
  const actions = labels.map(parse);
  const main = actions.find(({ primary }) => primary) ?? actions[0];
  const select = (label: string) => {
    onAction(label);
    if (label === 'Delete') setAsked(label);
  };
  return (
    <div dir={dir || undefined} style={FRAME}>
      <ObjectPage>
        <ObjectPageHeader
          title={title}
          subtitle={LONG_SUBTITLE}
          status={status ? statusBadge : undefined}
          back={back ? { label: 'Back to records', onNavigate: () => {} } : undefined}
          actions={
            as === 'data' ? (
              <ObjectPageActions
                items={actions.map(({ label, primary, danger, reason }) => ({
                  id: label,
                  label,
                  emphasis: primary ? 'primary' : undefined,
                  tone: danger ? 'danger' : undefined,
                  disabledReason: reason ? 'Only the owner can do this' : undefined,
                  onSelect: () => select(label),
                }))}
              />
            ) : (
              [...actions.filter((action) => action !== main), ...(main ? [main] : [])].map(({ label, primary }) => (
                <Button key={label} variant={primary ? 'primary' : 'secondary'}>
                  {label}
                </Button>
              ))
            )
          }
        />
        {SECTION_TITLES.slice(0, 3).map((name) => (
          <ObjectPageSection key={name} id={name.toLowerCase()} title={name}>
            <div style={{ height: sectionHeight }}>{name}</div>
          </ObjectPageSection>
        ))}
      </ObjectPage>
      <Dialog open={asked !== ''} onOpenChange={() => setAsked('')}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Are you sure?</DialogTitle>
          <DialogBody>
            <Button variant="secondary" onClick={() => setAsked('')}>
              Cancel
            </Button>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The actions as data, or the same as buttons (e2e/object-page-actions.spec.ts). No play function. */
export const ActionsAsData: StoryObj<DataArgs> = {
  args: {
    labels: ['Edit', 'Duplicate', 'Export', 'Approve!', 'Delete~'],
    as: 'data',
    title: LONG_TITLE,
    status: true,
    back: false,
    dir: '',
    sectionHeight: 400,
    onAction: fn(),
  },
  render: (args) => (
    <StrictMode>
      <DataPage {...args} />
    </StrictMode>
  ),
};

const MATRIX = {
  en: {
    titles: ['SO-2026-14207', 'Riverside warehouse extension', 'Replacement of the cooling units in the north warehouse', 'Supply and installation of the cooling units for the north and south warehouses', LONG_TITLE],
    labels: [
      ['Approve', 'Edit', 'Duplicate', 'Export', 'Print', 'Archive'],
      ['Request more information', 'Put on hold', 'Duplicate', 'Print the summary sheet', 'Export', 'Share with the team'],
    ],
  },
  ar: {
    titles: ['طلب 14207', 'توسعة مستودع ضفة النهر', 'استبدال وحدات التبريد في المستودع الشمالي للشركة', 'توريد وتركيب وحدات التبريد للمستودعين الشمالي والجنوبي مع أعمال الصيانة', 'توريد وتركيب وحدات التبريد للمستودعين الشمالي والجنوبي مع أعمال الصيانة الدورية لمدة ثلاث سنوات وتدريب فريق التشغيل على الأجهزة الجديدة'],
    labels: [
      ['موافقة', 'تعديل', 'نسخ', 'تصدير', 'طباعة', 'أرشفة'],
      ['طلب مزيد من المعلومات', 'تعليق الطلب', 'نسخ', 'طباعة ورقة الملخص', 'تصدير', 'مشاركة مع الفريق'],
    ],
  },
};

/**
 * 120 headers, twice: five titles, with and without a status, one to six actions, short and long labels; as data and as buttons.
 * `title`: only the headers with that one, from 1 (0: all).
 */
export const ActionsMatrix: StoryObj<{ lang: 'en' | 'ar'; back: boolean; title: number }> = {
  args: { lang: 'en', back: false, title: 0 },
  render: ({ lang, back, title: only }) => (
    <div dir={lang === 'ar' ? 'rtl' : undefined} lang={lang}>
      {MATRIX[lang].titles.flatMap((title, t) =>
        (only && only !== t + 1 ? [] : [false, true]).flatMap((status) =>
          MATRIX[lang].labels.flatMap((labels, l) =>
            labels.flatMap((_, last) =>
              (['data', 'nodes'] as const).map((as) => {
                const name = `title ${t + 1}, ${last + 1} ${l ? 'long' : 'short'} actions${status ? ', status' : ''}`;
                const [main, ...others] = labels.slice(0, last + 1);
                return (
                  <div key={name + as} data-case={name} data-as={as} style={{ height: 300 }}>
                    <ObjectPage>
                      <ObjectPageHeader
                        title={title}
                        subtitle={LONG_SUBTITLE}
                        status={status ? statusBadge : undefined}
                        back={back ? { label: 'Back to records' } : undefined}
                        actions={
                          as === 'data' ? (
                            <ObjectPageActions items={[main!, ...others].map((label, i) => ({ id: label, label, emphasis: i ? undefined : 'primary', onSelect: () => {} }))} />
                          ) : (
                            [...others, main!].map((label) => (
                              <Button key={label} variant={label === main ? 'primary' : 'secondary'}>
                                {label}
                              </Button>
                            ))
                          )
                        }
                      />
                      <ObjectPageSection id="general" title="General">
                        <div style={{ height: 600 }} />
                      </ObjectPageSection>
                    </ObjectPage>
                  </div>
                );
              }),
            ),
          ),
        ),
      )}
    </div>
  ),
};

const DISC = (
  <svg viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" />
  </svg>
);

/** Every action has the same status, set by a `rop-status` event of the page: a click would close the menu (e2e/object-page-action-status.spec.ts). */
export const ActionStatuses: Story = {
  render: function ActionStatuses() {
    const [actionStatus, setStatus] = useState<AsyncActionStatus>('idle');
    const [runs, setRuns] = useState<string[]>([]);
    useEffect(() => {
      const set = (event: Event) => setStatus((event as CustomEvent<AsyncActionStatus>).detail);
      window.addEventListener('rop-status', set);
      return () => window.removeEventListener('rop-status', set);
    }, []);
    const action = (label: string) => ({ id: label, label, actionStatus, onSelect: () => setRuns((before) => [...before, label]) });
    return (
      <div style={{ height: '100dvh' }}>
        <ObjectPage>
          <ObjectPageHeader
            title="Record REC-0042"
            subtitle="Riverside office"
            actions={
              <ObjectPageActions
                items={[
                  { ...action('Approve'), icon: DISC, emphasis: 'primary' },
                  { ...action('Share'), priority: 1 },
                  { ...action('Export'), icon: DISC, overflow: 'always' },
                  { ...action('Synchronize'), overflow: 'always' },
                  { ...action('Delete'), tone: 'danger' },
                ]}
              />
            }
          />
          <ObjectPageSection id="general" title="General">
            <div style={{ height: 1600 }} data-testid="runs">{runs.join()}</div>
          </ObjectPageSection>
        </ObjectPage>
      </div>
    );
  },
};
