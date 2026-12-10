import { createNavigationContainerRef } from "@react-navigation/native";
import * as Notifications from "expo-notifications";
import type { RootStackParamList } from "./RootNavigator";

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

type PushData = { screen?: string; rideId?: string; bookingId?: string; otherUserName?: string; rateeName?: string };

let pending: PushData | null = null;

// FCM data can sit on content.data or on the raw remote message, depending
// on how the push arrived (foreground, background, cold start).
function dataOf(response: Notifications.NotificationResponse): PushData {
  const req = response.notification.request;
  const trigger = req.trigger as { remoteMessage?: { data?: PushData } } | null;
  return { ...(trigger?.remoteMessage?.data ?? {}), ...((req.content.data as PushData) ?? {}) };
}

function open(data: PushData) {
  if (!navigationRef.isReady() || !navigationRef.getRootState()?.routeNames.includes("Home")) {
    pending = data; // not logged in / not mounted yet: open once ready
    return;
  }
  pending = null;
  switch (data.screen) {
    case "LiveTrip":
      if (data.rideId) navigationRef.navigate("LiveTrip", { rideId: data.rideId });
      break;
    case "DriverRides":
      navigationRef.navigate("DriverRides");
      break;
    case "Chat":
      if (data.bookingId) {
        navigationRef.navigate("Chat", { bookingId: data.bookingId, otherUserName: data.otherUserName || undefined });
      }
      break;
    case "RateTrip":
      if (data.bookingId) {
        navigationRef.navigate("RateTrip", { bookingId: data.bookingId, rateeName: data.rateeName || undefined });
      }
      break;
    case "MyBookings":
      navigationRef.navigate("MyBookings");
      break;
  }
}

// Call from NavigationContainer's onReady and whenever the logged-in stack
// mounts, to open a notification tapped before the app was ready.
export function flushPendingNotification() {
  if (pending) open(pending);
}

// Opens the screen a tapped notification points at, including the one that
// launched the app. Returns a cleanup.
export function listenForNotificationTaps(): () => void {
  // Clear it once handled, or the next normal launch would open it again.
  Notifications.getLastNotificationResponseAsync()
    .then((r) => {
      if (!r) return;
      open(dataOf(r));
      return Notifications.clearLastNotificationResponseAsync();
    })
    .catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    open(dataOf(r));
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
  });
  return () => sub.remove();
}
