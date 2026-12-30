const baseConfig = require("./app.json").expo;

const RELEASED_ANDROID_PERMISSIONS = [
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.CAMERA",
  "android.permission.INTERNET",
  "android.permission.VIBRATE",
];

// Library-merged permissions with no released feature behind them; blocked so
// manifest merging cannot reintroduce them. CAMERA is kept (owner decision 2026-10-25):
// review and menu photos offer "Take photo", asked only when used. Gallery picking uses the system
// photo picker, so no storage/media read permission is needed. ACCESS_NETWORK_STATE
// (Sentry/expo-updates) is intentionally left unblocked.
const RELEASED_ANDROID_BLOCKED_PERMISSIONS = [
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.WRITE_EXTERNAL_STORAGE",
  "android.permission.READ_MEDIA_IMAGES",
  "android.permission.READ_MEDIA_VIDEO",
  "android.permission.READ_MEDIA_AUDIO",
  "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
  "android.permission.ACCESS_BACKGROUND_LOCATION",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_LOCATION",
  "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.USE_BIOMETRIC",
  "android.permission.USE_FINGERPRINT",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.RECEIVE_BOOT_COMPLETED",
  "com.google.android.gms.permission.AD_ID",
];

// @rnmapbox/maps ships in released builds (owner decision 2026-10-25): the Home map needs real tiles.
// expo-audio ships in released builds for milestone sounds, playback only (owner decision 2026-11-14).
const RELEASED_NATIVE_MODULES = new Set(["expo-dev-client", "expo-video"]);

const RELEASED_INFO_PLIST_KEYS = [
  "DEV_CLIENT_TRY_TO_LAUNCH_LAST_BUNDLE",
  "NSAllowsLocalNetworking",
  "NSBonjourServices",
  "NSLocalNetworkUsageDescription",
  "NSLocationAlwaysUsageDescription",
  "NSLocationAlwaysAndWhenInUseUsageDescription",
  "NSFaceIDUsageDescription",
  "NSMicrophoneUsageDescription",
  // NSPhotoLibraryAddUsageDescription stays: the share sheet offers Save Image, and iOS ends an
  // app that saves to Photos without this message.
  "UIBackgroundModes",
  "CADisableMinimumFrameDurationOnPhone",
];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function resolveAppEnv() {
  const raw = process.env.EXPO_PUBLIC_APP_ENV || process.env.APP_ENV || process.env.NODE_ENV;
  if (raw === "production" || raw === "staging" || raw === "development") {
    return raw;
  }
  return "development";
}

function hasExplicitAppEnv() {
  const raw = process.env.EXPO_PUBLIC_APP_ENV || process.env.APP_ENV || process.env.NODE_ENV;
  return raw === "production" || raw === "staging" || raw === "development";
}

function pluginName(plugin) {
  return Array.isArray(plugin) ? plugin[0] : plugin;
}

function withoutPlugins(plugins, blockedNames) {
  return plugins.filter((plugin) => !blockedNames.has(pluginName(plugin)));
}

function withSentryPluginEnv(plugins) {
  return plugins.map((plugin) => {
    if (pluginName(plugin) !== "@sentry/react-native/expo") {
      return plugin;
    }

    const existingOptions = Array.isArray(plugin) && plugin[1] ? plugin[1] : {};
    const options = {
      ...existingOptions,
      url: existingOptions.url || "https://sentry.io/",
      organization: process.env.SENTRY_ORG || existingOptions.organization,
      project: process.env.SENTRY_PROJECT || existingOptions.project,
    };

    return ["@sentry/react-native/expo", options];
  });
}

function withReleasedImagePicker(plugins) {
  return plugins.map((plugin) => {
    if (pluginName(plugin) !== "expo-image-picker") return plugin;
    const existingOptions = Array.isArray(plugin) && plugin[1] ? plugin[1] : {};
    // The camera string stays; `microphonePermission: false` keeps the plugin from re-adding RECORD_AUDIO.
    return [
      "expo-image-picker",
      {
        photosPermission: existingOptions.photosPermission,
        cameraPermission: existingOptions.cameraPermission,
        microphonePermission: false,
      },
    ];
  });
}

module.exports = ({ config } = {}) => {
  const sourceConfig = config && Object.keys(config).length ? config : baseConfig;
  const resolvedConfig = sourceConfig === config ? { ...config } : clone(baseConfig);
  const appEnv = resolveAppEnv();
  const isReleasedProfile = appEnv === "staging" || appEnv === "production";

  resolvedConfig.plugins = withSentryPluginEnv(resolvedConfig.plugins || []);

  if (hasExplicitAppEnv()) {
    resolvedConfig.extra = {
      ...(resolvedConfig.extra || {}),
      appEnv,
      e2eDeveloperLauncherEnabled:
        appEnv === "development" &&
        process.env.EXPO_PUBLIC_HUNGRY_E2E_DATA_SOURCE === "mock" &&
        process.env.HUNGRY_EXPO_E2E_WEBSERVER === "1",
    };
  }

  if (!isReleasedProfile) {
    return resolvedConfig;
  }

  resolvedConfig.plugins = withoutPlugins(resolvedConfig.plugins || [], RELEASED_NATIVE_MODULES);
  resolvedConfig.plugins = withReleasedImagePicker(resolvedConfig.plugins);

  resolvedConfig.android = {
    ...(resolvedConfig.android || {}),
    // Copies: config plugins push into these arrays during resolution.
    permissions: [...RELEASED_ANDROID_PERMISSIONS],
    blockedPermissions: [...RELEASED_ANDROID_BLOCKED_PERMISSIONS],
  };

  resolvedConfig.ios = {
    ...(resolvedConfig.ios || {}),
    infoPlist: {
      ...((resolvedConfig.ios && resolvedConfig.ios.infoPlist) || {}),
    },
  };

  const releasedInfoPlist = resolvedConfig.ios.infoPlist;
  for (const key of RELEASED_INFO_PLIST_KEYS) {
    delete releasedInfoPlist[key];
  }

  return resolvedConfig;
};
