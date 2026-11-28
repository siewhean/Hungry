# Hungry December 2026 iOS release runbook

Start once Apple Developer membership is active and the account holder has selected the Hungry app and owning team. This runbook covers a store-signed TestFlight candidate and the evidence to retain. App Store submission is a subsequent release decision.

## 1. Confirm ownership, app identity and access

- Account Holder accepts pending Apple agreements and verifies App Store Connect roles. Confirm the Hungry app record, team, bundle ID `app.hungry.mobile`, and iPhone-only support against the production EAS profile and bundle. Name availability is checked in App Store Connect.
- Record the approved source SHA, intended Supabase environment, Expo project, and EAS production channel before building. Check initial app version and increment the remote iOS build number through the production profile. Preserve the currently distributed build for fallback.
- Confirm production prerequisites in [the submission checklist](Roadmap/app-store-submission-checklist.md). Verify Wave 2/3 database and Edge Function contracts, the locationless launch-zone path, real catalogue coverage, support inbox delivery, and visibility of reviewer content on the target backend.
- Keep credentials in the owning secret store and provide identifiers or evidence with secret values redacted. [Expo signing roles](https://docs.expo.dev/app-signing/apple-developer-program-roles-and-permissions/)

## 2. Configure Sign in with Apple

- Enable Sign in with Apple for the Apple primary App ID. Hungry currently uses Supabase browser OAuth with PKCE, so associate a Services ID with that App ID. Register the Supabase Auth callback domain and exact HTTPS return URL from the provider dashboard. Add the exact app callback to the target Supabase redirect allowlist using the existing app auth redirect configuration.
- Configure the Apple client identifier and signed client secret in target Supabase Auth. Use the separate Apple sign-in signing key and log the rotation date without the key or token. Test the provider in staging before production changes.
- Production currently hard-disables Apple via `oauthProvidersEnabled` in `src/constants/featureFlags.ts`. Add or validate an explicit production release control, keeping email sign-in usable and holding iOS Google sign-in until the equivalent Apple option works. Check cancellation, first-use and repeated sign-in, Hide My Email, callback restoration, one profile per account, and account deletion. [Sign in with Apple setup](https://developer.apple.com/documentation/signinwithapple/configuring-your-environment-for-sign-in-with-apple) · [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

## 3. Configure APNs and verify delivery

- Enable Push Notifications on the App ID. In the approved EAS project run `eas credentials --platform ios`, choose `production`, and assign the team’s approved APNs authentication key. Keep the `.p8` in the approved secret store. Review shared key usage before any rotation and preserve the prior key until the replacement is proven.
- Inspect the production-signed `.ipa` for the bundle ID, production `aps-environment`, and expected associated domain before uploading. Never use a simulator to close the physical notification gate.
- Install the same TestFlight build on a physical iPhone. Use a dedicated test account and test a real worker-dispatched push. Record permission on/off, master switch on/off, a personalized open/priced dish alert at a scheduled test window, notification tap destination, Expo ticket status, receipt status, and handset arrival time. Verify that an invalid token is pruned and a delivery error is not counted as delivered. Redact user IDs and tokens in shared evidence.
- If credentials fail, check bundle/team/environment alignment and receipt error before replacing anything. Disable the target notification rollout until a retry is proven. [Expo app credentials](https://docs.expo.dev/app-signing/app-credentials/) · [Expo push receipts](https://docs.expo.dev/push-notifications/sending-notifications/)

## 4. Build, upload and distribute internally

1. After authorized credential and environment checks, build from the approved SHA with `eas build --platform ios --profile production`. The production profile is store distribution. Record the build ID/number and archive inspection.
2. Upload the exact artifact with `eas submit --platform ios --profile production --id <EAS_BUILD_ID>`. Complete App Store Connect processing and the export compliance questionnaire if Apple prompts.
3. In TestFlight choose the Hungry internal group and add the exact build manually. Test a clean install and an upgrade from the prior candidate. Check email login, Apple login, guest-entry shared dish links, invite links, Save continuation, offline Save/Tried reconnect and update-required behavior, then complete the physical notification checks.
4. Capture the six listing screens from the approved candidate using the [screenshot templates](../design/store-listing/README.md). Record build number, phone/simulator model, locale, theme, capture date, catalogue release and verified stall or dish identifiers.
5. Hold any external tester group until the internal verdict is signed off. External TestFlight needs Apple’s beta review when applicable. If a candidate regresses, stop further assignments and return to the last accepted build. Keep the earlier supported app version usable until rollout succeeds. [Expo TestFlight](https://docs.expo.dev/submit/testflight/) · [Apple TestFlight](https://developer.apple.com/testflight/)

## 5. Record the release decision

Attach the TestFlight build, consent and deletion smoke, reviewer-access proof, privacy and age-rating answers, original screenshots and their approved exports, delivery receipts and physical-device results. Check the [listing draft](app-store-listing-draft.md) against installed behavior. Leave acquisition of membership, credential assignment, provider enablement and upload open until confirmed in their owning dashboards.
