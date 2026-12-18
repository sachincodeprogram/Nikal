import React, {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { signOut } from "firebase/auth";
import { api, loadStoredToken, setAuthToken } from "../api/client";
import { auth } from "../config/firebase";
import { User } from "../types";
import { registerForPush, unregisterPush } from "../utils/push";

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  // idToken comes from Firebase Phone Auth on the client (wired up once the
  // Firebase project is configured — see mobile/README "Firebase setup").
  loginWithFirebaseToken: (idToken: string, name?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<User>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const token = await loadStoredToken();
      if (token) {
        // Retry a few times: the server may be waking up or the network slow.
        // Only a 401 (token no longer valid) logs the user out.
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const { data } = await api.get("/users/me");
            setUser(data);
            break;
          } catch (err: any) {
            if (err?.response?.status === 401) {
              await setAuthToken(null);
              break;
            }
            await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
          }
        }
      }
      setLoading(false);
    })();
  }, []);

  // Register for push once someone is logged in (and again if the account
  // changes), so the server knows which device to notify.
  const userId = user?._id;
  useEffect(() => {
    if (!userId) return;
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    registerForPush().then((stop) => {
      if (cancelled) stop();
      else cleanup = stop;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [userId]);

  async function loginWithFirebaseToken(idToken: string, name?: string) {
    const { data } = await api.post("/auth/firebase", { idToken, name });
    await setAuthToken(data.token);
    setUser(data.user);
  }

  async function logout() {
    await unregisterPush();
    await setAuthToken(null);
    setUser(null);
    // End the Google and Firebase sessions too, so the next login can pick
    // another account.
    await GoogleSignin.signOut().catch(() => {});
    await signOut(auth).catch(() => {});
  }

  async function refreshMe(): Promise<User> {
    const { data } = await api.get("/users/me");
    setUser(data);
    return data;
  }

  return (
    <AuthContext.Provider
      value={{ user, loading, loginWithFirebaseToken, logout, refreshMe }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
