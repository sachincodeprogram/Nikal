import { Alert, Platform, ToastAndroid } from "react-native";

// A short "done" note after an admin action, so a card that just vanished
// from the list doesn't leave the admin wondering whether it worked.
export function showDone(message: string) {
  if (Platform.OS === "android") ToastAndroid.show(message, ToastAndroid.SHORT);
  else Alert.alert(message);
}

// "5 min pehle", "3 ghante pehle", "2 din pehle".
export function agoText(at?: string | null, now = Date.now()) {
  if (!at) return "";
  const min = Math.max(0, Math.round((now - new Date(at).getTime()) / 60_000));
  if (min < 1) return "abhi";
  if (min < 60) return `${min} min pehle`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} ghante pehle`;
  return `${Math.round(h / 24)} din pehle`;
}
