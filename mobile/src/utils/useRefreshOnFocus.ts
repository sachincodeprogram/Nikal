import { useFocusEffect } from "@react-navigation/native";
import { useCallback } from "react";
import { AppState } from "react-native";

// Runs `load` when the screen gains focus, and again whenever the app comes
// back to the foreground while the screen is showing. Without the second
// part, a screen left open in the background (for example when a
// notification is tapped) keeps showing stale data.
export function useRefreshOnFocus(load: () => void) {
  useFocusEffect(
    useCallback(() => {
      load();
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") load();
      });
      return () => sub.remove();
    }, [load])
  );
}
