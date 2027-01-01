import type { Meta, StoryObj } from '@storybook/react-vite';
import { Button } from '../button/Button';
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../dialog/Dialog';
import { Field } from '../field/Field';
import { Input } from '../input/Input';
import { ObjectPage } from '../object-page/ObjectPage';
import { ObjectPageFooter } from '../object-page/ObjectPageFooter';
import { ObjectPageHeader } from '../object-page/ObjectPageHeader';
import { ObjectPageSection } from '../object-page/ObjectPageSection';
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '../sheet/Sheet';
import { Textarea } from '../textarea/Textarea';
import { ToastProvider } from '../toast/ToastProvider';
import { useToast } from '../toast/use-toast';

// Fixture of e2e/modal-keyboard.spec.ts: what a panel holds with the virtual keyboard open (#615). The field under
// test sits between two fillers, so the panel's body can scroll both ways; the toast provider is inside the panel.

interface FixtureArgs {
  panel: 'dialog' | 'sheet' | 'bottom-sheet';
  content: 'input' | 'textarea' | 'object-page';
}

const filler = <div style={{ height: 600 }}>Other details of the supplier.</div>;

const field = (content: FixtureArgs['content']) => (
  <Field label="Company name">{content === 'textarea' ? <Textarea rows={3} /> : <Input />}</Field>
);

function ShowToast() {
  const { show } = useToast();
  return (
    <Button variant="ghost" onClick={() => show({ description: 'Draft saved', action: { label: 'Undo', onClick: () => {} } })}>
      Notify
    </Button>
  );
}

function content(kind: FixtureArgs['content']) {
  if (kind !== 'object-page') {
    return (
      <>
        {filler}
        {field(kind)}
        {filler}
      </>
    );
  }
  return (
    <ObjectPage headingLevel={3}>
      <ObjectPageHeader title="Supplier" />
      <ObjectPageSection id="details" title="Details">
        {filler}
        {field(kind)}
        {filler}
      </ObjectPageSection>
      <ObjectPageFooter visible label="Save actions">
        <Button variant="primary">Apply</Button>
      </ObjectPageFooter>
    </ObjectPage>
  );
}

function KeyboardPage({ panel, content: kind }: FixtureArgs) {
  const [Root, Content, Header, Title, Body, Footer] =
    panel === 'dialog'
      ? [Dialog, DialogContent, DialogHeader, DialogTitle, DialogBody, DialogFooter]
      : [Sheet, SheetContent, SheetHeader, SheetTitle, SheetBody, SheetFooter];
  // The page under the panel, so that the story renders something of its own outside the portal.
  return (
    <main>
      <h1>Suppliers</h1>
      <Root defaultOpen>
        <Content aria-describedby={undefined} {...(panel === 'bottom-sheet' ? { side: 'bottom' as const, size: 'lg' as const } : {})}>
          <ToastProvider>
            <Header>
              <Title>Edit supplier</Title>
            </Header>
            <Body>{content(kind)}</Body>
            <Footer>
              <ShowToast />
            </Footer>
          </ToastProvider>
        </Content>
      </Root>
    </main>
  );
}

const meta: Meta<FixtureArgs> = {
  title: 'Internal/ModalKeyboardFixture',
  tags: ['!autodocs', 'internal', '!visual'],
  args: { panel: 'dialog', content: 'input' },
  render: (args) => <KeyboardPage {...args} />,
};

export default meta;
/** No play function: the e2e tests drive it with a stand-in keyboard. */
export const Manual: StoryObj<FixtureArgs> = {};
