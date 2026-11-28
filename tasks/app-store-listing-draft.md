# Hungry App Store listing draft

English (Singapore), iPhone. Confirm App Store Connect name availability and check the copy against the signed release candidate before entering it. The first release is described around Jurong West coverage.

| Field            | Draft                                                                                        |
| ---------------- | -------------------------------------------------------------------------------------------- |
| App name         | Hungry: Singapore Food                                                                       |
| Subtitle         | Find dishes in Jurong West                                                                   |
| Primary category | Food & Drink                                                                                 |
| Keywords         | hawker,food court,laksa,chicken rice,coffee shop,pioneer,boon lay,stall,nearby,menu,food map |
| Privacy policy   | https://usehungry.com/privacy                                                                |
| Support          | https://usehungry.com/contact                                                                |
| Marketing URL    | https://usehungry.com                                                                        |
| Account deletion | https://usehungry.com/account/delete                                                         |

Name and subtitle each fit Apple’s 30-character field. Keywords fit the 100-byte field. [App information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/) · [Version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/)

## Description

Find the dish you feel like eating, then see which stall serves it. Hungry helps you decide what to eat around Jurong West, from hawker centres to neighbourhood coffee shops.

- Search for a dish, stall or place. Compare prices and check stall details where the information is available.
- Explore Jurong West Hawker Centre, Pioneer Mall and Kimly Coffeeshop (Blk 651).
- Save dishes for later, keep track of what you’ve tried and make lists to come back to.
- Read diner reviews and add your own rating or review when you’ve eaten a dish.
- Use Decide for Me when you want a suggestion and nearby stalls are open.

You can look around before creating an account. Sign in to sync your saves, lists and food history on your devices.

## Privacy and age-rating drafts

- Nutrition labels use the data-type and purpose mapping in [App Store Privacy answers](app-store-privacy-answers.md). Check the final manifest and signed build for actual collection, whether data is linked, tracking, optional location, review media, guest diagnostics, identifiers, account preferences and invite attribution. Written Settings feedback goes to Hungry for support, including when analytics is disabled. Keep the public privacy notice aligned before submission. [Apple App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/)
- Age rating questionnaire draft has user-generated content for reviews and photos. Reconfirm messaging, advertising, unrestricted web access, shared location, and dating and relationships against enabled production routes. Reading a restaurant marker or using one’s own location for nearby ranking is distinct from sharing a diner’s location. Check how released content and links are moderated. Record the rating Apple calculates and each territory’s result after completing the questionnaire. [Age-rating values](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/) · [Age-rating setup](https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating)
- Reviewer notes and demo credentials follow the [reviewer access checklist](app-store-reviewer-access.md). Update the Apple sign-in paragraph and paths for the exact build. Copy credentials into App Store Connect from the approved password manager.

## Screenshot order

1. Find your next bite in Jurong West — Home with a real, fully visible first dish.
2. Search for the dish you want — Search with a verified local query and its live results.
3. See the stall before you go — One launch-zone stall with a confirmed unit and menu.
4. Let Hungry pick a dish — Decide for Me with a stall confirmed open at capture.
5. Save a dish for next time — Saved with a verified dish and the three segment labels.
6. Keep track of what you’ve tried — Passport with genuine or clearly approved test-account activity.

See [the six templates](../design/store-listing/index.html) and [capture instructions](../design/store-listing/README.md). Use photos approved for display and keep availability, measurements, prices and previewed activity grounded in release data.
