import React, { useState } from "react";
import { ActivityIndicator, Alert, Image, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { pickAndUploadImage } from "../utils/uploadImage";
import { CameraIcon, IdCardIcon, ShieldCheckIcon } from "./icons";

/**
 * A driver's licence, reviewed by an admin. Needed to publish rides — unless
 * the user's KYC was itself done with a driving licence.
 */
export default function DrivingLicenceCard() {
  const { user, refreshMe } = useAuth();
  const [number, setNumber] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoBack, setPhotoBack] = useState<string | null>(null);
  const [photoBackUploading, setPhotoBackUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const coveredByKyc = user?.kyc?.status === "verified" && user?.kyc?.docType === "driving_license";
  const status = coveredByKyc ? "verified" : user?.drivingLicence?.status ?? "unsubmitted";

  async function pick(setter: (url: string) => void, setUploading: (on: boolean) => void) {
    const url = await pickAndUploadImage(`users/${user?._id}/driving-licence`, setUploading);
    if (url) setter(url);
  }

  async function submit() {
    if (number.replace(/[\s-]/g, "").length < 8) {
      Alert.alert("Driving licence number daalo");
      return;
    }
    if (!photo || !photoBack) {
      Alert.alert("Licence ke aage aur peeche dono ki photo lagao");
      return;
    }
    setSubmitting(true);
    try {
      await api.post("/users/me/driving-licence", { number, photo, photoBack });
      await refreshMe();
      setNumber("");
      setPhoto(null);
      setPhotoBack(null);
    } catch (err: any) {
      Alert.alert("Submit nahi hua", err?.response?.data?.message ?? err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function photoRow(uri: string | null, uploading: boolean, onPress: () => void, label: string) {
    return (
      <TouchableOpacity style={styles.photoRow} onPress={onPress} disabled={uploading || submitting}>
        {uri ? (
          <Image source={{ uri }} style={styles.thumb} />
        ) : (
          <View style={[styles.thumb, styles.thumbPlaceholder]}>
            {uploading ? <ActivityIndicator color={colors.accent} /> : <CameraIcon size={18} color={colors.ink500} />}
          </View>
        )}
        <Text style={styles.photoText}>{label}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <View style={styles.card}>
      {status === "verified" && (
        <View style={styles.stateRow}>
          <ShieldCheckIcon size={20} color={colors.accent} />
          <Text style={styles.verifiedText}>
            Driving licence verified{coveredByKyc ? " (KYC se)" : ""}.
          </Text>
        </View>
      )}

      {status === "pending" && (
        <View style={styles.stateRow}>
          <IdCardIcon size={20} color={colors.amberDark} />
          <Text style={styles.pendingText}>Licence review me hai — verify hote hi notification aayega.</Text>
        </View>
      )}

      {(status === "unsubmitted" || status === "rejected") && (
        <>
          {status === "rejected" && (
            <Text style={styles.rejectedText}>
              Reject ho gaya tha: {user?.drivingLicence?.rejectionReason || "Photo saaf nahi thi"}. Dobara bhejo.
            </Text>
          )}
          <Text style={styles.helper}>Ride publish karni hai? Apna driving licence lagao — admin verify karega.</Text>
          <TextInput
            style={styles.input}
            placeholder="Driving licence number"
            placeholderTextColor={colors.ink300}
            autoCapitalize="characters"
            autoCorrect={false}
            value={number}
            onChangeText={setNumber}
          />
          {photoRow(photo, photoUploading, () => pick(setPhoto, setPhotoUploading), photo ? "Aage ki photo badlo" : "Licence ke aage ki photo")}
          {photoRow(
            photoBack,
            photoBackUploading,
            () => pick(setPhotoBack, setPhotoBackUploading),
            photoBack ? "Peeche ki photo badlo" : "Licence ke peeche ki photo"
          )}
          <TouchableOpacity
            style={styles.button}
            onPress={submit}
            disabled={submitting || photoUploading || photoBackUploading}
          >
            {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Licence bhejo</Text>}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    ...shadow.card,
  },
  stateRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  verifiedText: { flex: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.accentDark },
  pendingText: { flex: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.amberDark },
  rejectedText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.dangerDark, marginBottom: spacing.md },
  helper: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginBottom: spacing.md },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    marginBottom: spacing.md,
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.ink900,
  },
  photoRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md },
  thumb: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.ink100 },
  thumbPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: colors.border,
    borderStyle: "dashed",
  },
  photoText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    ...shadow.button,
  },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
});
