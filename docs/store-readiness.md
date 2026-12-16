# Hungry: App Store and Google Play readiness

Checked on 16 December 2026 against Expo SDK 57.0.34, React Native 0.86.3 and the committed `ios/` and `android/` projects. This page covers what the code and config can prove from a Linux machine. It cannot prove that an iOS build runs, because building for iOS needs a Mac with Xcode. The older and longer prelaunch reports live in `tasks/Roadmap/` (start with `app-final-prelaunch-go-nogo.md`).

One thing to keep in mind while reading: `ios/` and `android/` are committed, so EAS builds use them as they are. Settings in `app.json` and `app.config.js` do not reach a native build unless someone runs `expo prebuild`. The EAS hook `scripts/configure-eas-native-profile.mjs` edits the native files for staging and production builds. Any native change therefore has to be made in the native files (or that hook), not only in `app.json`.

## Rules that apply today

| Rule                                 | What it says                                                                                                                                                | Where Hungry stands                                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple build tools                    | Since 28 April 2026, uploads must be built with Xcode 26 or later and the iOS 26 SDK. From April 2027, uploads must use the iOS 27 SDK (Xcode 27).          | Every EAS profile now builds on `macos-tahoe-26.5-xcode-26.6`, the image Expo pairs with SDK 57. Fine until April 2027.                                                                              |
| iOS 27 scene life cycle              | Apps built with the iOS 27 SDK must use the UIKit scene life cycle or they do not launch.                                                                   | Already done: `ios/Hungry/SceneDelegate.swift` uses `ExpoAppSceneDelegate` and `Info.plist` has `UIApplicationSceneManifest`.                                                                        |
| iOS 27 launch screen                 | Apps built with the iOS 27 SDK must have a launch screen key in `Info.plist`.                                                                               | Present (`UILaunchStoryboardName` is `SplashScreen`).                                                                                                                                                |
| iOS minimum                          | Apps must target iOS 13 or later (since 9 September 2026). React Native 0.86 needs iOS 15.1 and Expo SDK 57 needs iOS 16.4.                                 | Deployment target is 16.4.                                                                                                                                                                           |
| Privacy manifest                     | Apps must give approved reasons for the "required reason" APIs, including those inside libraries.                                                           | `ios/Hungry/PrivacyInfo.xcprivacy` declares UserDefaults, file timestamps, system boot time and disk space, plus the data the app collects. Tracking is declared as off.                             |
| Account deletion                     | Apple 5.1.1(v): an app that lets people create an account must let them delete it in the app. Google Play also needs a web page for deletion requests.      | In app: Settings opens the deletion dialog, with a 30 day grace period. On the web: `usehungry.com/account/delete`.                                                                                  |
| Sign in with Apple                   | Apple 4.8: an app that offers a third party login such as Google must also offer an equal private option such as Sign in with Apple.                        | Production offers email sign in only, so 4.8 does not apply yet. The flags in `src/constants/featureFlags.ts` and `authProviders.ts` stop Google from showing on iPhone without Apple in production. |
| Subscriptions                        | Apple 3.1.2: describe clearly what people get for the price, follow Schedule 2 of the developer agreement, show terms and privacy links.                    | The Hungry+ paywall shows plans, Restore Purchases, Terms and Privacy. See "Open issues" for what still blocks a paid launch.                                                                        |
| Google Play target API               | Since 31 August 2026, new apps and updates must target Android 16 (API level 36).                                                                           | `targetSdk` and `compileSdk` come from React Native's version catalog and are 36. `minSdk` is 24.                                                                                                    |
| 16 KB memory pages                   | Since 1 November 2025, new apps and updates that target Android 15 or later must support 16 KB pages.                                                       | React Native 0.86 and NDK r27 support this. Confirm on the first upload (see the checklist).                                                                                                         |
| Edge to edge                         | Android 15 and 16 draw apps edge to edge.                                                                                                                   | `edgeToEdgeEnabled=true` in `android/gradle.properties`.                                                                                                                                             |
| Google Play testing for new accounts | Personal developer accounts created after 13 November 2023 must run a closed test with at least 12 testers opted in for 14 days in a row before production. | Only you can do this (checklist step 14).                                                                                                                                                            |

## What I changed

The App Store icon had transparent pixels. App Store Connect rejects an upload whose 1024 pixel icon has an alpha channel (error ITMS-90717), and iPhone would have shown the clear corners as black. `ios/Hungry/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png` is now a solid icon: the brand orange fills the whole square and the H is white. iOS rounds the corners itself.

Android App Links were missing from the real Android manifest. `app.json` lists the `usehungry.com` share paths, but those settings never reached `android/`. Tapping a shared dish or stall link on Android would have opened the website instead of the app. `android/app/src/main/AndroidManifest.xml` now has the same verified link filter as `app.json`.

Library permissions could come back in the Android release build. The EAS hook deletes the permission lines from the main manifest, but that also deletes the "remove" markers, so `expo-image`, `expo-file-system`, `expo-image-picker` and `expo-audio` add storage and audio permissions back during the merge. The new file `android/app/src/release/AndroidManifest.xml` removes them for release builds only (preview and production), matching the blocked list in `app.config.js`. It also removes the advertising ID permission, because the app shows no ads. This matters for the Play photo and video permissions policy and for an honest Data safety form.

The permission messages are clearer. Apple asks that each message fully describes the use (5.1.1(ii)). The location, camera and photo library messages in `app.json` and `ios/Hungry/Info.plist` now mention dishes, menus and stalls, posts and the profile picture, and Passport visit checks, which are the places the app really uses them.

The EAS iOS build image is now the same on every profile. Builds used two older images (Xcode 26.4, which Expo pairs with SDK 56, and Xcode 26.2 on internal alpha). They now all use `macos-tahoe-26.5-xcode-26.6`, the image Expo pairs with SDK 57. The test that keeps every profile on an Xcode 26 image still passes.

## Open issues found in code I was not allowed to change

These need a change in `src/` or `scripts/`, so I left them for the main session.

1. The "Save Image" crash risk. Sharing a review card or portfolio card opens the iOS share sheet with a picture, and that sheet offers Save Image. iOS stops an app that saves to Photos without `NSPhotoLibraryAddUsageDescription`. Release builds delete that key: see `REMOVED_INFO_PLIST_KEYS` in `scripts/configure-eas-native-profile.mjs`, `RELEASED_INFO_PLIST_KEYS` in `app.config.js`, and the test at `src/app/release-native-profile-contracts.test.ts` line 102. The fix is to drop the key from all three lists together. The message is already written in `Info.plist` and `app.json`.
2. The EAS hook should rewrite removed permissions as `tools:node="remove"` lines instead of deleting them. The new release manifest covers this for now.
3. Hungry+ cannot go live as paid until RevenueCat has its public keys (`EXPO_PUBLIC_REVENUECAT_IOS_KEY` and `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` set as EAS environment variables for preview and production), the products exist in both stores and RevenueCat, and every perk the paywall promises (widgets, adaptive taste decks, daily Tingkat crates) really works in that build. Apple rejects a paywall whose perks are missing (2.1 and 3.1.2). If those are not ready, hide the Hungry+ row in Settings for the store release.
4. Some links the app handles are not in the website's association lists. `linking.ts` opens `/decide`, `/following`, `/people` and `/search` links (used by push messages and shared searches), but the `apple-app-site-association` route, `app.json` and the Android manifest list only the twelve share paths. Those four open the website today. Adding them needs the website route, `app.json` and the Android manifest changed together.
5. `app.json` still points at the transparent icon file in `assets/`. If anyone runs `expo prebuild`, the transparent icon comes back. Add a solid version of the icon to `assets/` and point `expo.icon` at it. Android also has no adaptive icon (`mipmap-anydpi-v26`); it works but looks small on some launchers.

## What I could not check from here

iOS 27.1 needs a real build. The scene life cycle and launch screen rules are met in the files, and apps built with the iOS 26 SDK keep running on iOS 27 through Apple's compatibility layer. Apple says it aims for compatibility but cannot promise zero issues, so the only proof is to build and run. Xcode 27.1 includes the iOS 27.1 SDK and needs macOS Tahoe 26.6 or later.

I could not see the EAS environment variables stored on Expo's servers, the merged Android manifest, the final app size, or whether the release AAB passes the 16 KB check.

## Checklist for Siew Hean

Each step needs your accounts, your Mac or your decision.

1. On your Mac with the latest Xcode 27.1, build a preview for the iOS 27.1 simulator (`npm run ios` or `eas build --profile preview-simulator`). Then install a TestFlight build on a real iPhone on iOS 27.1. Check launch, sign in, the Home map, taking a photo, picking a photo, sharing a card and tapping Save Image, location, push, opening a `usehungry.com` link, and deleting an account.
2. When that works, try one build on the EAS image `macos-tahoe-26.6-xcode-27.1`. The contract test in `src/app/release-native-profile-contracts.test.ts` must allow Xcode 27 before you switch the profiles. Plan the move to Expo SDK 58 (built for iOS 27) before April 2027, when Apple requires the iOS 27 SDK.
3. Run `eas env:list --environment production` and make sure `EXPO_PUBLIC_GOOGLE_ON_IOS_WITHOUT_APPLE` is not there. The app ignores it in production now, but it should not exist there anyway.
4. Run `eas build:version:get` for both platforms. `eas.json` uses remote version numbers with auto increment on production, so set a starting number with `eas build:version:set` if none exists.
5. In App Store Connect, create the app record for `app.hungry.mobile` (team 94R58J6LA2), set the price, availability and category, and answer the age rating questions.
6. Fill in App Privacy (the nutrition labels) to match `PrivacyInfo.xcprivacy` and `tasks/Roadmap/app-store-data-safety-mapping.md`. Add purchases if Hungry+ ships. Add the privacy policy link `usehungry.com/privacy`.
7. Upload screenshots: at least one 6.1 inch iPhone set (for example 1206 × 2622) and one 6.9 inch set (1320 × 2868). The app is iPhone only, so no iPad set is needed. Screenshots must not have transparency.
8. Write the review notes and create a demo account the reviewer can sign in with, with sample reviews already posted. Explain the location and camera use and how to reach account deletion.
9. If Hungry+ ships: sign the Paid Applications agreement, add banking and tax details, create the subscription group and products in both stores, connect them in RevenueCat, and put the terms of use link in the App Store description.
10. If you turn on Apple sign in for production: set up the Apple provider in Supabase (Services ID, key and return URL) and test it on a device before you turn on Google sign in for iPhone.
11. Enable Associated Domains and Push Notifications for the App ID in the Apple Developer site (EAS can do this when it builds with your credentials).
12. In Play Console, create the app for `app.hungry.mobile`, fill in the store listing, the content rating questions, target audience, ads (none), and the Data safety form, including the account deletion web link `usehungry.com/account/delete`.
13. Let Google Play manage the signing key. Copy the app signing SHA 256 fingerprint from Play Console into the website's `ANDROID_APP_SIGNING_SHA256` setting, so `/.well-known/assetlinks.json` verifies the app links.
14. Run the closed test: at least 12 testers opted in for 14 days in a row, then apply for production access.
15. After the first AAB upload, open App bundle explorer in Play Console and confirm there is no 16 KB page size warning and no unexpected permissions.
16. Submit with `eas submit --profile production` (Android goes to the internal track as a draft first) and send for review.

## Sources

Apple upcoming requirements: https://developer.apple.com/news/upcoming-requirements/

Apple, submissions open for iOS 27 and the April 2027 SDK rule: https://developer.apple.com/news?id=k1mtkt1k

iOS and iPadOS 27 release notes (scene life cycle, launch screen, canOpenURL): https://developer.apple.com/documentation/ios-ipados-release-notes/ios-ipados-27-release-notes

Xcode 27.1 release notes: https://developer.apple.com/documentation/xcode-release-notes/xcode-27_1-release-notes

Apple forum answer on the scene life cycle rule: https://developer.apple.com/forums/thread/813300

App Store Review Guidelines (2.1, 3.1.2, 4.8, 5.1.1): https://developer.apple.com/app-store/review/guidelines/

Screenshot sizes: https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications

Expo SDK 57 changelog: https://expo.dev/changelog/sdk-57

Expo SDK 58 changelog: https://expo.dev/changelog/sdk-58

EAS build images: https://docs.expo.dev/build-reference/infrastructure/

Google Play target API level: https://developer.android.com/google/play/requirements/target-sdk

Google Play 16 KB pages: https://android-developers.googleblog.com/2025/05/prepare-play-apps-for-devices-with-16kb-page-size.html

Google Play account deletion: https://support.google.com/googleplay/android-developer/answer/13327111

Google Play testing for new personal accounts: https://support.google.com/googleplay/android-developer/answer/14151465
