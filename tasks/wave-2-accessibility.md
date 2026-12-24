# Wave 2 visual and VoiceOver verification

Use an iPhone build from the wave branch with verified staging migrations and test activity. Record
the build, migration versions, account scenario, device, OS, text size, and appearance in the
verification log. Capture each screen at 320px and 390px in Light and Dark before comparing it with
the governing design. Keep review, stall, and dish states with missing media in the capture set.

| Screen | VoiceOver and narrow-width check |
| --- | --- |
| Home | Location, Activity, and Search announce before the chips and first complete dish. Each chip announces its selected state. |
| Search | Mode tabs announce selection and result text. The Halal status notice and empty-state actions are reachable in order. |
| Map | Back and Search each have their own target. Move focus through accessible result cards without requiring map gestures. |
| Dish | Dish name precedes facts. Save and Tried announce state. Each rating announces its value. The photo action remains reachable without an image. |
| Stall | Stall name and unit announce together. An empty menu gives access to Directions, Opening hours, and Add a dish. |
| Reviews | A text-only tile announces the dish and review without requiring an image. Opening a tile and going back restores focus. |
| Add a dish | The picker receives focus when opened. A dish can be logged without stars. Opening the optional fields keeps the header action reachable. |
| Saved | Saved, Tried, and Lists announce the active mode. Open a starter list and confirm that Back returns focus to the originating row. |
| Profile | The Taste Card has a spoken summary. Zero counts do not add focus stops. The share action appears for an eligible public profile. |
| Settings | Master push status and category controls announce their state. Feedback, account email, and sign-in provider have clear labels. |

Run each check at default text size, then repeat with larger text and Reduce Motion. Record passes and
defects against the screen and state above. A React Native Web render test does not establish native
layout or VoiceOver acceptance.
