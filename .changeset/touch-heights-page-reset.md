---
'@formrail/core': patch
'@formrail/pro': patch
---

Touch heights and reserved room are the same under a page-wide `box-sizing: border-box` reset. The rows of a menu shown as a bottom panel (`Menu`, `ActionBar`) and of the `AppSwitcher` sheet lost 12px and 8px, a menu was 10px narrower, the condensed header of the Object Page and its actions, and the footer actions on a phone, lost the padding of their height, and so did an empty `ChangeSummary`. A width set on `MenuContent` or on one of these boxes is now the width without padding and border with the reset too, as it was without it; a `boxSizing` in `style` still wins.
