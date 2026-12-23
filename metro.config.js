const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const path = require("path");

// getSentryExpoConfig extends expo/metro-config, which resolves the tsconfig "@/..." paths.
const config = getSentryExpoConfig(__dirname);

config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  "@": path.resolve(__dirname, "src"),
};

config.resolver.assetExts = [
  ...(config.resolver.assetExts || []),
  "riv",
];

// Never allow Metro to resolve or bundle local .env* files as JavaScript modules.
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(existingBlockList)
    ? existingBlockList
    : existingBlockList
      ? [existingBlockList]
      : []),
  /[\\/]\.env(\..+)?$/,
];

config.transformer.babelTransformerPath = path.join(
  __dirname,
  "scripts/metro-babel-transformer.cjs",
);

// Released builds (staging and production) always read from Supabase, so keep the mock service,
// mock fixtures and the 9.4 MB Excel catalog out of their bundles by resolving their entry
// modules to a stub. Without this a staging build could show the old bundled catalog in an outage.
// Their only non-test importers are serviceProvider.ts and the __DEV__-only DeveloperLauncher.
if (["staging", "production"].includes(process.env.EXPO_PUBLIC_APP_ENV)) {
  const servicesDir = path.join(__dirname, "src/lib/services");
  const releaseStubbedModules = new Set(
    [
      "mock/mockService.ts",
      "mock/repositories.ts",
      "mock/data.ts",
      "excel/excelService.ts",
      "excel/repositories.ts",
      "excel/excelCatalog.generated.json",
      "catalog/excelFallback.ts",
    ].map((file) => path.join(servicesDir, file)),
  );
  const releaseBundleStub = path.join(servicesDir, "excel/releaseBundleStub.js");
  const upstreamResolveRequest = config.resolver.resolveRequest;

  config.resolver.resolveRequest = (context, moduleName, platform) => {
    const resolution = upstreamResolveRequest
      ? upstreamResolveRequest(context, moduleName, platform)
      : context.resolveRequest(context, moduleName, platform);
    if (resolution.type === "sourceFile" && releaseStubbedModules.has(resolution.filePath)) {
      return { type: "sourceFile", filePath: releaseBundleStub };
    }
    return resolution;
  };
}

if (process.env.HUNGRY_METRO_USE_WATCHMAN === "0") {
  config.resolver.useWatchman = false;
}

module.exports = config;
