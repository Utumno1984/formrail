// Story-only (not exported by the package): the large-dataset advice of the List Report Playground and Docs page
// (#400). The strip sits in the Demo bar and the note in the component description; both link to the same pages.
import type { CSSProperties, ReactNode } from 'react';
import { MessageStrip } from '../message-strip/MessageStrip';
import { PLAIN_TABLE_ROW_LIMIT } from './ListReport.stories-data';

/** Prefix of a link to a Pro page: `''` here, `'../pro/'` in the public Free build (`proDocsBase`, main.ts). */
declare const __FORMRAIL_PRO_DOCS_BASE__: string | undefined;
const PRO_DOCS_BASE = typeof __FORMRAIL_PRO_DOCS_BASE__ === 'string' ? __FORMRAIL_PRO_DOCS_BASE__ : '';

/** The pages the advice links to, as the query of a Storybook URL. */
export const LARGE_DATASET_LINKS = {
  clientSide: '?path=/story/floorplans-list-report--client-side-pagination',
  serverSide: '?path=/story/floorplans-list-report--server-side-pagination',
  virtualized: '?path=/docs/pro-floorplans-virtual-list-report--docs',
} as const;

/** The "Large datasets" note of the Docs page (Markdown). */
export const LARGE_DATASETS_NOTE = [
  '### Large datasets',
  `Above ${PLAIN_TABLE_ROW_LIMIT} rows the plain table renders every row, and every gesture gets slower. ` +
    `Show one page at a time with pagination ([client-side](${LARGE_DATASET_LINKS.clientSide}) when the data is ` +
    `already in the browser, [server-side](${LARGE_DATASET_LINKS.serverSide}) for large datasets), or use the ` +
    (PRO_DOCS_BASE
      ? // The Pro demo is another Storybook: Storybook's Markdown link would try to open the path in this one.
        `<a href="${PRO_DOCS_BASE}${LARGE_DATASET_LINKS.virtualized}" target="_blank">virtualized table of Formrail Pro</a>.`
      : `[virtualized table of Formrail Pro](${LARGE_DATASET_LINKS.virtualized}).`),
].join('\n\n');

/** What `docsLazyMount` changes for the reader of the Docs page: the sentence of the showcase pages. */
export const LAZY_STORIES_NOTE =
  "Each story below, except the first, mounts when it comes near the viewport (or takes the keyboard focus), so the browser's find-in-page does not see the text of a story you have not scrolled to yet.";

/**
 * `parameters.docs.extractComponentDescription`: the component's TSDoc, then the notes. The links are Storybook pages,
 * so the notes are not part of the published TSDoc.
 */
export function describeWithLargeDatasets(component: { __docgenInfo?: { description?: string } }): string {
  return [component.__docgenInfo?.description, LAZY_STORIES_NOTE, LARGE_DATASETS_NOTE].filter(Boolean).join('\n\n');
}

const DEMO_BAR: CSSProperties = {
  display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: 8, border: '1px dashed var(--color-rop-border-subtle)', fontSize: 14,
};

/** A link to another page of the Storybook from the canvas (an iframe): it replaces the whole window. */
function PageLink({ to, base = './', children }: { to: string; base?: string; children: ReactNode }) {
  return (
    <a href={`${base}${to}`} target="_top" style={{ textDecoration: 'underline' }}>
      {children}
    </a>
  );
}

/** The bar labelled "Demo": its controls and, above {@link PLAIN_TABLE_ROW_LIMIT} rows, the warning. */
export function LargeDatasetDemoBar({ dataset, children }: { dataset: number; children?: ReactNode }) {
  return (
    <div role="group" aria-label="Demo" style={DEMO_BAR}>
      <span>Demo</span>
      {children}
      {dataset > PLAIN_TABLE_ROW_LIMIT ? (
        <MessageStrip tone="warning" data-testid="large-dataset-advice" style={{ flexBasis: '100%' }}>
          Above {PLAIN_TABLE_ROW_LIMIT} rows the plain table renders every row, and every gesture gets slower. Show one
          page at a time with pagination (<PageLink to={LARGE_DATASET_LINKS.clientSide}>client-side</PageLink> when the
          data is already in the browser, <PageLink to={LARGE_DATASET_LINKS.serverSide}>server-side</PageLink> for large
          datasets), or use the{' '}
          <PageLink to={LARGE_DATASET_LINKS.virtualized} base={PRO_DOCS_BASE || './'}>
            virtualized table of Formrail Pro
          </PageLink>
          .
        </MessageStrip>
      ) : null}
    </div>
  );
}
