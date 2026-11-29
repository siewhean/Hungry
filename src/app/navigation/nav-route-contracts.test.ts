import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();

function read(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), "utf8");
}

test("onboarding is welcome, then four counted steps: location, optional taste quiz, food openness, done", () => {
  const types = read("src/app/navigation/navigationTypes.ts");
  const stack = read("src/app/screens/onboarding/OnboardingStack.tsx");
  const progress = read("src/app/screens/onboarding/OnboardingProgress.tsx");
  const welcome = read("src/app/screens/onboarding/WelcomeScreen.tsx");
  const location = read("src/app/screens/onboarding/LocationPermissionScreen.tsx");
  const picker = read("src/app/screens/onboarding/ManualLocationPickerScreen.tsx");
  const quiz = read("src/app/screens/onboarding/TasteQuizScreen.tsx");
  const done = read("src/app/screens/onboarding/TasteProfileResultScreen.tsx");
  const openness = read("src/app/screens/onboarding/FoodOpennessScreen.tsx");
  const onboardingAuth = read("src/app/screens/onboarding/OnboardingAuthScreen.tsx");

  for (const routeName of [
    "OnboardingWelcome",
    "LocationPermission",
    "ManualLocationPicker",
    "TasteQuiz",
    "DietaryPreferences",
    "FoodOpenness",
    "TasteProfileResult",
    "OnboardingAuth",
  ]) {
    assert.match(types, new RegExp(`\\b${routeName}:`));
    assert.match(stack, new RegExp(`name="${routeName}"`));
  }
  // Intro, cuisine and other redundant screens are gone from the flow.
  for (const removed of [
    "OnboardingIntro1",
    "OnboardingIntro2",
    "OnboardingIntro3",
    "CuisineSelection",
    "FoodSelection",
    "TasteProfileLoading",
  ]) {
    assert.doesNotMatch(stack, new RegExp(`name="${removed}"`));
    assert.doesNotMatch(types, new RegExp(`\\b${removed}:`));
    assert.doesNotMatch(
      read("src/app/screens/dev/DeveloperLauncherScreen.tsx"),
      new RegExp(`"${removed}"`),
    );
  }
  for (const removedFile of [
    "CuisineSelectionScreen.tsx",
    "OnboardingIntro1Screen.tsx",
    "OnboardingIntroTemplate.tsx",
  ]) {
    assert.ok(!existsSync(path.join(root, "src/app/screens/onboarding", removedFile)), removedFile);
  }
  // After sign-up the signed-in app runs onboarding via Splash/RootNavigator.
  assert.doesNotMatch(read("src/app/screens/auth/SignUpScreen.tsx"), /continueAsGuest/);
  // Only RootNavigator routes after auth; SignUp no longer resets into onboarding itself.
  assert.doesNotMatch(read("src/app/screens/auth/SignUpScreen.tsx"), /screen: "OnboardingWelcome"/);
  assert.match(
    read("src/app/navigation/RootNavigator.tsx"),
    /isAuthenticated && !hasCompletedOnboarding[\s\S]*routes: \[onboardingEntryRoute\(\)\]/,
  );

  // One progress component, "Step x of 5" from Location to the account step. Welcome has no
  // counter (r2 onboarding-L14); the quiz fills the Taste segment per question instead of
  // showing a second counter (r4 onboarding-8).
  assert.match(
    progress,
    /ONBOARDING_STEPS = \[\s*"welcome",\s*"location",\s*"taste",\s*"openness",\s*"done",\s*"account",?\s*\] as const/,
  );
  assert.match(
    progress,
    /PROGRESS_STEPS = ONBOARDING_STEPS\.filter\(\(name\) => name !== "welcome"\)/,
  );
  assert.match(progress, /Step \$\{current\} of \$\{total\}/);
  assert.match(progress, /accessibilityRole="progressbar"/);
  assert.doesNotMatch(welcome, /<OnboardingProgress/);
  assert.match(location, /<OnboardingProgress step="location" \/>/);
  assert.match(picker, /\{isOnboarding \? <OnboardingProgress step="location" \/> : null\}/);
  assert.match(quiz, /<OnboardingProgress\s+step="taste"/);
  assert.match(quiz, /Question \$\{step \+ 1\} of \$\{questionCount\}/);
  // The shared bar counts the account step (5 of 5); the account screen draws it once the
  // shared sign-up form lands with the auth build.
  assert.match(progress, /"account"/);
  assert.match(done, /<OnboardingProgress step="done" \/>/);
  assert.match(openness, /\{isSettings \? null : <OnboardingProgress step="openness" \/>\}/);
  // The quiz no longer draws its own progress bar.
  assert.doesNotMatch(quiz, /progressAnim|progressTrack/);

  // Welcome -> Location (GPS or pick area) -> quiz -> done -> Home.
  assert.match(welcome, /navigation\.navigate\(nextOnboardingRoute\("OnboardingWelcome"\)\)/);
  assert.match(
    location,
    /const next = \(\) => \{\s*navigation\.navigate\(nextOnboardingRoute\("LocationPermission"\)\);/,
  );
  assert.match(
    location,
    /navigation\.navigate\("ManualLocationPicker", \{ mode: "onboarding" \}\)/,
  );
  assert.match(picker, /navigation\.navigate\(nextOnboardingRoute\("ManualLocationPicker"\)\)/);
  assert.match(
    quiz,
    /navigation\.navigate\("DietaryPreferences", \{[\s\S]*initialPhase: "dietary"[\s\S]*\}\)/,
  );
  assert.match(quiz, /route\.name === "DietaryPreferences"/);
  // The dietary route is a fresh TasteQuizScreen instance: the taste answers are carried over
  // in the onboarding draft (never as route params, which land in the web URL as
  // "[object Object]"), and a missing draft must never reset the vector to neutral.
  assert.match(
    quiz,
    /useOnboardingDraftStore\.getState\(\)\.rememberQuiz\(\{ answers: values, answeredKeys, step \}\);\s*navigation\.navigate\("DietaryPreferences", \{\s*mode: flowMode,\s*initialPhase: "dietary",\s*\}\)/,
  );
  assert.match(
    quiz,
    /useState<TasteVector>\(\s*carriedAnswers \?\?\s*\(flowMode === "profile" \? profile\.tasteVector : \(draft\?\.quiz\?\.answers \?\? INITIAL\)\),?\s*\)/,
  );
  assert.match(quiz, /if \(hasTasteAnswers\) \{\s*setTasteVector\(values\);/);
  // Swipes only change the local draft; the vector is committed once in handleFinish.
  assert.equal(quiz.match(/setTasteVector\(/g)?.length, 1);
  assert.doesNotMatch(types, /DietaryPreferences:[\s\S]{0,200}answers\?: TasteVector;/);
  assert.match(quiz, /navigation\.navigate\("FoodOpenness", \{ mode: "onboarding" \}\)/);
  // Openness: Continue saves the choice; Skip saves nothing (the default applies); both go to done.
  assert.match(openness, /navigation\.navigate\(nextOnboardingRoute\("FoodOpenness"\)\)/);
  assert.doesNotMatch(openness, /finish\(DEFAULT_FOOD_OPENNESS\)/);
  // The taste questions are optional, but Skip still asks about dietary needs
  // (without taste answers), and the quiz stays marked as skipped.
  assert.match(
    quiz,
    /setSkippedTasteQuiz\(true\);\s*useOnboardingDraftStore\s*\.getState\(\)\s*\.rememberQuiz\(\{ answers: values, answeredKeys: \[\], step \}\);\s*navigation\.navigate\("DietaryPreferences", \{\s*mode: flowMode,\s*initialPhase: "dietary",\s*\}\)/,
  );
  // Next through every question without answering is also a skip, not an all-balanced taste.
  assert.match(quiz, /const answeredAny = hasAnsweredAnyQuestion\(answeredKeys\)/);
  assert.match(
    quiz,
    /setSkippedTasteQuiz\(!hasTasteAnswers\);\s*const nextRoute = nextOnboardingRoute\("DietaryPreferences"\);\s*if \(nextRoute === "FoodOpenness"\) navigation\.navigate\("FoodOpenness", \{ mode: "onboarding" \}\)/,
  );
  assert.doesNotMatch(quiz, /navigation\.navigate\("LocationPermission"\)/);

  // Sign-in is required. The done step completes onboarding and resets to Home for a
  // signed-in user; a signed-out user goes to the account step, whose mandatory
  // wrapper completes onboarding (with the quiz-skip choice) before auth.
  for (const source of [location, picker, quiz, openness]) {
    assert.doesNotMatch(source, /completeOnboarding/);
  }
  // Welcome never completes onboarding: "Sign in" only stores the returning-account intent
  // (R4-ONB-4), so the account decides after sign-in whether onboarding runs.
  assert.doesNotMatch(welcome, /completeOnboarding/);
  assert.match(
    welcome,
    /const handleExistingAccountSignIn = \(\) => \{[\s\S]*?clearPendingDishSave\(\);\s*setReturningAccountIntent\(true\);[\s\S]*?screen: "Login"/,
  );
  assert.match(
    done,
    /if \(!isAuthenticated\) \{\s*navigation\.navigate\("OnboardingAuth"\);\s*return;\s*\}/,
  );
  // RootNavigator owns the transition Home once onboarding completes (one navigation).
  assert.match(
    done,
    /completeOnboarding\(hasSkippedTasteQuiz\);\s*if \(alreadyCompleted\) \{\s*navigation\.getParent<NavigationProp<RootStackParamList>>\(\)\?\.reset\(\{\s*index: 0,\s*routes: \[\{ name: "MainTabs", params: \{ screen: "Home" \} \}\],/,
  );
  assert.match(
    read("src/app/navigation/RootNavigator.tsx"),
    /currentTopRoute === "OnboardingStack" && hasCompletedOnboarding[\s\S]*?navigateHome\(\)/,
  );
  // Saving a dish as a guest never opens the account step early.
  assert.doesNotMatch(done, /setPendingSaveDish/);
  assert.match(
    read("src/app/screens/onboarding/MandatoryOnboardingAuthScreen.tsx"),
    /completeOnboarding\(hasSkippedTasteQuiz\)/,
  );
  assert.match(onboardingAuth, /const finishOnboarding = \(\) => \{\s*completeOnboarding\(\);/);
  assert.match(
    onboardingAuth,
    /screen: "EmailVerification",\s*params: \{ email, completedOnboarding: true \}/,
  );
  assert.match(
    read("src/app/screens/auth/EmailVerificationScreen.tsx"),
    /completeVerifiedSignUp\(shouldCompleteOnboarding\)/,
  );

  // A signed-out save on the done step is kept on the device and saved after the
  // required account step finishes; it never opens the account step early.
  assert.match(done, /rememberPendingDishSave\(dish\);/);
  assert.doesNotMatch(
    done,
    /rememberPendingDishSave\(dish\);\s*navigation\.navigate\("OnboardingAuth"\)/,
  );
  assert.match(
    read("src/features/auth/applySignedInProfile.ts"),
    /void flushPendingDishSave\(\)\.catch\(\(\) => undefined\);/,
  );
  assert.match(read("src/features/auth/applySignedInProfile.ts"), /flushPendingDishSave\(\)/);
});

test("root and nested route targets avoid stale or unregistered screens", () => {
  const types = read("src/app/navigation/navigationTypes.ts");
  const rootNavigator = read("src/app/navigation/RootNavigator.tsx");
  const favourites = read("src/app/screens/profile/SavedDishesSection.tsx");
  const settings = read("src/app/screens/profile/SettingsScreen.tsx");
  const merchantSettings = read("src/app/screens/merchant/MerchantSettingsScreen.tsx");

  assert.doesNotMatch(types, /DishDetailStandard/);
  assert.doesNotMatch(rootNavigator, /"SettingsV2"/);
  assert.match(favourites, /rootNavigation\.navigate\("MainTabs", \{ screen: "Discover" \}\)/);
  // The area follows the phone's location: Settings no longer opens the area search.
  assert.doesNotMatch(settings, /screen: "ManualLocationPicker"/);
  assert.match(merchantSettings, /CommonActions\.reset/);
  assert.match(
    merchantSettings,
    /routes: \[\{ name: "MainTabs", params: \{ screen: "Home" \} \}\]/,
  );
  assert.doesNotMatch(merchantSettings, /navigation\.navigate\("Profile" as never\)/);
});

test("Add a dish stays behind the review flag and resumes its composer after sign-in", () => {
  const tabs = read("src/app/navigation/SwipeableTabNavigator.tsx");
  const types = read("src/app/navigation/navigationTypes.ts");

  // The Post page sits in the swipe order (reached by the edge swipe); the bar button still opens
  // the review card, so the bar never navigates to it.
  assert.match(tabs, /<Tab\.Screen name="Create"/);
  assert.match(types, /^\s+Create: undefined;/m);
  assert.match(tabs, /navigation\.getParent<NavigationProp<RootStackParamList>>\(\)/);
  // The tab bar's create action writes a review now; posts open from elsewhere.
  assert.match(tabs, /FEATURE_FLAGS\.reviewCreationEnabled[\s\S]*key: "Create"/);
  assert.doesNotMatch(tabs, /navigate\("Post"\)/);
  assert.match(tabs, /preloadRoute\(rootNavigation, "ReviewStack", \{ screen: "ReviewMain" \}\)/);
  assert.doesNotMatch(tabs, /PostComposerV2/);
  assert.match(tabs, /const params = \{ screen: "ReviewMain" as const \}/);
  assert.match(
    tabs,
    /requireAccount\("Sign in to add a dish\.", \{ name: "ReviewStack", params \}\)/,
  );
});

test("going offline leaves the screen in place; the offline page is the only notice", () => {
  const rootNavigator = read("src/app/navigation/RootNavigator.tsx");

  assert.doesNotMatch(rootNavigator, /OfflineBanner/);
  assert.doesNotMatch(rootNavigator, /navigationRef\.navigate\("Offline"\)/);
  assert.doesNotMatch(rootNavigator, /currentTopRoute === "Offline"/);
  // The route stays registered for the developer launcher.
  assert.match(rootNavigator, /name="Offline"/);
});

test("wheel party mode is gated and /join links explain group spins are coming", () => {
  const wheelHome = read("src/app/screens/wheel/WheelHomeScreen.tsx");
  const wheelLobby = read("src/app/screens/wheel/WheelLobbyScreen.tsx");
  const wheelStore = read("src/store/useWheelStore.ts");

  assert.match(wheelHome, /const PARTY_ENABLED = FEATURE_FLAGS\.wheelPartyEnabled/);
  assert.match(
    wheelHome,
    /!PARTY_ENABLED && route\.params\?\.code[\s\S]*Group spins are coming soon/,
  );
  assert.match(wheelHome, /\{PARTY_ENABLED \? \([\s\S]*Join your friends/);
  assert.match(wheelLobby, /\{PARTY_ENABLED \? \([\s\S]*party\.code/);
  assert.match(wheelStore, /if \(!FEATURE_FLAGS\.wheelPartyEnabled\) \{/);
});
