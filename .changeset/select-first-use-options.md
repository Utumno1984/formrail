---
'@formrail/core': patch
---

`Select` mounts its options at the first need (#1112): the trigger's first focus or pointer, or anything that opens the list. A closed, untouched `Select` no longer renders one component per option on every render of the page, so a keystroke in another field of a form with many Selects no longer re-renders all their options. Once mounted the options stay mounted. Behaviour is unchanged: the first click, key (typeahead included, also right after Tab or a scripted `focus()`) and tap work as before, a value set from outside and `form.reset()` still never call `onValueChange`, and the trigger's name, ARIA attributes and box are the same before and after.
