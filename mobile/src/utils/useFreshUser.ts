import { useCallback, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useRefreshOnFocus } from "./useRefreshOnFocus";

// The signed-in user, re-fetched each time the screen gains focus (and when
// the app returns to the foreground), so KYC approvals and other changes made
// elsewhere show up without restarting the app.
export function useFreshUser() {
  const auth = useAuth();
  const refreshRef = useRef(auth.refreshMe);
  refreshRef.current = auth.refreshMe;
  const reload = useCallback(() => {
    refreshRef.current().catch(() => {});
  }, []);
  useRefreshOnFocus(reload);
  return auth;
}
