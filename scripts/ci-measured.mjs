/**
 * Longest observed wall time (minutes) of the `deploy-pages` job on main before the retry waits: 3.90 min, run 45777189186
 * (2026-11-26). Shared by scripts/ci-timeouts.test.mjs (2x rule) and scripts/deploy-pages-retry.test.mjs (worst-case budget),
 * so a new measurement is changed in one place.
 */
export const DEPLOY_PAGES_PRE_DEPLOY_MINUTES = 3.9;
