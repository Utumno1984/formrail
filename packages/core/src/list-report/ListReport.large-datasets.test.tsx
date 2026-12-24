import { cleanup, render, screen, within } from '@testing-library/react';
import { storyNameFromExport, toId } from 'storybook/internal/csf';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LARGE_DATASETS_NOTE,
  LAZY_STORIES_NOTE,
  LARGE_DATASET_LINKS,
  LargeDatasetDemoBar,
  describeWithLargeDatasets,
} from './ListReport.large-datasets';
import { PLAIN_TABLE_ROW_LIMIT } from './ListReport.stories-data';
import listReport from './ListReport.stories';
import * as pagination from './ListReport.with-pagination.stories';

// The stories file reads its copy-paste examples from a module only Storybook's Vite build provides.
vi.mock('../internal/example-story', () => ({ exampleStory: () => ({}) }));

const MESSAGE =
  'Above 200 rows the plain table renders every row, and every gesture gets slower. Show one page at a time with ' +
  'pagination (client-side when the data is already in the browser, server-side for large datasets), or use the ' +
  'virtualized table of Formrail Pro.';

const advice = () => screen.queryByTestId('large-dataset-advice');
const storyPath = (title: string, exportName: string) => `?path=/story/${toId(title, storyNameFromExport(exportName))}`;

afterEach(cleanup);

describe('large-dataset advice of the List Report stories', () => {
  it('warns in the Demo bar above the limit, with the three links', () => {
    render(<LargeDatasetDemoBar dataset={1200} />);
    const strip = within(screen.getByRole('group', { name: 'Demo' })).getByRole('status');
    expect(strip.textContent).toBe(`Warning: ${MESSAGE}`);
    const links = within(strip).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('target')])).toEqual([
      ['client-side', `./${LARGE_DATASET_LINKS.clientSide}`, '_top'],
      ['server-side', `./${LARGE_DATASET_LINKS.serverSide}`, '_top'],
      ['virtualized table of Formrail Pro', `./${LARGE_DATASET_LINKS.virtualized}`, '_top'],
    ]);
  });

  it('starts above 200 rows: absent at 200, there at 201', () => {
    expect(PLAIN_TABLE_ROW_LIMIT).toBe(200);
    const { rerender } = render(<LargeDatasetDemoBar dataset={200} />);
    expect(advice()).toBeNull();
    rerender(<LargeDatasetDemoBar dataset={201} />);
    expect(advice()).not.toBeNull();
  });

  it('links to stories that exist (the Pro one: packages/pro/src/list-report)', () => {
    expect(LARGE_DATASET_LINKS.clientSide).toBe(storyPath(pagination.default.title!, 'ClientSidePagination'));
    expect(LARGE_DATASET_LINKS.serverSide).toBe(storyPath(pagination.default.title!, 'ServerSidePagination'));
    expect(pagination.ClientSidePagination).toBeDefined();
    expect(pagination.ServerSidePagination).toBeDefined();
    expect(LARGE_DATASET_LINKS.virtualized).toBe(`?path=/docs/${toId('Pro/Floorplans/Virtual List Report', 'docs')}`);
  });

  it('is repeated, with the same links, after the component description on the Docs page', () => {
    const description = describeWithLargeDatasets({ __docgenInfo: { description: 'The floorplan.' } });
    expect(description).toBe(`The floorplan.\n\n${LAZY_STORIES_NOTE}\n\n${LARGE_DATASETS_NOTE}`);
    expect(description).toContain('### Large datasets');
    for (const link of Object.values(LARGE_DATASET_LINKS)) expect(description).toContain(`](${link})`);
    expect(describeWithLargeDatasets({})).toBe(`${LAZY_STORIES_NOTE}\n\n${LARGE_DATASETS_NOTE}`);
  });

  it('is wired to the List Report stories: the Docs description and the 5,000 and 10,000 dataset sizes', () => {
    expect(listReport.parameters?.docs?.extractComponentDescription).toBe(describeWithLargeDatasets);
    expect(listReport.argTypes?.dataset?.options).toEqual(expect.arrayContaining([5000, 10000]));
  });

  it('in the public Free build, sends the Pro link to the Pro demo next to it', async () => {
    vi.stubGlobal('__FORMRAIL_PRO_DOCS_BASE__', '../pro/');
    vi.resetModules();
    const free = await import('./ListReport.large-datasets');
    render(<free.LargeDatasetDemoBar dataset={201} />);
    const href = `../pro/${LARGE_DATASET_LINKS.virtualized}`;
    expect(screen.getByRole('link', { name: 'virtualized table of Formrail Pro' }).getAttribute('href')).toBe(href);
    expect(screen.getByRole('link', { name: 'client-side' }).getAttribute('href')).toBe(`./${LARGE_DATASET_LINKS.clientSide}`);
    expect(free.LARGE_DATASETS_NOTE).toContain(`<a href="${href}" target="_blank">virtualized table of Formrail Pro</a>`);
    vi.unstubAllGlobals();
    vi.resetModules();
  });
});
