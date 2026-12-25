# Hungry iPhone screenshot templates

Open [index.html](index.html) to view six editable frames. The typography, warm canvas colours and hierarchy follow [Hungry's design guidance](../stitch/DESIGN.md). The frames carry one caption each and an inset for the actual app. Their placeholders are for layout review.

## Capture

Use a release-candidate build with verified launch-zone records and approved photos. Capture a portrait screenshot from a compatible 1206 × 2622 device profile, such as iPhone 17 Pro or iPhone 16 Pro. Keep the phone's status-bar chrome and each app control visible. Use English (Singapore) and a consistent light theme and system time.

| Frame ID      | Capture condition                                                                           |
| ------------- | ------------------------------------------------------------------------------------------- |
| `01-home`     | Jurong West selected. First dish row and freshness/reviews entry visible.                   |
| `02-search`   | Pick a verified Jurong West dish query whose actual results include dish and stall context. |
| `03-stall`    | Choose one approved launch-zone stall with a confirmed unit and menu.                       |
| `04-decide`   | Run Decide for Me at a time the suggested stall is confirmed open.                          |
| `05-saved`    | Show the Saved, Tried and Lists segments and at least one saved verified dish.              |
| `06-passport` | Show genuine, approved test-account stamp progress and the Passport header.                 |

Record the build number, catalogue release, capture date, stall/dish IDs and photo-rights evidence. Check pricing and Halal claims against the source before including them. Use an approved test account without personal information in screenshots. A screen that fails its capture condition remains an evidence hold.

## Export

- Load the actual screenshot using each local file field. Once loaded, the placeholder is hidden. Export the `.frame` element only. Browser developer tools can capture the element, or Playwright can call `locator(".frame").screenshot()` in a browser context with `deviceScaleFactor: 3` and a viewport at least 450 CSS pixels wide. The element is 402 × 874 CSS pixels, giving the required 1206 × 2622 output at 3×.
- For an isolated browser preview append `?frame=01-home` or one of the IDs above. When automating that preview, use the frame’s file input locator and wait for `[data-loaded="true"]` before taking its screenshot. A fresh page load requires selecting the screenshot again.
- Verify all six exported PNGs are opaque and exactly 1206 × 2622. If the browser outputs an alpha channel, re-encode to opaque RGB before upload. Check legibility at product-page preview size and compare each frame with its original RC capture. App Store Connect publishes the approved captures through its media manager. [Apple screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications) · [Upload screenshots](https://developer.apple.com/help/app-store-connect/manage-app-information/upload-app-previews-and-screenshots/)
