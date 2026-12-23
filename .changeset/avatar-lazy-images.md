---
'@formrail/core': minor
---

`Avatar` now loads its image lazily by default (`loading="lazy"`, `decoding="async"`): images far from the
viewport are not requested until they are scrolled close. A new `loading?: 'lazy' | 'eager'` prop overrides
it, for an avatar that is always in the first viewport.
[Avatar](https://formrail.dev/storybook/?path=/docs/primitives-avatar--docs) documentation page.
