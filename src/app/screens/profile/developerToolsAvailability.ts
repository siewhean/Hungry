import { FEATURE_FLAGS } from "@/constants/featureFlags";

// QA uses production data. Check the installed binary, never a user preference or URL.
function canOpenDeveloperTools(): boolean {
  if (FEATURE_FLAGS.appEnv !== "production") return true;
  try {
    const { requireOptionalNativeModule } =
      require("expo-modules-core") as typeof import("expo-modules-core");
    const app = requireOptionalNativeModule<{ applicationId?: string }>("ExpoApplication");
    return app?.applicationId === "com.tohsh17.hungry.perfqa";
  } catch {
    return false;
  }
}

export const developerToolsAvailable = canOpenDeveloperTools();
