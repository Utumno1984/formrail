import type { Page } from '@playwright/test';

/**
 * Removes from the live stylesheets every `@supports` rule whose condition matches `condition` (a regular
 * expression source), which is what a browser without the tested feature does when it drops the block: the way
 * to run the fallback branch of the progressive-enhancement rule (design-system-spec §1.13.6) in an engine that
 * supports the feature. Tailwind nests the rules inside `@layer`, so the groups are walked recursively. Returns how
 * many rules were removed.
 */
export async function removeSupportsRules(page: Page, condition: string): Promise<number> {
  return page.evaluate((source) => {
    const pattern = new RegExp(source);
    let n = 0;
    const strip = (owner: CSSStyleSheet | CSSGroupingRule): void => {
      for (let i = owner.cssRules.length - 1; i >= 0; i--) {
        const rule = owner.cssRules[i]!;
        if (rule instanceof CSSSupportsRule && pattern.test(rule.conditionText)) {
          owner.deleteRule(i);
          n++;
        } else if (rule instanceof CSSGroupingRule) {
          strip(rule);
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        strip(sheet);
      } catch {
        // cross-origin sheet: not ours
      }
    }
    return n;
  }, condition);
}
