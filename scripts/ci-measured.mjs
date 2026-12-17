/**
 * Longest observed wall time (minutes) of the steps that `deploy-pages` runs before the deploy: 4m39s (4.65, rounded up), measured on the
 * `site` job of run 50126573327 (2026-12-17, #1028), which runs the same steps on a pull request; the longest one on main
 * before it was 3.90 (run 45777189186). Shared by scripts/ci-timeouts.test.mjs (2x rule) and scripts/deploy-pages-retry.test.mjs (worst-case budget),
 * so a new measurement is changed in one place.
 */
export const DEPLOY_PAGES_PRE_DEPLOY_MINUTES = 4.7;
