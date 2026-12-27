import base from './playwright.config';
const root = '.';
export default {
  ...base,
  testDir: `${root}/e2e`,
  outputDir: '/tmp/claude-1000/s/027428276950/scratchpad/dev-1144p5/results',
  webServer: undefined,
  projects: base.projects!.filter((p) => ['chromium', 'chromium-touch', 'firefox', 'webkit'].includes(p.name!)).map((p) =>
    p.name === 'firefox' || p.name === 'webkit' ? { ...p, grep: undefined, grepInvert: /@touch/ } : p,
  ),
};
