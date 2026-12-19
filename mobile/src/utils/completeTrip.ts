import { Alert } from "react-native";
import { api } from "../api/client";

// The driver can end a trip once it has left: passengers can then rate right
// away instead of waiting for the automatic close 12 hours later.
export function canCompleteTrip(departureAt: string, status: string, confirmedCount: number, now = Date.now()) {
  return ["active", "full", "started"].includes(status) && confirmedCount > 0 && now >= new Date(departureAt).getTime();
}

export function confirmCompleteTrip(rideId: string, passengers: number, onDone: () => void) {
  Alert.alert(
    "Trip poori ho gayi?",
    `${passengers === 1 ? "Passenger apni jagah utar gaya?" : `Saare ${passengers} passengers apni jagah utar gaye?`} Iske baad live location band ho jayegi aur aap ek doosre ko rating de paoge.`,
    [
      { text: "Abhi nahi", style: "cancel" },
      {
        text: "Haan, trip poori",
        onPress: async () => {
          try {
            await api.patch(`/rides/${rideId}/status`, { status: "completed" });
            onDone();
          } catch (err: any) {
            Alert.alert("Trip poori nahi ho payi", err?.response?.data?.message ?? "Internet check karke dobara try karo.");
          }
        },
      },
    ]
  );
}
