import React, { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { pickAndUploadImage } from "../utils/uploadImage";
import { IdCardIcon, ShieldCheckIcon } from "./icons";
import PhotoPickRow from "./PhotoPickRow";

/**
 * A driver's licence, reviewed by an admin. Needed to publish rides — unless
 * the user's KYC was itself done with a driving licence.
 */
export default function DrivingLicenceCard({ bare = false }: { bare?: boolean }) {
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
      Alert.alert("Enter your driving licence number");
      return;
    }
    if (!photo || !photoBack) {
      Alert.alert("Licence photos needed", "Please add photos of both the front and the back of your licence.");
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
      Alert.alert("Could not submit", err?.response?.data?.message ?? err.message);
    } finally {
      setSubmitting(false);
    }
  }

  function photoRow(uri: string | null, uploading: boolean, onPress: () => void, label: string) {
    return (
      <PhotoPickRow
        uri={uri}
        uploading={uploading}
        onPress={onPress}
        label={label}
        hint="All four corners visible, text readable"
        disabled={submitting}
      />
    );
  }

  return (
    <View style={bare ? undefined : styles.card}>
      {status === "verified" && (
        <View style={styles.stateRow}>
          <ShieldCheckIcon size={20} color={colors.accent} />
          <Text style={styles.verifiedText}>
            Driving licence verified{coveredByKyc ? " (through your ID verification)" : ""}
          </Text>
        </View>
      )}

      {status === "pending" && (
        <View style={styles.stateRow}>
          <IdCardIcon size={20} color={colors.amberDark} />
          <Text style={styles.pendingText}>Our team is reviewing your licence. We'll notify you once it's verified.</Text>
        </View>
      )}

      {(status === "unsubmitted" || status === "rejected") && (
        <>
          {status === "rejected" && (
            <Text style={styles.rejectedText}>
              We couldn't verify it: {user?.drivingLicence?.rejectionReason || "the photo was not clear"}. Please send it again.
            </Text>
          )}
          <Text style={styles.helper}>Add your driving licence. Our team verifies it, usually within a few hours.</Text>
          <TextInput
            style={styles.input}
            placeholder="Driving licence number"
            placeholderTextColor={colors.ink300}
            autoCapitalize="characters"
            autoCorrect={false}
            value={number}
            onChangeText={setNumber}
          />
          {photoRow(photo, photoUploading, () => pick(setPhoto, setPhotoUploading), "Front of your licence")}
          {photoRow(
            photoBack,
            photoBackUploading,
            () => pick(setPhotoBack, setPhotoBackUploading),
            "Back of your licence"
          )}
          <TouchableOpacity
            style={styles.button}
            onPress={submit}
            disabled={submitting || photoUploading || photoBackUploading}
          >
            {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Submit licence</Text>}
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
