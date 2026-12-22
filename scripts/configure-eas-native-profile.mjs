import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const RELEASED_ENVS = new Set(["staging", "production"]);
const SHARE_IMPORTS_APP_GROUP = "group.app.hungry.mobile.share-imports";
const SHARE_IMPORTS_INFO_KEY = "HungryShareImportsEnabled";
const SHARE_EXTENSION_DEPENDENCY = "C3E971E00000000000000028 /* PBXTargetDependency */,";
const SHARE_EXTENSION_EMBED_PHASE = "C3E971E00000000000000026 /* Embed Share Extension */,";
const HOST_EXTENSION_DEPENDENCY_ANCHOR = "\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = Hungry;";
const HOST_BUILD_PHASE_ANCHOR =
  "\t\t\t\t66E2B0A8767640828F33E30D /* [Expo Dev Launcher] Strip Local Network Keys for Release */,";
const RELEASED_ANDROID_PERMISSIONS = new Set([
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.CAMERA",
  "android.permission.INTERNET",
  "android.permission.VIBRATE",
]);
const REMOVED_ANDROID_PERMISSIONS = new Set([
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.READ_MEDIA_IMAGES",
  "android.permission.READ_MEDIA_VIDEO",
  "android.permission.RECORD_AUDIO",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.WRITE_EXTERNAL_STORAGE",
]);
const REMOVED_INFO_PLIST_KEYS = [
  "DEV_CLIENT_TRY_TO_LAUNCH_LAST_BUNDLE",
  "NSBonjourServices",
  "NSLocalNetworkUsageDescription",
  "NSLocationAlwaysUsageDescription",
  "NSLocationAlwaysAndWhenInUseUsageDescription",
  "NSFaceIDUsageDescription",
  "NSMicrophoneUsageDescription",
  "NSPhotoLibraryAddUsageDescription",
  "UIBackgroundModes",
  "CADisableMinimumFrameDurationOnPhone",
];
// Capabilities a released iOS build needs: universal links for usehungry.com share links and
// push for stall alerts. They live only in the EAS worktree because the free Personal Team that
// signs local device builds cannot hold them; the committed entitlements file stays empty.
const RELEASED_IOS_ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>aps-environment</key>
    <string>production</string>
    <key>com.apple.developer.associated-domains</key>
    <array>
      <string>applinks:usehungry.com</string>
      <string>applinks:www.usehungry.com</string>
    </array>
  </dict>
</plist>
`;
// @rnmapbox/maps stays linked (owner decision 2026-10-25) and expo-audio for milestone sounds,
// playback only (owner decision 2026-11-14); keep in step with app.config.js.
const RELEASED_NATIVE_MODULES = ["expo-dev-client", "expo-video"];

function resolveAppEnv(env) {
  const raw = env.EXPO_PUBLIC_APP_ENV || env.APP_ENV || env.NODE_ENV;
  return raw === "staging" || raw === "production" || raw === "development" ? raw : "development";
}

function releaseProfile(env) {
  const appEnv = resolveAppEnv(env);
  return {
    appEnv,
    isReleased: RELEASED_ENVS.has(appEnv),
    platform: env.EAS_BUILD_PLATFORM ?? null,
    iosShareImportsEnabled:
      env.EXPO_PUBLIC_APP_ENV === "staging" && env.EXPO_PUBLIC_ENABLE_SHARE_IMPORTS === "1",
    nativeModulesExcluded: RELEASED_ENVS.has(appEnv) ? RELEASED_NATIVE_MODULES : [],
    iosPermissionKeysRemoved: RELEASED_ENVS.has(appEnv) ? REMOVED_INFO_PLIST_KEYS : [],
    androidPermissionsKept: RELEASED_ENVS.has(appEnv)
      ? [...RELEASED_ANDROID_PERMISSIONS].sort()
      : null,
    androidPermissionsRemoved: RELEASED_ENVS.has(appEnv)
      ? [...REMOVED_ANDROID_PERMISSIONS].sort()
      : [],
  };
}

function removePlistEntry(contents, key) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return contents
    .replace(new RegExp(`\\s*<key>${escapedKey}</key>\\s*<string>[\\s\\S]*?</string>`, "g"), "")
    .replace(new RegExp(`\\s*<key>${escapedKey}</key>\\s*<true\\s*/>`, "g"), "")
    .replace(new RegExp(`\\s*<key>${escapedKey}</key>\\s*<false\\s*/>`, "g"), "")
    .replace(new RegExp(`\\s*<key>${escapedKey}</key>\\s*<array>[\\s\\S]*?</array>`, "g"), "");
}

function writeReleasedPackageJson(root) {
  const packagePath = path.join(root, "package.json");
  const packageJson = JSON.parse(readFileSync(packagePath, "utf8"));
  const existingExclude = packageJson.expo?.autolinking?.exclude ?? [];
  packageJson.expo = {
    ...(packageJson.expo ?? {}),
    autolinking: {
      ...(packageJson.expo?.autolinking ?? {}),
      exclude: [...new Set([...existingExclude, ...RELEASED_NATIVE_MODULES])].sort(),
    },
  };
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
}

function writeReleasedInfoPlist(root) {
  const plistPath = path.join(root, "ios", "Hungry", "Info.plist");
  let contents = readFileSync(plistPath, "utf8");
  for (const key of REMOVED_INFO_PLIST_KEYS) {
    contents = removePlistEntry(contents, key);
  }
  writeFileSync(plistPath, contents);
}

function writeReleasedEntitlements(root, enableShareImports = false) {
  const entitlementsPath = path.join(root, "ios", "Hungry", "Hungry.entitlements");
  const entitlements = enableShareImports
    ? RELEASED_IOS_ENTITLEMENTS.replace(
        "  </dict>",
        `    <key>com.apple.security.application-groups</key>
    <array>
      <string>${SHARE_IMPORTS_APP_GROUP}</string>
    </array>
  </dict>`,
      )
    : RELEASED_IOS_ENTITLEMENTS;
  writeFileSync(entitlementsPath, entitlements);
}

function iosProjectPath(root) {
  return path.join(root, "ios", "Hungry.xcodeproj", "project.pbxproj");
}

// A normal pod install drops unused Xcode objects from the detached extension.
// Add the embedding objects and references together in the signed alpha checkout.
const SHARE_EMBED_BUILD_FILE = "C3E971E00000000000000006";
const SHARE_CONTAINER_PROXY = "C3E971E00000000000000027";
const SHARE_DEPENDENCY_ID = "C3E971E00000000000000028";
const SHARE_PHASE_ID = "C3E971E00000000000000026";
const SHARE_PRODUCT = "C3E971E00000000000000017";
const SHARE_TARGET = "C3E971E00000000000000021";
const HUNGRY_PROJECT = "83CBB9F71A601CBA00E9B192";

function withShareEmbeddingObjects(project) {
  const records = [
    ["PBXBuildFile", SHARE_EMBED_BUILD_FILE,
      `isa = PBXBuildFile; fileRef = ${SHARE_PRODUCT}; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); };`],
    ["PBXContainerItemProxy", SHARE_CONTAINER_PROXY,
      `isa = PBXContainerItemProxy; containerPortal = ${HUNGRY_PROJECT}; proxyType = 1; remoteGlobalIDString = ${SHARE_TARGET}; remoteInfo = HungryShareExtension;`],
    ["PBXCopyFilesBuildPhase", SHARE_PHASE_ID,
      `isa = PBXCopyFilesBuildPhase; buildActionMask = 2147483647; dstPath = ""; dstSubfolderSpec = 13; files = (${SHARE_EMBED_BUILD_FILE}, ); name = "Embed Share Extension"; runOnlyForDeploymentPostprocessing = 0;`],
    ["PBXTargetDependency", SHARE_DEPENDENCY_ID,
      `isa = PBXTargetDependency; target = ${SHARE_TARGET}; targetProxy = ${SHARE_CONTAINER_PROXY};`],
  ];
  for (const [section, id, contents] of records) {
    if (new RegExp(`\\b${id}(?: /\\*[^\\n]*?\\*/)? =`).test(project)) continue;
    const begin = `/* Begin ${section} section */`;
    const row = `\t\t${id} = {${contents}};`;
    if (project.includes(begin)) {
      project = project.replace(begin, `${begin}\n${row}`);
    } else {
      project = project.replace("objects = {", `objects = {\n\n${begin}\n${row}\n/* End ${section} section */`);
    }
  }
  return project;
}

function prepareIosShareImports(root) {
  const projectPath = iosProjectPath(root);
  let project = withShareEmbeddingObjects(readFileSync(projectPath, "utf8"));
  if (!project.includes(SHARE_EXTENSION_DEPENDENCY)) {
    if (!project.includes(HOST_EXTENSION_DEPENDENCY_ANCHOR)) {
      throw new Error("Could not locate the Hungry Xcode target dependency list.");
    }
    project = project.replace(
      HOST_EXTENSION_DEPENDENCY_ANCHOR,
      HOST_EXTENSION_DEPENDENCY_ANCHOR.replace(
        "dependencies = (\n",
        `dependencies = (\n\t\t\t\t${SHARE_EXTENSION_DEPENDENCY}\n`,
      ),
    );
  }
  if (!project.includes(SHARE_EXTENSION_EMBED_PHASE)) {
    if (!project.includes(HOST_BUILD_PHASE_ANCHOR)) {
      throw new Error("Could not locate the Hungry Xcode target build phases.");
    }
    project = project.replace(
      HOST_BUILD_PHASE_ANCHOR,
      `${HOST_BUILD_PHASE_ANCHOR}\n\t\t\t\t${SHARE_EXTENSION_EMBED_PHASE}`,
    );
  }
  writeFileSync(projectPath, project);
  writeReleasedEntitlements(root, true);
  const plistPath = path.join(root, "ios", "Hungry", "Info.plist");
  const plist = readFileSync(plistPath, "utf8");
  if (!plist.includes(`<key>${SHARE_IMPORTS_INFO_KEY}</key>`)) {
    const updated = plist.replace(
      /<dict>/,
      `<dict>\n    <key>${SHARE_IMPORTS_INFO_KEY}</key>\n    <true/>`,
    );
    writeFileSync(plistPath, updated);
  }
}

function checkIosShareImportsProfile(root, enabled) {
  const project = readFileSync(iosProjectPath(root), "utf8");
  const hasDependency = project.includes(SHARE_EXTENSION_DEPENDENCY);
  const hasEmbedPhase = project.includes(SHARE_EXTENSION_EMBED_PHASE);
  if (enabled && !(hasDependency && hasEmbedPhase)) {
    throw new Error(
      "Prepare the iOS share extension before EAS resolves credentials with --prepare-ios-share.",
    );
  }
  if (!enabled && (hasDependency || hasEmbedPhase)) {
    throw new Error("Use an unmodified checkout for iOS builds without the share extension.");
  }
}

function writeReleasedAndroidManifest(root) {
  const manifestPath = path.join(root, "android", "app", "src", "main", "AndroidManifest.xml");
  let contents = readFileSync(manifestPath, "utf8");
  for (const permission of REMOVED_ANDROID_PERMISSIONS) {
    const escapedPermission = permission.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    contents = contents.replace(
      new RegExp(`\\s*<uses-permission\\s+android:name="${escapedPermission}"[^>]*/>`, "g"),
      "",
    );
  }
  contents = contents.replace(
    /\s*<service android:name="expo\.modules\.audio\.service\.AudioControlsService"[\s\S]*?<\/service>/g,
    "",
  );
  writeFileSync(manifestPath, contents);
}

function applyReleasedProfile(root, profile) {
  if (!profile.isReleased) return;
  const enableIosShareImports = profile.platform === "ios" && profile.iosShareImportsEnabled;
  if (profile.platform === "ios") {
    checkIosShareImportsProfile(root, enableIosShareImports);
  }
  writeReleasedPackageJson(root);
  writeReleasedInfoPlist(root);
  if (enableIosShareImports) writeReleasedEntitlements(root, true);
  else writeReleasedEntitlements(root);
  writeReleasedAndroidManifest(root);
}

const profile = releaseProfile(process.env);
if (process.argv.includes("--print-config")) {
  process.stdout.write(`${JSON.stringify(profile)}\n`);
  process.exit(0);
}

// EAS discovers dependencies and sets up signing before uploading the checkout. Keep the
// checked-in app buildable with a Personal Team and prepare only a disposable staging checkout.
if (process.argv.includes("--prepare-ios-share")) {
  if (!profile.iosShareImportsEnabled) {
    throw new Error(
      "Preparing iOS share imports requires staging and EXPO_PUBLIC_ENABLE_SHARE_IMPORTS=1.",
    );
  }
  prepareIosShareImports(process.cwd());
  process.exit(0);
}

// EAS runs this hook in an isolated uploaded worktree before dependency installation.
// Do not mutate a developer checkout when the hook is invoked outside an EAS platform build.
if (process.env.EAS_BUILD_PLATFORM) {
  applyReleasedProfile(process.cwd(), profile);
  process.stdout.write(
    `Configured ${profile.appEnv} native profile for ${process.env.EAS_BUILD_PLATFORM}.\n`,
  );
}
