---
'@formrail/core': minor
---

- `disabledReason` is typed `string | false | null | undefined` on every component that takes it, so `!selected && reason`
  and `busy ? 'Saving…' : undefined` compile, also with `exactOptionalPropertyTypes`. Code that reads the field back
  from a descriptor (`ActionBarAction`, `ListReportRowAction`, `AppDescriptor`) now sees `false` and `null` too.
  Some other code stops compiling as well: a wrapper that reads `props.disabledReason` from `ButtonProps` as
  `string | undefined`, an exhaustive `Record<ObjectPageFooterTone, ...>`, and `messageTone` assigned to a union of
  three tones.
- `AppLauncher` and `AppSwitcher` treat a blank `disabledReason` as no reason.
- `ObjectPageFooter`: `messageTone="warning"`, with the icon, colour and hidden tone name of `MessageStrip`.
