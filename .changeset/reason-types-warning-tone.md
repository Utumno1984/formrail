---
'@formrail/core': minor
---

- `disabledReason` is typed `string | false | null | undefined` on every component that takes it, so `!selected && reason`
  and `busy ? 'Saving…' : undefined` compile, also with `exactOptionalPropertyTypes`. Code that reads the field back
  from a descriptor (`ActionBarAction`, `ListReportRowAction`, `AppDescriptor`) now sees `false` and `null` too.
- `AppLauncher` and `AppSwitcher` treat a blank `disabledReason` as no reason.
- `ObjectPageFooter`: `messageTone="warning"`, with the icon, colour and hidden tone name of `MessageStrip`.
