# Saved from sharing

The [Saved Dishes prototype](stitch/iterations-11940609752387078506/saved-dishes/index.html) governs the warm surface, readable type hierarchy, orange primary action, and compact utility controls. Imported links use the app's Profile screen shell and bottom sheet. Source rows use text and Hungry icons because a bookmark need not have a preview image.

## Entry and first open

- Place **Imported links** beneath the Saved search box, above the section tabs. It opens a private list.
- Present **Saved from sharing** in one dismissible bottom sheet after the signed-in Main Tabs are ready. Scroll multiple rows inside the sheet. Show the source host or **Shared note**, up to two lines of the user-shared caption when present, and label unsynced rows **Saved on this device**. A linked row opens the existing dish or stall detail. An unlinked row offers **Find a place**. **Done** returns to the previous screen. Dismissal preserves the import.
- An unclaimed share shows a generic **Save shared posts?** prompt with **Save to this account** and **Later**. The prompt contains no source, caption, or note. Keep the same action available in Imported links if the user chooses Later.

## Imported links

- **Paste a link** reveals a link field, explicit **Paste from clipboard** action, optional note, and **Save link**. The empty state reads **No imported links yet**.
- A source card offers **Open original**, **Find a place** or **Change place**, and **Remove**. Confirm removal in the normal dialog. When linked, the stall and dish names open detail screens. Keep note text readable and source hosts compact.
- Selecting **Find a place** opens a search within Imported links. Results display available branch qualifiers, such as mall, unit, street address, or postal code. Choosing a stall shows its menu with optional dish selection. Confirm using **Save place** or **Save stall and dish**. Provide a single route back to the list, preserve the original on lookup or confirmation failure, and show **Saved on this device** with a sync hint until linking is possible.
- Use distinct loading, empty, and retry copy. All actionable rows are accessible buttons with visible text. Use the same close control for swipe, backdrop, and accessibility dismissal.
