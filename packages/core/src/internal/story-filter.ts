import { expect, userEvent, waitFor, within } from 'storybook/test';

type Canvas = ReturnType<typeof within>;

/** A pill of a List Report, also while a narrow report keeps it in its panel. */
export const filterPill = (canvas: Canvas, name: string) => canvas.getByRole('radio', { name, hidden: true });

/** Picks a pill of a List Report, as the user does: in the bar or, in a narrow report, in the panel of "Filters". */
export async function pickFilter(canvas: Canvas, name: string): Promise<void> {
  const button = canvas.queryByRole('button', { name: /^Filters/ });
  if (!button) {
    await userEvent.click(canvas.getByRole('radio', { name }));
    return;
  }
  await userEvent.click(button);
  const body = within(document.body);
  const panel = within(await body.findByRole('dialog', { name: 'Filters' }));
  await userEvent.click(panel.getByRole('radio', { name }));
  await userEvent.click(panel.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(body.queryByRole('dialog', { name: 'Filters' })).toBeNull());
}
