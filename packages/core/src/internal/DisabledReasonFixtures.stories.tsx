// Internal fixtures for `disabledReason` (#775) in two compositions the public stories do not show, used by
// e2e/disabled-reason.spec.ts: a `Button` with a reason as the `asChild` child of a `MenuTrigger` (it must open
// nothing), and one inside an open modal `Dialog` (the page behind it is `pointer-events: none`, the hint must still
// take the pointer). Not exported from the package, and not tagged `visual`.
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { Button } from "../button/Button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../dialog/Dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "../menu/Menu";

interface FixtureArgs {
  disabledReason: string;
  onOpenChange: (open: boolean) => void;
  onSelect: () => void;
  onClick: () => void;
}

const meta: Meta<FixtureArgs> = {
  title: "Internal/DisabledReasonFixtures",
  // Test fixture, not a documented component: no Docs page; `internal`: hidden from the public sidebar (#296).
  tags: ["!autodocs", "internal"],
  parameters: { layout: "padded" },
  argTypes: {
    disabledReason: { control: "text" },
    onOpenChange: { control: false },
    onSelect: { control: false },
    onClick: { control: false },
  },
  args: {
    disabledReason: "Select at least one record",
    onOpenChange: fn(),
    onSelect: fn(),
    onClick: fn(),
  },
};

export default meta;
type Story = StoryObj<FixtureArgs>;

/** A `Button` with a reason as the trigger of a menu: Tab reaches it and shows the reason; nothing opens the menu. */
export const MenuTriggerButton: Story = {
  render: ({ disabledReason, onOpenChange, onSelect }) => (
    <div style={{ display: "flex", gap: 12 }}>
      <Button>Select all</Button>
      <Menu onOpenChange={onOpenChange}>
        <MenuTrigger asChild>
          <Button disabledReason={disabledReason}>Export</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem onSelect={onSelect}>As CSV</MenuItem>
          <MenuItem onSelect={onSelect}>As PDF</MenuItem>
        </MenuContent>
      </Menu>
    </div>
  ),
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole("button", { name: "Select all" }).focus();
    await userEvent.tab();
    const trigger = canvas.getByRole("button", { name: "Export" });
    await expect(trigger).toHaveFocus();
    await expect(trigger).toHaveAccessibleDescription(args.disabledReason);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{ArrowDown}");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(args.onOpenChange).not.toHaveBeenCalled();
  },
};

/** A `Button` with a reason in an open modal `Dialog`: its hint is above the dialog and takes the pointer. */
export const InModalDialog: Story = {
  render: ({ disabledReason, onOpenChange, onClick }) => (
    <>
      <p style={{ margin: 0 }}>The page behind the dialog.</p>
      <Dialog defaultOpen onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export records</DialogTitle>
            <DialogClose />
          </DialogHeader>
          <DialogBody>
            <p style={{ margin: 0 }}>
              The export includes the selected records.
            </p>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button
              variant="primary"
              disabledReason={disabledReason}
              onClick={onClick}
            >
              Export
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  ),
  play: async ({ args, canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    const dialog = await body.findByRole("dialog", { name: "Export records" });
    const exportButton = within(dialog).getByRole("button", { name: "Export" });
    await expect(exportButton).toHaveAccessibleDescription(args.disabledReason);
    await waitFor(() =>
      expect(canvasElement.ownerDocument.body.style.pointerEvents).toBe("none"),
    );
  },
};
