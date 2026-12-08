import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "../api/client";

// Show pushes even while the app is open (e.g. "KYC verified").
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

async function saveToken(token: string) {
  await api.put("/users/me", { fcmToken: token });
}

/**
 * Asks for notification permission and saves this device's FCM token on the
 * server, so it can push KYC/vehicle updates (and new-KYC alerts to admins).
 * Returns a cleanup that stops listening for token changes. Never throws.
 */
export async function registerForPush(): Promise<() => void> {
  try {
    if (Platform.OS === "android") {
      // Must exist before asking — Android 13 shows its prompt only once a
      // channel exists, and the token call needs it too. The server sends
      // on this "default" channel.
      await Notifications.setNotificationChannelAsync("default", {
        name: "Updates",
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) ({ granted } = await Notifications.requestPermissionsAsync());
    if (!granted) return () => {};

    const { data } = await Notifications.getDevicePushTokenAsync();
    await saveToken(data);
    const sub = Notifications.addPushTokenListener(({ data: next }) => {
      saveToken(next).catch(() => {});
    });
    return () => sub.remove();
  } catch (err) {
    console.warn("Push registration failed", err);
    return () => {};
  }
}

// So a logged-out phone stops getting that account's notifications.
export async function unregisterPush() {
  try {
    await api.put("/users/me", { fcmToken: "" });
  } catch {
    // best effort — logout must still go through
  }
}
