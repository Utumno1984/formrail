---
'@formrail/core': minor
---

`Avatar` now loads its image lazily by default (`loading="lazy"`, `decoding="async"`): images far from the
viewport are not requested until they are scrolled close. Until then their status stays `loading`, and
`onLoadingStatusChange` does not report `loaded` or `error`. A new `loading?: 'lazy' | 'eager'` prop
overrides it, for an avatar that is always in the first viewport and for views that will be printed. The photo
shows, on screen and in print, only once it has loaded: a printout has the initials for the others. See the
[Avatar](https://formrail.dev/storybook/?path=/docs/primitives-avatar--docs) documentation page.
