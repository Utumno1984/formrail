---
'@formrail/core': patch
---

`ActionBar`, and the selection bar of the List Report (Free and Pro). With `bulkActionItems` only, without pagination, below 640px, no button covers the count or "Clear selection" any more, whatever the length of a label or of `labels.more`: the count gives way first, and the actions take the next line when not even their shortest form fits beside it. Where they fitted, nothing changes. Of several `primary` actions with the same priority, the first in `actions` is the primary, as documented, and what goes into the menu is measured right. When the "More" menu goes away while it is open, because the bar got wider or there are fewer actions, the focus goes to an element of the bar, also on a phone, where the menu is a panel, and is no longer lost; the same holds for the menu of `Breadcrumb` when the path gets room.
