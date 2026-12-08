import {
  ConfirmationResult,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from "firebase/auth";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, getToken, setToken, setUnauthorizedHandler } from "./api";
import { firebaseAuth } from "./firebase";
import { User } from "./types";

interface AuthValue {
  admin: User | null;
  checking: boolean;
  loginWithGoogle: () => Promise<void>;
  sendOtp: (phone: string, recaptchaContainerId: string) => Promise<ConfirmationResult>;
  confirmOtp: (confirmation: ConfirmationResult, code: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [admin, setAdmin] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  const logout = useCallback(() => {
    setToken(null);
    setAdmin(null);
    signOut(firebaseAuth).catch(() => {});
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) {
      setChecking(false);
      return;
    }
    api
      .get<User>("/users/me")
      .then((me) => (me.isAdmin ? setAdmin(me) : logout()))
      .catch(logout)
      .finally(() => setChecking(false));
  }, [logout]);

  // Trade a Firebase sign-in for our own JWT; only admins get in.
  async function finishLogin(firebaseUser: FirebaseUser) {
    const idToken = await firebaseUser.getIdToken();
    const { token, user } = await api.post<{ token: string; user: User }>("/auth/firebase", { idToken });
    if (!user.isAdmin) {
      await signOut(firebaseAuth);
      throw new Error(`${user.email ?? user.phone ?? "Ye account"} admin nahi hai.`);
    }
    setToken(token);
    setAdmin(user);
  }

  async function loginWithGoogle() {
    const result = await signInWithPopup(firebaseAuth, new GoogleAuthProvider());
    await finishLogin(result.user);
  }

  async function sendOtp(phone: string, recaptchaContainerId: string) {
    const verifier = new RecaptchaVerifier(firebaseAuth, recaptchaContainerId, { size: "invisible" });
    return signInWithPhoneNumber(firebaseAuth, phone, verifier);
  }

  async function confirmOtp(confirmation: ConfirmationResult, code: string) {
    const result = await confirmation.confirm(code);
    await finishLogin(result.user);
  }

  return (
    <AuthContext.Provider value={{ admin, checking, loginWithGoogle, sendOtp, confirmOtp, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
