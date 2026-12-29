---
'@formrail/core': patch
---

Documentation of the Object Page: the actions that close the work on a record (Approve and Reject, Save and Cancel, Submit) go in `ObjectPageFooter`, one set at a time with the primary one last; Edit and the other actions go in the `actions` of `ObjectPageHeader`. A decision that cannot be undone asks for confirmation first. The example and the stories of "Object Page/Layout" follow the rule, and a new story there, "Edit Or Approve", shows a record that can be both edited and approved. No change to the components.
