// The values a `disabledReason` takes that count as no reason (`presentReason`), for the suite of each component that
// has the prop.
export const NO_REASONS = [
  { name: 'false', value: false },
  { name: 'null', value: null },
  { name: 'undefined', value: undefined },
  { name: 'an empty string', value: '' },
  { name: 'a blank string', value: '  ' },
] as const;

/** The markup with the generated ids (React's and Radix's) made equal, to compare two renders. */
export const withStableIds = (html: string) => html.replace(/radix-[\w«»:-]+|_r_\w+_|«r\w+»|:r\w+:/g, 'id');
