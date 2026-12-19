import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import {
  BikeIcon,
  CameraIcon,
  CarIcon,
  ChevronRightIcon,
  PlusCircleIcon,
  ShieldCheckIcon,
  StarIcon,
} from "../components/icons";
import { StateChip } from "../components/KycGate";
import { keyboardAwareScroll } from "../components/KeyboardAware";
import VehicleForm, { resendVehicleDocs } from "../components/VehicleForm";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Vehicle } from "../types";
import { pickAndUploadImage } from "../utils/uploadImage";
import { useFreshUser } from "../utils/useFreshUser";
import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";
import { KycMode, STEP_INFO, isComplete, stepStates, stepsFor } from "../utils/verification";

export default function ProfileScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, refreshMe } = useFreshUser();
  const insets = useSafeAreaInsets();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [resendingVehicleId, setResendingVehicleId] = useState<string | null>(null);

  const loadVehicles = useCallback(() => {
    api
      .get("/vehicles")
      .then(({ data }) => setVehicles(data))
      .catch(() => {});
  }, []);
  useRefreshOnFocus(loadVehicles);

  // Drivers (anyone with a vehicle) see the driver steps too.
  const mode: KycMode = vehicles.length > 0 || user?.role === "driver" ? "driver" : "passenger";
  const states = stepStates(mode, user, vehicles);
  const steps = stepsFor(mode);
  const verified = isComplete(stepStates("passenger", user, vehicles));
  const allDone = isComplete(states);

  async function changeProfilePhoto() {
    const url = await pickAndUploadImage(`users/${user?._id}/profile`, setPhotoUploading);
    if (!url) return;
    try {
      await api.put("/users/me", { photo: url });
      await refreshMe();
    } catch (err: any) {
      Alert.alert("Could not save photo", err?.response?.data?.message ?? err.message);
    }
  }

  return (
    <FlatList
      renderScrollComponent={keyboardAwareScroll}
      style={styles.list}
      // Keep the last item ("Add Vehicle") clear of the Android nav bar.
      contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom, spacing.xxl) + spacing.xxxl }]}
      data={vehicles}
      keyExtractor={(v) => v._id}
      ListHeaderComponent={
        <>
          <View style={styles.userRow}>
            <TouchableOpacity onPress={changeProfilePhoto} disabled={photoUploading} style={styles.avatarWrap}>
              {user?.photo ? (
                <Image source={{ uri: user.photo }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{(user?.name ?? "?").charAt(0).toUpperCase()}</Text>
                </View>
              )}
              <View style={styles.avatarCameraBadge}>
                {photoUploading ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <CameraIcon size={13} color={colors.white} />
                )}
              </View>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <View style={styles.nameRow}>
                <Text style={styles.name}>{user?.name}</Text>
                {verified && <ShieldCheckIcon size={16} color={colors.accent} />}
              </View>
              <Text style={styles.phone}>{user?.email || user?.phone}</Text>
              <View style={styles.ratingRow}>
                <StarIcon size={14} />
                <Text style={styles.ratingText}>
                  {user?.ratingCount
                    ? `${user.avgRating?.toFixed(1)} · ${user.ratingCount} review${user.ratingCount > 1 ? "s" : ""}`
                    : "Abhi koi review nahi"}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.sectionLabel}>Verification</Text>
          <TouchableOpacity
            style={styles.kycCard}
            onPress={() => navigation.navigate("Kyc", { mode })}
            activeOpacity={0.85}
          >
            <View style={styles.kycHeader}>
              <View style={[styles.kycBadge, allDone && styles.kycBadgeDone]}>
                <ShieldCheckIcon size={22} color={allDone ? colors.white : colors.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.kycTitle}>{allDone ? "Aap verified ho" : "Apni verification poori karo"}</Text>
                <Text style={styles.kycSub}>
                  {allDone ? "Nikal ko safe rakhne me madad ke liye shukriya." : "Aapki safety, hamari zimmedari"}
                </Text>
              </View>
              <ChevronRightIcon size={17} />
            </View>
            {steps.map((step) => (
              <View key={step} style={styles.kycStepRow}>
                <Text style={styles.kycStepText}>{STEP_INFO[step].title}</Text>
                <StateChip state={states[step] ?? "todo"} />
              </View>
            ))}
          </TouchableOpacity>

          <Text style={styles.sectionLabel}>Meri gaadiyan</Text>
          <Text style={styles.helper}>
            Har gaadi hamari team verify karti hai (RC, insurance aur number plate ke saath selfie). Verify hone ke baad hi
            us gaadi se ride publish kar sakte ho.
          </Text>
        </>
      }
      renderItem={({ item }) => (
        <View style={styles.vehicleCard}>
          {item.photo ? (
            <Image source={{ uri: item.photo }} style={styles.vehicleBadgeImage} />
          ) : (
            <View style={[styles.vehicleBadge, { backgroundColor: item.type === "BIKE" ? colors.amberTint : colors.accentTint }]}>
              {item.type === "BIKE" ? (
                <BikeIcon size={21} color={colors.amberDark} />
              ) : (
                <CarIcon size={21} color={colors.accentDark} />
              )}
            </View>
          )}
          <View style={{ flex: 1 }}>
            <View style={styles.nameRow}>
              <Text style={styles.vehicleName}>
                {item.make} {item.model} {item.color ? `· ${item.color}` : ""}
              </Text>
              {item.verified && <ShieldCheckIcon size={13} color={colors.accent} />}
            </View>
            <View style={styles.vehicleMetaRow}>
              <Text style={styles.plateChip}>{item.plateNo}</Text>
              <Text style={styles.seatText}>{item.seats} seats</Text>
              {!item.verified && item.docsStatus === "pending" && <Text style={styles.pendingText}>In review</Text>}
            </View>
            {item.docsStatus === "rejected" && (
              <Text style={styles.vehicleRejectedText}>Not verified: {item.rejectionReason}</Text>
            )}
            {!item.verified && (item.docsStatus === "rejected" || !item.docsStatus || item.docsStatus === "unsubmitted") && (
              <TouchableOpacity
                style={styles.resendDocsButton}
                onPress={async () => {
                  const sent = await resendVehicleDocs(item, user?._id, (on) => setResendingVehicleId(on ? item._id : null));
                  if (sent) loadVehicles();
                }}
                disabled={resendingVehicleId === item._id}
              >
                {resendingVehicleId === item._id ? (
                  <ActivityIndicator size="small" color={colors.accentDark} />
                ) : (
                  <Text style={styles.resendDocsText}>
                    {item.docsStatus === "rejected" ? "Send documents again" : "Send documents"}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      ListEmptyComponent={<Text style={styles.dim}>No vehicles yet</Text>}
      ListFooterComponent={
        showAdd ? (
          <View style={styles.form}>
            <VehicleForm
              onSaved={() => {
                setShowAdd(false);
                loadVehicles();
              }}
              onCancel={() => setShowAdd(false)}
            />
          </View>
        ) : (
          <TouchableOpacity style={styles.addButton} onPress={() => setShowAdd(true)}>
            <PlusCircleIcon size={18} color={colors.ink700} />
            <Text style={styles.addButtonText}>Gaadi jodo</Text>
          </TouchableOpacity>
        )
      }
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.bg },
  container: { padding: spacing.xl, paddingTop: spacing.xxl },
  userRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  avatarWrap: { position: "relative" },
  avatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarImage: { width: 62, height: 62, borderRadius: 31, backgroundColor: colors.ink100 },
  avatarCameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.ink700,
    borderWidth: 2,
    borderColor: colors.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontFamily: fonts.extrabold, fontSize: 22, color: colors.white },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  name: { fontFamily: fonts.extrabold, fontSize: 19, color: colors.ink900 },
  phone: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink500, marginTop: 2 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  ratingText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink900 },
  sectionLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginTop: spacing.xxl,
    marginBottom: spacing.sm,
  },
  kycCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    ...shadow.card,
  },
  kycHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.sm },
  kycBadge: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
  },
  kycBadgeDone: { backgroundColor: colors.accent },
  kycTitle: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.ink900 },
  kycSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  kycStepRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  kycStepText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  helper: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 17, color: colors.ink500, marginBottom: spacing.md },
  vehicleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  vehicleBadge: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  vehicleBadgeImage: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.ink100 },
  vehicleName: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  vehicleMetaRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 4, flexWrap: "wrap" },
  plateChip: {
    fontFamily: fonts.extrabold,
    fontSize: 10.5,
    letterSpacing: 0.3,
    color: colors.ink700,
    backgroundColor: colors.ink100,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  seatText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500 },
  pendingText: { fontFamily: fonts.semibold, fontSize: 11, color: colors.amberDark },
  vehicleRejectedText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 4 },
  resendDocsButton: {
    alignSelf: "flex-start",
    marginTop: spacing.sm,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: colors.accentTint,
  },
  resendDocsText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  dim: { fontFamily: fonts.semibold, color: colors.ink500, fontSize: 13 },
  form: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderStyle: "dashed",
    borderRadius: radii.md,
    paddingVertical: 14,
  },
  addButtonText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink700 },
});
