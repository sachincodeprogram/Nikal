import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { LinearGradient } from "expo-linear-gradient";
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import DrivingLicenceCard from "../components/DrivingLicenceCard";
import IdentityVerifyCard from "../components/IdentityVerifyCard";
import { StateChip } from "../components/KycGate";
import { KeyboardScroll } from "../components/KeyboardAware";
import PhoneVerifyCard from "../components/PhoneVerifyCard";
import VehicleForm, { resendVehicleDocs } from "../components/VehicleForm";
import {
  BikeIcon,
  CarIcon,
  CheckIcon,
  ChevronRightIcon,
  ClockIcon,
  IdCardIcon,
  LockIcon,
  PhoneIcon,
  ShieldCheckIcon,
} from "../components/icons";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Vehicle } from "../types";
import { useFreshUser } from "../utils/useFreshUser";
import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";
import {
  KycMode,
  KycStep,
  STEP_INFO,
  StepState,
  isComplete,
  stepStates,
  stepsFor,
  waitingOnReviewOnly,
} from "../utils/verification";

type Props = NativeStackScreenProps<RootStackParamList, "Kyc">;

const actionable = (s: StepState | undefined) => s === "todo" || s === "rejected";

const STEP_ICON: Record<KycStep, (color: string) => React.ReactNode> = {
  phone: (c) => <PhoneIcon size={18} color={c} />,
  identity: (c) => <IdCardIcon size={18} color={c} />,
  licence: (c) => <IdCardIcon size={18} color={c} />,
  vehicle: (c) => <CarIcon size={18} color={c} />,
};

const NEXT_LABEL = { Search: "Find a ride", PublishRide: "Publish a ride" } as const;

export default function KycScreen({ navigation, route }: Props) {
  const { user } = useFreshUser();
  const insets = useSafeAreaInsets();
  const next = route.params?.next;
  const [mode, setMode] = useState<KycMode>(route.params?.mode ?? (user?.role === "driver" ? "driver" : "passenger"));
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehiclesLoaded, setVehiclesLoaded] = useState(false);
  const [showVehicleForm, setShowVehicleForm] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const loadVehicles = useCallback(() => {
    api
      .get("/vehicles")
      .then(({ data }) => setVehicles(data))
      .catch(() => {})
      .finally(() => setVehiclesLoaded(true));
  }, []);
  useRefreshOnFocus(loadVehicles);

  const steps = stepsFor(mode);
  const states = stepStates(mode, user, vehicles);
  const doneCount = steps.filter((s) => states[s] === "done").length;
  const complete = isComplete(states);
  const reviewOnly = waitingOnReviewOnly(states);
  const firstActionable = steps.find((s) => actionable(states[s])) ?? null;
  const [open, setOpen] = useState<KycStep | null>(firstActionable);

  // When the open step is finished (or sent for review), move on to the next.
  const statesKey = steps.map((s) => states[s]).join(",");
  useEffect(() => {
    setOpen((cur) => (cur && actionable(states[cur]) ? cur : firstActionable));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statesKey]);

  function finish() {
    if (next) navigation.replace(next);
    else navigation.goBack();
  }

  function renderStepBody(step: KycStep) {
    switch (step) {
      case "phone":
        return <PhoneVerifyCard />;
      case "identity":
        return <IdentityVerifyCard />;
      case "licence":
        return <DrivingLicenceCard bare />;
      case "vehicle":
        return renderVehicleStep();
    }
  }

  function renderVehicleStep() {
    if (!vehiclesLoaded) return <ActivityIndicator color={colors.accent} />;
    const formOpen = showVehicleForm || vehicles.length === 0;
    return (
      <View>
        {vehicles.map((v) => {
          const state: StepState = v.verified
            ? "done"
            : v.docsStatus === "pending"
              ? "review"
              : v.docsStatus === "rejected"
                ? "rejected"
                : "todo";
          return (
            <View key={v._id} style={styles.vehicleRow}>
              <View style={[styles.vehicleIcon, { backgroundColor: v.type === "BIKE" ? colors.amberTint : colors.accentTint }]}>
                {v.type === "BIKE" ? <BikeIcon size={18} color={colors.amberDark} /> : <CarIcon size={18} color={colors.accentDark} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.vehicleName}>
                  {v.make} {v.model}
                </Text>
                <Text style={styles.vehiclePlate}>{v.plateNo}</Text>
                {state === "rejected" && !!v.rejectionReason && (
                  <Text style={styles.vehicleRejected}>{v.rejectionReason}</Text>
                )}
                {(state === "rejected" || state === "todo") && (
                  <TouchableOpacity
                    style={styles.resendButton}
                    disabled={resendingId === v._id}
                    onPress={async () => {
                      const sent = await resendVehicleDocs(v, user?._id, (on) => setResendingId(on ? v._id : null));
                      if (sent) loadVehicles();
                    }}
                  >
                    {resendingId === v._id ? (
                      <ActivityIndicator size="small" color={colors.accentDark} />
                    ) : (
                      <Text style={styles.resendText}>Send documents</Text>
                    )}
                  </TouchableOpacity>
                )}
              </View>
              <StateChip state={state} />
            </View>
          );
        })}
        {formOpen ? (
          <View style={vehicles.length > 0 && styles.formTop}>
            <VehicleForm
              onSaved={() => {
                setShowVehicleForm(false);
                loadVehicles();
              }}
              onCancel={vehicles.length > 0 ? () => setShowVehicleForm(false) : undefined}
            />
          </View>
        ) : (
          <TouchableOpacity style={styles.addVehicle} onPress={() => setShowVehicleForm(true)}>
            <Text style={styles.addVehicleText}>+ Add another vehicle</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  return (
    <KeyboardScroll
      style={styles.screen}
      contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom, spacing.xxl) + spacing.xxxl }]}
    >
      <LinearGradient colors={["#00957F", "#00655C"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
        <View style={styles.heroTop}>
          <View style={styles.heroBadge}>
            <ShieldCheckIcon size={26} color={colors.white} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroKicker}>Aapki safety, hamari zimmedari</Text>
            <Text style={styles.heroTitle}>Your safety comes first</Text>
          </View>
        </View>
        <Text style={styles.heroSub}>
          {mode === "driver"
            ? "Passengers travel only with verified drivers. A one-time check, and you're ready to share rides."
            : "Every member of Nikal is verified, so you always know who you're travelling with. A one-time, 2-minute check."}
        </Text>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${(doneCount / steps.length) * 100}%` }]} />
        </View>
        <Text style={styles.progressText}>
          {doneCount} of {steps.length} steps verified
        </Text>
      </LinearGradient>

      {complete && (
        <View style={styles.successCard}>
          <View style={styles.successBadge}>
            <CheckIcon size={20} />
          </View>
          <Text style={styles.successTitle}>You're verified!</Text>
          <Text style={styles.successText}>
            {mode === "driver"
              ? "Thank you for helping keep Nikal safe. You can now publish rides."
              : "Thank you for helping keep Nikal safe. You can now search and book rides."}
          </Text>
          <TouchableOpacity style={styles.successButton} onPress={finish}>
            <Text style={styles.successButtonText}>{next ? NEXT_LABEL[next] : "Done"}</Text>
          </TouchableOpacity>
        </View>
      )}

      {reviewOnly && (
        <View style={styles.reviewCard}>
          <ClockIcon size={20} color={colors.amberDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.reviewTitle}>You're all done — we're reviewing</Text>
            <Text style={styles.reviewText}>
              Our team usually completes reviews within a few hours (at most 24). We'll send you a notification as soon as
              you're verified.
            </Text>
          </View>
        </View>
      )}

      {steps.map((step, i) => {
        const state = states[step] ?? "todo";
        const isOpen = open === step;
        const done = state === "done";
        return (
          <View key={step} style={[styles.stepCard, isOpen && styles.stepCardOpen]}>
            <TouchableOpacity
              style={styles.stepHeader}
              onPress={() => setOpen(isOpen ? null : step)}
              activeOpacity={0.75}
            >
              <View style={[styles.stepIcon, done && styles.stepIconDone]}>
                {done ? <CheckIcon size={14} /> : STEP_ICON[step](isOpen ? colors.accentDark : colors.ink500)}
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.stepMeta}>
                  <Text style={styles.stepIndex}>Step {i + 1}</Text>
                  <StateChip state={state} />
                </View>
                <Text style={styles.stepTitle}>{STEP_INFO[step].title}</Text>
                {!isOpen && !done && <Text style={styles.stepSub}>{STEP_INFO[step].sub}</Text>}
              </View>
              <View style={{ transform: [{ rotate: isOpen ? "90deg" : "0deg" }] }}>
                <ChevronRightIcon size={16} />
              </View>
            </TouchableOpacity>
            {isOpen && <View style={styles.stepBody}>{renderStepBody(step)}</View>}
          </View>
        );
      })}

      {mode === "passenger" && (
        <TouchableOpacity style={styles.driverLink} onPress={() => setMode("driver")} activeOpacity={0.8}>
          <View style={[styles.stepIcon, { backgroundColor: colors.amberTint }]}>
            <CarIcon size={18} color={colors.amberDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepTitle}>Want to offer rides too?</Text>
            <Text style={styles.stepSub}>Add your driving licence and vehicle</Text>
          </View>
          <ChevronRightIcon size={16} />
        </TouchableOpacity>
      )}

      <View style={styles.privacy}>
        <LockIcon size={14} color={colors.ink400} />
        <Text style={styles.privacyText}>
          Your documents are used only for verification and are never shown to other members.
        </Text>
      </View>
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.xl, paddingTop: spacing.sm },
  hero: { borderRadius: radii.xxl, padding: spacing.xl, ...shadow.button, shadowColor: "#00655C" },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  heroBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroKicker: { fontFamily: fonts.bold, fontSize: 11.5, color: "#BFEAE3", letterSpacing: 0.3 },
  heroTitle: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.white, marginTop: 2 },
  heroSub: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: "#D6F0EB", marginTop: spacing.md },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: "rgba(255,255,255,0.22)",
    marginTop: spacing.lg,
    overflow: "hidden",
  },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.white },
  progressText: { fontFamily: fonts.bold, fontSize: 12, color: colors.white, marginTop: spacing.sm },
  successCard: {
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.accentTint2,
    padding: spacing.xl,
    marginTop: spacing.lg,
    ...shadow.card,
  },
  successBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  successTitle: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.ink900, marginTop: spacing.md },
  successText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.ink500, textAlign: "center", marginTop: 4 },
  successButton: {
    alignSelf: "stretch",
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: spacing.lg,
    ...shadow.button,
  },
  successButtonText: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
  reviewCard: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.amberTint,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginTop: spacing.lg,
  },
  reviewTitle: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.amberDark },
  reviewText: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink700, marginTop: 3 },
  stepCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.md,
    ...shadow.card,
  },
  stepCardOpen: { borderColor: colors.accentTint2 },
  stepHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg },
  stepIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.ink100,
    alignItems: "center",
    justifyContent: "center",
  },
  stepIconDone: { backgroundColor: colors.accent },
  stepMeta: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: 2 },
  stepIndex: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.ink400,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  stepTitle: { fontFamily: fonts.extrabold, fontSize: 14.5, color: colors.ink900 },
  stepSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 1 },
  stepBody: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  vehicleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  vehicleIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  vehicleName: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  vehiclePlate: { fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 0.3, color: colors.ink500, marginTop: 2 },
  vehicleRejected: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 3 },
  resendButton: {
    alignSelf: "flex-start",
    marginTop: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: colors.accentTint,
  },
  resendText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  formTop: { marginTop: spacing.sm, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  addVehicle: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderStyle: "dashed",
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: "center",
    marginTop: spacing.sm,
  },
  addVehicleText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  driverLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: "dashed",
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  privacy: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: spacing.xl, paddingHorizontal: spacing.sm },
  privacyText: { flex: 1, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 16, color: colors.ink400 },
});
