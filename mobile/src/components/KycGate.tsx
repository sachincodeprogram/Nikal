import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import React, { useCallback, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import type { KycNext, RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Vehicle } from "../types";
import {
  KycMode,
  KycStep,
  STEP_INFO,
  StepState,
  StepStates,
  isComplete,
  stepStates,
  stepsFor,
  waitingOnReviewOnly,
} from "../utils/verification";
import { CheckIcon, ClockIcon, LockIcon, ShieldCheckIcon } from "./icons";

export function StateChip({ state }: { state: StepState }) {
  const look = {
    done: { bg: colors.accentTint, fg: colors.accentDark, text: "Verified" },
    review: { bg: colors.amberTint, fg: colors.amberDark, text: "In review" },
    rejected: { bg: colors.dangerTint, fg: colors.dangerDark, text: "Action needed" },
    todo: { bg: colors.ink100, fg: colors.ink500, text: "Pending" },
  }[state];
  return (
    <View style={[styles.chip, { backgroundColor: look.bg }]}>
      <Text style={[styles.chipText, { color: look.fg }]}>{look.text}</Text>
    </View>
  );
}

type GateState = { mode: KycMode; states: StepStates; next?: KycNext };

/**
 * Keeps unverified members out of searching (passengers) and publishing
 * (drivers). `ensure` resolves true when they may go ahead; otherwise it
 * opens a short sheet explaining why, which leads to the KYC screen.
 * Render `sheet` once in the screen.
 */
export function useKycGate() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, refreshMe } = useAuth();
  const [gate, setGate] = useState<GateState | null>(null);
  const checking = useRef(false);

  const ensure = useCallback(
    async (mode: KycMode, next?: KycNext): Promise<boolean> => {
      if (checking.current) return false;
      checking.current = true;
      try {
        // Approvals happen elsewhere (our team, push): check the latest.
        const fresh = (await refreshMe().catch(() => null)) ?? user;
        let vehicles: Vehicle[] = [];
        if (mode === "driver") {
          vehicles = await api.get("/vehicles").then(({ data }) => data).catch(() => []);
        }
        const states = stepStates(mode, fresh, vehicles);
        if (isComplete(states)) return true;
        setGate({ mode, states, next });
        return false;
      } finally {
        checking.current = false;
      }
    },
    [user, refreshMe]
  );

  // For a KYC_REQUIRED refusal from the server: show the same sheet.
  const show = useCallback(
    (mode: KycMode, next?: KycNext) => {
      setGate({ mode, states: stepStates(mode, user, []), next });
    },
    [user]
  );

  const sheet = (
    <KycGateSheet
      gate={gate}
      onClose={() => setGate(null)}
      onStart={() => {
        const g = gate;
        setGate(null);
        if (g) navigation.navigate("Kyc", { mode: g.mode, next: g.next });
      }}
    />
  );

  return { ensure, show, sheet };
}

function KycGateSheet({ gate, onClose, onStart }: { gate: GateState | null; onClose: () => void; onStart: () => void }) {
  const insets = useSafeAreaInsets();
  if (!gate) return null;
  const { mode, states } = gate;
  const steps = stepsFor(mode);
  const reviewOnly = waitingOnReviewOnly(states);
  const doneCount = steps.filter((s) => states[s] === "done").length;

  const title = reviewOnly
    ? "Almost there!"
    : mode === "driver"
      ? "Become a verified driver"
      : "Verify once, travel with confidence";
  const body = reviewOnly
    ? "You've sent everything we need. Our team is reviewing your details — we'll notify you as soon as you're verified."
    : mode === "driver"
      ? "Passengers ride only with verified drivers. Complete these quick steps once, and you can start publishing rides."
      : "Everyone on Nikal is verified, so you always know who you're travelling with. It takes about 2 minutes, and you only do it once.";

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md }]}>
        <View style={styles.handle} />
        <View style={styles.badge}>
          <ShieldCheckIcon size={34} color={colors.accent} />
        </View>
        <View style={styles.tagline}>
          <Text style={styles.taglineText}>Aapki safety, hamari zimmedari</Text>
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>

        <View style={styles.steps}>
          {steps.map((step: KycStep, i) => {
            const state = states[step] ?? "todo";
            return (
              <View key={step} style={[styles.stepRow, i > 0 && styles.stepRowBorder]}>
                <View style={[styles.stepNum, state === "done" && styles.stepNumDone]}>
                  {state === "done" ? (
                    <CheckIcon size={12} />
                  ) : state === "review" ? (
                    <ClockIcon size={13} color={colors.amberDark} />
                  ) : (
                    <Text style={styles.stepNumText}>{i + 1}</Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepTitle}>{STEP_INFO[step].title}</Text>
                  <Text style={styles.stepSub}>{STEP_INFO[step].sub}</Text>
                </View>
                <StateChip state={state} />
              </View>
            );
          })}
        </View>

        <TouchableOpacity style={styles.primary} onPress={onStart} activeOpacity={0.85}>
          <Text style={styles.primaryText}>
            {reviewOnly ? "View status" : doneCount > 0 ? "Continue verification" : "Start verification"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={onClose} hitSlop={8}>
          <Text style={styles.secondary}>Maybe later</Text>
        </TouchableOpacity>

        <View style={styles.privacy}>
          <LockIcon size={13} color={colors.ink400} />
          <Text style={styles.privacyText}>Your documents stay private and are never shown to other members.</Text>
        </View>
      </View>
    </Modal>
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
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
  },
  tagline: {
    marginTop: spacing.md,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.amberTint,
  },
  taglineText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.amberDark, letterSpacing: 0.2 },
  title: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink900, textAlign: "center", marginTop: spacing.md },
  body: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.ink500,
    textAlign: "center",
    marginTop: spacing.sm,
  },
  steps: {
    alignSelf: "stretch",
    marginTop: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
  },
  stepRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  stepRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  stepNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.ink100,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumDone: { backgroundColor: colors.accent },
  stepNumText: { fontFamily: fonts.extrabold, fontSize: 12, color: colors.ink700 },
  stepTitle: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  stepSub: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 1 },
  chip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.pill },
  chipText: { fontFamily: fonts.bold, fontSize: 10.5 },
  primary: {
    alignSelf: "stretch",
    marginTop: spacing.xl,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 16,
    alignItems: "center",
    ...shadow.button,
  },
  primaryText: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
  secondary: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink500, marginTop: spacing.lg },
  privacy: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.lg, paddingHorizontal: spacing.md },
  privacyText: { flex: 1, fontFamily: fonts.semibold, fontSize: 11, color: colors.ink400 },
});
