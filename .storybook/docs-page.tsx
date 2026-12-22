// The Docs page template (ticket #403), set as `parameters.docs.page` in preview.ts.
//
// A page whose first story is a copy-paste example (tag `example`, see
// packages/core/src/internal/story-example.ts) is laid out as:
//   1. title, subtitle and the component's description;
//   2. the example, as the primary story: its "Show code" is the `*.example.tsx` file, verbatim;
//   3. the Playground (the story tagged `playground`) with the page's Controls attached to IT: Storybook's
//      own template attaches them to the primary story, and an example reads no args, so its controls
//      would change nothing;
//   4. the other stories.
// A showcase page (first story tagged `showcase-source`) also lists its main source files, each with its
// GitHub link. Every other page renders Storybook's own template (`DocsPage`'s blocks, see `NeutralDocsPage`),
// with the Controls in a scroll container (#1056).
//
// Ticket #624: whatever the page, its `use-case` stories (domain examples, see story-example.ts) are NOT in
// the lists above: they come last, after every other story, under "Examples" (Free) or "Use cases" (Pro, title
// `Pro/...`), with a fixed introductory sentence. A page without `use-case` stories renders as before. A page
// without a copy-paste example that has use cases renders Storybook's own template on the page WITHOUT them
// (`NeutralDocsPage`), then the section: adding a use case never changes the neutral part of a page.
import { useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type PropsWithChildren } from 'react';
import { Controls, Description, DocsContext, DocsStory, Heading, Primary, Source, Stories, Subheading, Subtitle, Title, useOf } from '@storybook/addon-docs/blocks';
import type { PreparedStory } from 'storybook/internal/types';
import {
  EXAMPLE_TAG,
  SHOWCASE_SOURCE_TAG,
  USE_CASES_INTRO,
  USE_CASE_TAG,
  EDGE_CASES_HEADING,
  EDGE_CASES_INTRO,
  controlsStory,
  exampleStylesheets,
  planEdgeCasesSection,
  githubSource,
  isSingleNeutralStory,
  selectPageStories,
  planUseCasesSection,
  sectionHeadingOf,
  type SourceFile,
} from '../packages/core/src/internal/story-example';
import { useNearViewport } from '../packages/core/src/showcase/docs-lazy-mount';

/**
 * The stylesheets the pasted example needs (ticket #403; the Pro ones, #447): the core one, then the Pro one
 * when the example imports `@formrail/pro`, one `<code>` per import line, in import order.
 */
function StylesReminder({ sheets }: { sheets: string[] }) {
  const line = (sheet: string) => <code key={sheet}>import &apos;{sheet}&apos;;</code>;
  if (sheets.length === 1) return <p data-styles-reminder>To use the example in your app, import the stylesheet once: {line(sheets[0]!)}</p>;
  return (
    <p data-styles-reminder>
      To use the example in your app, import the stylesheets once, in this order:{' '}
      {sheets.map((sheet, index) => (
        // fontSize inherit: Storybook's Docs stylesheet sets its own size on a bare span (16px inside a 14px paragraph, #610).
        <span key={sheet} style={{ fontSize: 'inherit' }}>
          {index > 0 && ', then '}
          {line(sheet)}
        </span>
      ))}
    </p>
  );
}

/**
 * `own`: the table reaches past the right edge of the viewport, or is cut by an ancestor that clips, so it scrolls in
 * the container; `fit`: it is not, and Storybook's layout stands untouched; `none`: no props table (a page with no
 * props).
 */
type ControlsScroll = 'none' | 'fit' | 'own';
const MODE_ATTRIBUTE = 'data-docs-props-scroll';

function measureControls(container: HTMLElement): ControlsScroll {
  const table = container.querySelector('table');
  if (!table) return 'none';
  // The table is measured where it lies with no container: the container's mode is taken off for the read (a layout
  // read, nothing is painted) and put back with its scroll position, so a scroller is not kept for a table that fits
  // once the scroller, its border and its clipping are gone: the answer is the same whichever mode it is in. The limit
  // is the viewport and the right edge of whatever clips the table: on a wide screen Storybook lets a table end a few
  // pixels past its block (1px of margin, a 9px wider subcomponents panel, ObjectPage Footer's 14px) where nothing
  // clips it and the page does not scroll, so that layout stays as it is. A table past the viewport widens the page,
  // and a table past a clipping ancestor (the 1000px wrapper of a wide table on a desktop screen, #1071) is cut where
  // nobody can scroll it: both scroll in the container.
  const mode = container.getAttribute(MODE_ATTRIBUTE);
  const scrollLeft = container.scrollLeft;
  container.removeAttribute(MODE_ATTRIBUTE);
  const right = table.getBoundingClientRect().right;
  const limit = clipRight(container, table);
  if (mode !== null) container.setAttribute(MODE_ATTRIBUTE, mode);
  container.scrollLeft = scrollLeft;
  return right > limit ? 'own' : 'fit';
}

/** `clientLeft` and `clientWidth` are integers while the rectangle is not (browser zoom): a table flush with a clipping edge may read up to a pixel past it. */
const CLIP_TOLERANCE = 1;

/**
 * The right edge past which the table is cut or widens the page: the viewport's, or the nearest edge of an ancestor
 * that clips horizontally (`overflow-x` other than `visible`).
 */
function clipRight(container: HTMLElement, table: HTMLElement): number {
  const doc = container.ownerDocument;
  const view = doc.defaultView;
  let limit = doc.documentElement.clientWidth;
  if (!view) return limit;
  for (let el = table.parentElement; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
    if (view.getComputedStyle(el).overflowX === 'visible') continue;
    // The tolerance is for the clipping ancestors only: the viewport's edge (`clientWidth`) is exact.
    limit = Math.min(limit, el.getBoundingClientRect().left + el.clientLeft + el.clientWidth + CLIP_TOLERANCE);
  }
  return limit;
}

/**
 * The Controls block with its props table scrolling in its own container (ticket #1056): the table's minimum
 * width (monospace prop names, the Default and Control headings) is wider than a phone, and it widened the whole
 * page. The container exists as such only while the table renders and reaches past the viewport or is cut by an ancestor that clips: then it is a named
 * region and a tab stop, so a keyboard user can scroll it (axe `scrollable-region-focusable`), and its ring and clip
 * are in .storybook/preview-base.css. With no table (a page with no props), or a table that fits, it is a plain block
 * with no style, no role and no tab stop.
 */
function ScrollableControls(props: ComponentProps<typeof Controls>) {
  const ref = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ControlsScroll>('none');
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return undefined;
    const update = () => setMode(measureControls(container));
    update();
    const resize = new ResizeObserver(update);
    const root = container.ownerDocument.documentElement;
    const watch = () => {
      resize.disconnect();
      // The root's box is the viewport's width: it changes when the page's vertical scrollbar appears or goes, with no
      // window `resize` event, and a centred column then moves its table without a change of size.
      resize.observe(root);
      resize.observe(container);
      const table = container.querySelector('table');
      if (table) resize.observe(table);
    };
    watch();
    // The table arrives after the first render (docgen rows, the subcomponents' tabs): measure again then.
    const mutations = new MutationObserver(() => {
      watch();
      update();
    });
    mutations.observe(container, { childList: true, subtree: true });
    // The viewport is the limit: it can move while the container keeps its size (a 1000px column centred in a window
    // a little narrower or wider).
    const view = container.ownerDocument.defaultView;
    view?.addEventListener('resize', update);
    return () => {
      resize.disconnect();
      mutations.disconnect();
      view?.removeEventListener('resize', update);
    };
  }, []);
  const own = mode === 'own';
  return (
    <div
      ref={ref}
      data-docs-props-scroll={mode === 'none' ? undefined : mode}
      // A scrollable region must be reachable by the keyboard (axe `scrollable-region-focusable`), and named.
      {...(own ? { role: 'region', 'aria-label': 'Props table', tabIndex: 0 } : {})}
    >
      <Controls {...props} />
    </div>
  );
}

/** The controls of a listed source block (the code's scroll area, "Copy"), in document order. */
const sourceControls = (block: Element | null): HTMLElement[] =>
  block ? [...block.querySelectorAll<HTMLElement>('a[href],button,[tabindex]')].filter((el) => el.tabIndex >= 0) : [];
const codeOf = (block: Element | null): string | null => block?.querySelector('pre')?.textContent || null;

/**
 * A listed source file: plain text until its block comes near the viewport, then highlighted (#1112, part 7: the
 * highlighted files made about a fifth of the page's DOM nodes at rest). Same text, block and height either way.
 * A block often turns highlighted already in view (a wheel step is longer than the margin), so the switch must move no
 * node there (principle 1). Not the plain block rebuilt: React would move its text nodes into the token lines. Not a new
 * block in its place either: Storybook's highlighter shows its code only after a first, empty render. So the highlighted
 * block is built hidden (`hidden`: no box, out of the tab order and of the accessibility tree) next to the plain one, and
 * takes its place, in one commit, once it shows the same code: removed and new nodes, never a moved one. A control of
 * the plain block that had the focus hands it to the same control of the new one (principle 6).
 */
function ListedSource({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const plain = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const near = useNearViewport(ref);
  const [ready, setReady] = useState(false);
  // The place of the focused control among the plain block's ones, read right before the switch.
  const focused = useRef(-1);
  useLayoutEffect(() => {
    const el = layer.current;
    if (!near || ready || !el) return;
    const check = () => {
      if (codeOf(el) === null || codeOf(el) !== codeOf(plain.current)) return false;
      focused.current = sourceControls(plain.current).indexOf(document.activeElement as HTMLElement);
      setReady(true);
      return true;
    };
    if (check()) return;
    const observer = new MutationObserver(() => {
      if (check()) observer.disconnect();
    });
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [near, ready]);
  useLayoutEffect(() => {
    const at = focused.current;
    focused.current = -1;
    // Only a focus the removal of the plain block dropped: one the reader moved elsewhere stays there.
    if (ready && at >= 0 && document.activeElement === document.body) sourceControls(ref.current)[at]?.focus({ preventScroll: true });
  }, [ready]);
  return (
    <div ref={ref} data-listed-source={ready ? 'highlighted' : 'plain'}>
      {!ready && (
        <div ref={plain}>
          <Source code={code} language="text" />
        </div>
      )}
      {near && (
        <div ref={layer} hidden={!ready}>
          <Source code={code} language="tsx" />
        </div>
      )}
    </div>
  );
}

function SourceFiles({ files }: { files: SourceFile[] }) {
  return (
    <>
      <Heading>Source</Heading>
      {/* min-width 0 / overflow-x auto: a long line scrolls inside its own block and never widens the page. */}
      {files.map((file) => (
        <section key={file.path} aria-label={file.path} style={{ minWidth: 0, maxWidth: '100%', overflowX: 'auto' }}>
          <Subheading>{file.path}</Subheading>
          <p>
            {file.note} <a href={githubSource(file.path)}>View on GitHub</a>
          </p>
          <ListedSource code={file.code} />
        </section>
      ))}
    </>
  );
}

// Storybook's `Heading` passes its other props to the `<h2>` after its own slug id, so `id` sets the id the
// section's `aria-labelledby` points to (its props type only declares `disableAnchor`).
const HeadingWithId = Heading as ComponentType<PropsWithChildren<{ id: string }>>;

/** The section of the domain examples (ticket #624): last on the page, after every neutral story. */
function UseCases({ stories, title }: { stories: PreparedStory[]; title: string }) {
  if (stories.length === 0) return null;
  const heading = sectionHeadingOf(title);
  const headingId = heading === 'Use cases' ? 'use-cases' : 'examples';
  return (
    <section data-use-cases aria-labelledby={headingId}>
      <HeadingWithId id={headingId}>{heading}</HeadingWithId>
      <p data-use-cases-intro>{USE_CASES_INTRO}</p>
      {stories.map((story) => (
        <DocsStory key={story.id} of={story.moduleExport} expanded __forceInitialArgs />
      ))}
    </section>
  );
}

/**
 * The section of the edge-case stories (ticket #723): after the component's other stories, before the domain
 * examples, which stay last (#624). Only on a page that opens with a copy-paste example: the guard of the order
 * (e2e/docs-story-order.spec.ts) fails on an `edge-case` or `happy-path` tag anywhere else.
 */
function EdgeCases({ stories }: { stories: PreparedStory[] }) {
  if (stories.length === 0) return null;
  return (
    <section data-edge-cases aria-labelledby="edge-cases">
      <HeadingWithId id="edge-cases">{EDGE_CASES_HEADING}</HeadingWithId>
      <p data-edge-cases-intro>{EDGE_CASES_INTRO}</p>
      {stories.map((story) => (
        <DocsStory key={story.id} of={story.moduleExport} expanded __forceInitialArgs />
      ))}
    </section>
  );
}

/**
 * Storybook's own template (`DocsPage` of @storybook/addon-docs: the same blocks, in the same order) on the
 * page WITHOUT its `use-case` stories: the blocks read `componentStories()` from a context that leaves them out
 * (`Primary`, `Controls`, `Stories` with the primary included and its own heading), and the single-story rule
 * counts the CSF file without them. So a page that gains a use case keeps exactly its neutral part.
 */
function NeutralDocsPage({ keepUseCases = false }: { keepUseCases?: boolean }) {
  const context = useContext(DocsContext);
  // Object.create: the context is a class instance (methods on its prototype, state in its fields); only
  // `componentStories` changes, everything else is read through the prototype. This works because DocsContext
  // (@storybook/addon-docs 10.6.3, verified) has no `#private` fields: a method called on this object would throw
  // a TypeError on a private field read through the wrapper. On a Storybook upgrade the e2e of the neutral part
  // (e2e/docs-use-cases.spec.ts) fails if that stops being true; the use-case guard also keeps the id of the
  // section's heading unique on the page (use-case-guard.ts).
  const neutral = useMemo(() => {
    const stories = context.componentStories().filter((story) => keepUseCases || !story.tags?.includes(USE_CASE_TAG));
    return Object.create(context, { componentStories: { value: () => stories } }) as typeof context;
  }, [context, keepUseCases]);
  const { csfFile } = useOf('meta', ['meta']);
  const isSingleStory = keepUseCases ? Object.keys(csfFile.stories).length === 1 : isSingleNeutralStory(Object.values(csfFile.stories));
  return (
    <DocsContext.Provider value={neutral}>
      <Title />
      <Subtitle />
      <Description of="meta" />
      {isSingleStory ? <Description of="story" /> : null}
      <Primary />
      <ScrollableControls />
      {isSingleStory ? null : <Stories />}
    </DocsContext.Provider>
  );
}

export function FormrailDocsPage() {
  const { componentStories, projectAnnotations, getStoryContext, filterByAutodocs } = useContext(DocsContext);
  // The same selection as Storybook's `Primary` / `Stories` blocks, including `parameters.docs.stories.filter`
  // (tags excluded from the Docs) and `filterByAutodocs`.
  const configured = projectAnnotations.parameters?.docs?.stories?.filter as ((story: PreparedStory, context: unknown) => boolean) | undefined;
  const { primary, others: selected } = selectPageStories(componentStories(), {
    filter: configured && ((story) => configured(story, getStoryContext(story))),
    filterByAutodocs,
  });
  const isExample = !!primary?.tags?.includes(EXAMPLE_TAG);
  const isShowcase = !!primary?.tags?.includes(SHOWCASE_SOURCE_TAG);
  if (!primary) return <NeutralDocsPage keepUseCases />;
  // Use cases leave the page's own lists and go to their section; a page of fixtures (`internal`) keeps them all.
  // A page with no section (no use case, or only hidden `internal` variants of one) is not touched.
  const { neutral, section } = planUseCasesSection(primary.title, selected, !primary.tags?.includes('internal'));
  const useCases = section?.stories ?? [];
  if (!isExample && !isShowcase) {
    if (!section) return <NeutralDocsPage keepUseCases />;
    return (
      <>
        <NeutralDocsPage />
        <UseCases stories={useCases} title={primary.title} />
      </>
    );
  }

  // The Controls' story: the Playground after an example (the same rule the props-table guard reads).
  const target = controlsStory([primary, ...neutral]);
  const playground = target !== primary ? target : undefined;
  // Ticket #723: the happy path heads the "Stories" list, the edge cases leave it for their own section.
  const { main: others, edgeCases } = planEdgeCasesSection(neutral.filter((s) => s !== playground));
  const files = (primary.parameters?.docs as { sourceFiles?: SourceFile[] } | undefined)?.sourceFiles ?? [];
  return (
    <>
      <Title />
      <Subtitle />
      <Description of="meta" />
      <Primary />
      {/* Ticket #403: the one thing the pasted file does not say (a page-level line, not inside the example). */}
      {isExample && <StylesReminder sheets={exampleStylesheets(String((primary.parameters?.docs as { source?: { code?: unknown } } | undefined)?.source?.code ?? ''))} />}
      {playground ? (
        <>
          <DocsStory of={playground.moduleExport} expanded __forceInitialArgs />
          <ScrollableControls of={playground.moduleExport} />
        </>
      ) : (
        <ScrollableControls />
      )}
      {others.length > 0 && (
        <>
          <Heading>Stories</Heading>
          {/* Ticket #403: one note for every demo story of the page (they render through demo wrappers). */}
          {isExample && (
            <p data-demo-code-note>
              Demo code: the &quot;Show code&quot; of the stories below prints each demo as written for this page (its
              wrappers, fixtures and live Controls), not code to paste. Start from the example at the top of the page.
            </p>
          )}
        </>
      )}
      {others.map((story) => (
        <DocsStory key={story.id} of={story.moduleExport} expanded __forceInitialArgs />
      ))}
      <EdgeCases stories={edgeCases} />
      {files.length > 0 && <SourceFiles files={files} />}
      <UseCases stories={useCases} title={primary.title} />
    </>
  );
}
