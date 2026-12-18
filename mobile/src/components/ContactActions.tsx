import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Alert, Linking, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import type { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { CarIcon, ChatIcon, PhoneIcon } from "./icons";

// What GET /messages/:bookingId/contact returns.
export interface BookingContact {
  status: string;
  canContact: boolean;
  reason: string | null;
  myRole: "passenger" | "driver";
  other: { name: string | null; phone: string | null };
  driverDriving: boolean;
}

export function fetchContact(bookingId: string) {
  return api.get<BookingContact>(`/messages/${bookingId}/contact`).then(({ data }) => data);
}

const firstName = (name?: string | null) => (name ?? "").trim().split(/\s+/)[0] || "your driver";

function dial(phone: string) {
  Linking.openURL(`tel:${phone}`).catch(() =>
    Alert.alert("Could not start the call", "Your phone could not open the dialer. Please try again.")
  );
}

type Pending = { bookingId: string; contact: BookingContact; fallbackName?: string };

/**
 * Calling the other person on a confirmed booking. Numbers are shared only
 * while the booking is confirmed (the server decides). A passenger calling a
 * driver first sees a short note: the driver may be on the road, so call
 * only when needed and keep it brief, or send a message instead.
 *
 * `call(bookingId, name)` starts it; render `sheet` once in the screen.
 * `onMessage` replaces "open the chat" (e.g. when already in the chat).
 */
export function useContactActions(onMessage?: (bookingId: string, name?: string) => void) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [pending, setPending] = useState<Pending | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const busy = useRef(false);

  const call = useCallback(async (bookingId: string, fallbackName?: string) => {
    if (busy.current) return;
    busy.current = true;
    setLoadingId(bookingId);
    try {
      const contact = await fetchContact(bookingId);
      if (!contact.canContact) {
        Alert.alert("Calling isn't available", contact.reason ?? "Calling opens once the booking is confirmed.");
        return;
      }
      if (!contact.other.phone) {
        Alert.alert("Number not available", "This member hasn't added a mobile number. Please send them a message instead.");
        return;
      }
      if (contact.myRole === "passenger") setPending({ bookingId, contact, fallbackName });
      else dial(contact.other.phone);
    } catch (err: any) {
      Alert.alert("Could not start the call", err?.response?.data?.message ?? "Please check your connection and try again.");
    } finally {
      busy.current = false;
      setLoadingId(null);
    }
  }, []);

  const name = pending ? pending.contact.other.name ?? pending.fallbackName : undefined;
  const sheet = (
    <DriverCallSheet
      pending={pending}
      onClose={() => setPending(null)}
      onMessage={() => {
        const p = pending;
        setPending(null);
        if (!p) return;
        if (onMessage) onMessage(p.bookingId, name);
        else navigation.navigate("Chat", { bookingId: p.bookingId, otherUserName: name ?? undefined });
      }}
      onCall={() => {
        const phone = pending?.contact.other.phone;
        setPending(null);
        if (phone) dial(phone);
      }}
    />
  );

  return { call, sheet, loadingId };
}

function DriverCallSheet({
  pending,
  onClose,
  onMessage,
  onCall,
}: {
  pending: Pending | null;
  onClose: () => void;
  onMessage: () => void;
  onCall: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!pending) return null;
  const name = firstName(pending.contact.other.name ?? pending.fallbackName);
  const driving = pending.contact.driverDriving;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md }]}>
        <View style={styles.handle} />
        <View style={styles.badge}>
          <CarIcon size={32} color={colors.amberDark} />
        </View>
        <View style={styles.tagline}>
          <Text style={styles.taglineText}>Safety first</Text>
        </View>
        <Text style={styles.title}>{driving ? `${name} is driving right now` : `${name} may be on the road`}</Text>
        <Text style={styles.body}>
          For everyone's safety, please call only when it's really needed, and keep the call short. For anything else, a
          message works best — {name} will reply as soon as it's safe to stop.
        </Text>

        <View style={styles.tips}>
          <Text style={styles.tip}>
            <Text style={styles.tipStrong}>No need to call to confirm. </Text>
            You'll get a notification when {name} is close and when they reach your pickup point.
          </Text>
          <View style={styles.tipDivider} />
          <Text style={styles.tip}>
            <Text style={styles.tipStrong}>A quick call is fine </Text>
            if you're running late or can't find the pickup point.
          </Text>
        </View>

        <TouchableOpacity style={styles.primary} onPress={onMessage} activeOpacity={0.85}>
          <ChatIcon size={17} color={colors.white} />
          <Text style={styles.primaryText}>Send a message instead</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onCall} activeOpacity={0.85}>
          <PhoneIcon size={17} color={colors.accentDark} />
          <Text style={styles.secondaryText}>Call {name}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose} hitSlop={8}>
          <Text style={styles.cancel}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

// A round call button for list rows, next to the chat button.
export function CallButton({ onPress, loading, tinted }: { onPress: () => void; loading?: boolean; tinted?: boolean }) {
  return (
    <TouchableOpacity
      style={tinted ? styles.callBtn : styles.callBtnPlain}
      onPress={onPress}
      disabled={loading}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel="Call"
    >
      {loading ? <ActivityIndicator size="small" color={colors.accent} /> : <PhoneIcon size={16} color={colors.accent} />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(21,34,32,0.45)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    alignItems: "center",
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.ink200, marginBottom: spacing.lg },
  badge: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.amberTint,
    alignItems: "center",
    justifyContent: "center",
  },
  tagline: {
    marginTop: spacing.md,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.accentTint,
  },
  taglineText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.accentDark, letterSpacing: 0.2 },
  title: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink900, textAlign: "center", marginTop: spacing.md },
  body: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.ink500,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  tips: {
    alignSelf: "stretch",
    marginTop: spacing.lg,
    backgroundColor: colors.bg,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  tip: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink700 },
  tipStrong: { fontFamily: fonts.bold, color: colors.ink900 },
  tipDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.sm },
  primary: {
    alignSelf: "stretch",
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xl,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.button,
  },
  primaryText: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
  secondary: {
    alignSelf: "stretch",
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
    borderWidth: 1.5,
    borderColor: colors.accentTint2,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { fontFamily: fonts.bold, fontSize: 15, color: colors.accentDark },
  cancel: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink500, marginTop: spacing.lg },
  callBtnPlain: { padding: 2, minWidth: 20, alignItems: "center" },
  callBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
  },
});
