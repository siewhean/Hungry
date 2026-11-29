/**
 * Push notifications for stall alerts.
 *
 * The server (send-notifications edge function) sends Expo pushes whose data
 * carries `url` (a usehungry.com deep link) and `notificationId`. Opening one
 * goes through React Navigation linking, so the same sanitising and auth gates
 * as any other deep link apply.
 */

import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Device from "expo-device";
import type { NotificationResponse } from "expo-notifications";

import { trackAnalyticsEvent } from "@/lib/analytics";
import { getHungryService } from "@/lib/services/serviceProvider";
import { isPushUnsupportedByBuild, resolveNotificationPermission } from "./notificationPermission";

export const STALL_UPDATES_CHANNEL_ID = "stall-updates";

let notifications: typeof import("expo-notifications") | undefined;

function getDeviceNotifications() {
  if (!Device.isDevice) return undefined;
  if (notifications) return notifications;
  const nativeModule = require("expo-notifications") as typeof import("expo-notifications");
  nativeModule.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  notifications = nativeModule;
  return notifications;
}

/**
 * Asks for permission and registers this device's Expo push token. Returns false if declined.
 * With `askPermission: false` it registers only when permission is already granted.
 */
export async function registerForStallAlerts({ askPermission = true } = {}): Promise<boolean> {
  const Notifications = getDeviceNotifications();
  if (!Notifications) return false;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(STALL_UPDATES_CHANNEL_ID, {
      name: "Stall updates",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const status = await resolveNotificationPermission({
    askPermission,
    getPermissions: () => Notifications.getPermissionsAsync(),
    requestPermissions: () => Notifications.requestPermissionsAsync(),
  });
  if (status !== "granted") return false;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId ?? undefined;
  let token: string;
  try {
    ({ data: token } = await Notifications.getExpoPushTokenAsync({ projectId }));
  } catch (error) {
    // A build without the push entitlement can never get a token; nothing to report or retry.
    if (isPushUnsupportedByBuild(error)) return false;
    throw error;
  }
  await getHungryService().push.registerPushToken(token, Platform.OS === "ios" ? "ios" : "android");
  return true;
}

/**
 * The phone's notification permission for Hungry, read without asking. "denied" means the
 * user turned notifications off (or declined) in system settings.
 */
export async function getNotificationPermissionState(): Promise<
  "granted" | "denied" | "undetermined"
> {
  const Notifications = getDeviceNotifications();
  if (!Notifications) return "undetermined";
  const permissions = await Notifications.getPermissionsAsync();
  if (permissions.granted) return "granted";
  return permissions.status === "denied" ? "denied" : "undetermined";
}

const handledNotificationIds = new Set<string>();

function getOpenedUrl(response: NotificationResponse): string | null {
  const data = response.notification.request.content.data ?? {};
  const url = typeof data.url === "string" ? data.url : null;
  const notificationId = typeof data.notificationId === "string" ? data.notificationId : null;

  if (notificationId && !handledNotificationIds.has(notificationId)) {
    handledNotificationIds.add(notificationId);
    trackAnalyticsEvent("notification_opened", {
      notification_id: notificationId,
      category: typeof data.category === "string" ? data.category : "unknown",
    });
    void getHungryService()
      .push.markOpened(notificationId)
      .catch(() => {});
  }
  return url;
}

/** Linking `getInitialURL` addition: the notification that cold-started the app, if any. */
export function getInitialNotificationUrl(): string | null {
  const response = getDeviceNotifications()?.getLastNotificationResponse();
  return response ? getOpenedUrl(response) : null;
}

/** Linking `subscribe` addition: notifications tapped while the app is running. */
export function subscribeToNotificationOpens(listener: (url: string) => void) {
  const subscription = getDeviceNotifications()?.addNotificationResponseReceivedListener(
    (response) => {
      const url = getOpenedUrl(response);
      if (url) listener(url);
    },
  );
  return () => subscription?.remove();
}
