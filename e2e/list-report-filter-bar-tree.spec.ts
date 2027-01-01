import { expect, test } from '@playwright/test';
import { gotoStory } from './helpers/story';

// Written against the filter bar before it was split into SearchField and FilterPills (#880): unchanged after.
test.describe('ListReportFilterBar: the accessibility tree is the same after the split', () => {
  test('pills and an empty search', async ({ page }) => {
    await gotoStory(page, 'data-listreportfilterbar--active-filter');
    await expect(page.getByRole('search')).toMatchAriaSnapshot(`
      - search "Filters and search":
        - text: Search
        - searchbox "Search"
        - radiogroup "Filters":
          - radio "All"
          - radio "Pending"
          - radio "Active" [checked]
          - radio "On hold"
    `);
  });

  test('a search with text', async ({ page }) => {
    await gotoStory(page, 'data-listreportfilterbar--search-with-text');
    await expect(page.getByRole('search')).toMatchAriaSnapshot(`
      - search "Filters and search":
        - text: Search
        - searchbox "Search": indigo
        - button "Clear search"
        - radiogroup "Filters":
          - radio "All" [checked]
          - radio "Pending"
          - radio "Active"
          - radio "On hold"
    `);
  });
});
