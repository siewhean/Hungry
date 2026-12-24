# Remove old dish list releases (Dec 16)

Every publish keeps the previous dish list. By Dec 16 there were 16 releases and about 3.4 million dish cards
(4.1 GB), more than the VM's memory, which made the Vegetarian search on Home time out.

prune.sql keeps the active release and the newest retired one, and deletes the rest one at a time.
Old releases are snapshots of past publishes; they cannot be restored after this, but a new publish rebuilds
the current list from the dishes and venues tables at any time.
