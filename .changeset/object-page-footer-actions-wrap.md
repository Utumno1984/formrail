---
'@formrail/core': patch
---

`ObjectPageFooter`: actions that do not fit in one row wrap instead of being cut, in the same order, and the bar grows upward without covering the content. Before, on a narrow screen or with enlarged text, a long label came out of the bar or broke in the middle of a word, and the page could scroll sideways. Below 640px each wrapped row is filled by its actions; from 640px they stay at the end of the bar, and the message takes the row above when it would be left with a few words. Actions that fit look as before.
