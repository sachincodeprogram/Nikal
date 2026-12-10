import { FirebaseRecaptchaVerifierModal } from "expo-firebase-recaptcha";
import { getApps, initializeApp } from "firebase/app";
import {
  ConfirmationResult,
  getAuth,
  inMemoryPersistence,
  initializeAuth,
  signInWithPhoneNumber,
  signOut,
} from "firebase/auth";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { firebaseConfig } from "../config/firebase";
import { useAuth } from "../context/AuthContext";
import { colors, fonts, radii, spacing } from "../theme";
import { PhoneIcon, ShieldCheckIcon } from "./icons";

// The OTP is confirmed on a separate, in-memory Firebase session, so the
// person's main sign-in (used for photo and document uploads) is untouched.
const VERIFY_APP = "phone-verify";
const verifyApp = getApps().find((a) => a.name === VERIFY_APP) ?? initializeApp(firebaseConfig, VERIFY_APP);
const verifyAuth = (() => {
  try {
    return initializeAuth(verifyApp, { persistence: inMemoryPersistence });
  } catch {
    return getAuth(verifyApp);
  }
})();

function toE164(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  return null;
}

// Firebase's own messages are technical; say what happened and what to do.
function sendErrorMessage(err: any): string {
  switch (err?.code) {
    case "auth/invalid-phone-number":
      return "This mobile number is not valid. Please check it and try again.";
    case "auth/too-many-requests":
      return "Too many OTP requests from this device. Please wait a while and try again.";
    case "auth/quota-exceeded":
      return "We cannot send OTPs right now (daily SMS limit reached). Please try again later.";
    case "auth/billing-not-enabled":
    case "auth/operation-not-allowed":
      return "OTP by SMS is not available right now. Please contact Nikal support.";
    case "auth/captcha-check-failed":
      return "The \"I'm not a robot\" check failed. Please try again.";
    case "auth/network-request-failed":
      return "No internet connection. Please check your network and try again.";
  }
  if (/cancel/i.test(err?.message ?? "")) return "You closed the \"I'm not a robot\" check. Tap Send OTP and complete it to get the code.";
  return `${err?.message ?? "Please try again in a moment."}${err?.code ? ` (${err.code})` : ""}`;
}

function maskPhone(phone: string) {
  return phone.length > 6 ? `${phone.slice(0, 3)} ${phone.slice(3, -4).replace(/\d/g, "•")}${phone.slice(-4)}` : phone;
}

// KYC step 1 (inside the Profile KYC card): shows the verified mobile
// number, or verifies one by OTP.
export default function PhoneVerifyCard() {
  const { user, refreshMe } = useAuth();
  const recaptcha = useRef<FirebaseRecaptchaVerifierModal>(null);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [sentTo, setSentTo] = useState("");
  const [busy, setBusy] = useState(false);

  if (user?.phone) {
    return (
      <View style={styles.row}>
        <ShieldCheckIcon size={18} color={colors.accent} />
        <Text style={styles.verifiedTitle}>Verified · {maskPhone(user.phone)}</Text>
      </View>
    );
  }

  async function sendOtp() {
    const e164 = toE164(phone);
    if (!e164) {
      Alert.alert("Invalid mobile number", "Please enter a valid 10-digit mobile number.");
      return;
    }
    setBusy(true);
    try {
      const result = await signInWithPhoneNumber(verifyAuth, e164, recaptcha.current!);
      setConfirmation(result);
      setSentTo(e164);
      setCode("");
    } catch (err: any) {
      console.warn("[otp] send failed", err?.code, err?.message);
      Alert.alert("Could not send OTP", sendErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmOtp() {
    if (!confirmation) return;
    if (!/^\d{6}$/.test(code)) {
      Alert.alert("Invalid code", "Please enter the 6-digit code sent to your mobile number.");
      return;
    }
    setBusy(true);
    try {
      const cred = await confirmation.confirm(code);
      const idToken = await cred.user.getIdToken();
      await api.post("/users/me/phone", { idToken });
      await refreshMe();
      setConfirmation(null);
      Alert.alert("Mobile number verified", "Thank you. Your mobile number has been verified successfully.");
    } catch (err: any) {
      const message =
        err?.response?.data?.message ??
        (err?.code === "auth/invalid-verification-code"
          ? "The code you entered is incorrect. Please check and try again."
          : err?.code === "auth/code-expired"
            ? "This code has expired. Please request a new OTP."
            : err?.message);
      Alert.alert("Verification failed", message);
    } finally {
      signOut(verifyAuth).catch(() => {});
      setBusy(false);
    }
  }

  return (
    <View>
      <FirebaseRecaptchaVerifierModal ref={recaptcha} firebaseConfig={firebaseConfig} attemptInvisibleVerification title="Security check" cancelLabel="Close" />
      <Text style={styles.helper}>We will send a one-time password (OTP) to your mobile number.</Text>

      {!confirmation ? (
        <>
          <View style={styles.inputRow}>
            <PhoneIcon size={17} color={colors.ink500} />
            <TextInput
              style={styles.input}
              placeholder="10-digit mobile number"
              placeholderTextColor={colors.ink300}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              maxLength={16}
            />
          </View>
          <TouchableOpacity style={styles.button} onPress={sendOtp} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Send OTP</Text>}
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.sentText}>Enter the 6-digit code sent to {sentTo}</Text>
          <TextInput
            style={[styles.input, styles.codeInput]}
            placeholder="••••••"
            placeholderTextColor={colors.ink300}
            keyboardType="number-pad"
            value={code}
            onChangeText={setCode}
            maxLength={6}
          />
          <TouchableOpacity style={styles.button} onPress={confirmOtp} disabled={busy}>
            {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Verify</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setConfirmation(null)} disabled={busy} hitSlop={8}>
            <Text style={styles.link}>Change number or resend code</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  verifiedTitle: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.accentDark },
  helper: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink500 },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    marginTop: spacing.md,
  },
  input: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.ink900, paddingVertical: 12 },
  codeInput: {
    flex: 0,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    letterSpacing: 6,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  sentText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700, marginTop: spacing.md },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: spacing.md,
  },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 14 },
  link: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark, textAlign: "center", marginTop: spacing.md },
});
