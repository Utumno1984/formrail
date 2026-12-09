import { expect, test } from "@playwright/test";

// Throwaway probe: fails on purpose to check that test-results-<n> is uploaded from the container.
test("qa probe 1055: fails on purpose", async ({ page }) => {
  await page.goto("about:blank");
  expect(1).toBe(2);
});
