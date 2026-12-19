import React, { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { colors, fonts, radii, spacing } from "../theme";
import { Vehicle, VehicleType } from "../types";
import { captureAndUploadSelfie, pickAndUploadImage } from "../utils/uploadImage";
import { BikeIcon, CarIcon } from "./icons";
import PhotoPickRow from "./PhotoPickRow";

const PLATE_SELFIE_HINT = "Stand next to your vehicle so your face and the number plate are both clear";

// Asks before opening the camera, so the driver knows what to frame.
function confirmPlateSelfie(title: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(title, `${PLATE_SELFIE_HINT}.`, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Open camera", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/**
 * Sends the documents again for a rejected vehicle (or one added before they
 * were required): RC, insurance, then a selfie with the number plate.
 * Returns true once they are submitted.
 */
export async function resendVehicleDocs(
  vehicle: Vehicle,
  userId: string | undefined,
  setBusy: (on: boolean) => void
): Promise<boolean> {
  const rc = await pickAndUploadImage(`vehicles/${userId}/docs`, setBusy, "Step 1 of 3: RC photo");
  if (!rc) return false;
  const insurance = await pickAndUploadImage(`vehicles/${userId}/docs`, setBusy, "Step 2 of 3: Insurance photo");
  if (!insurance) return false;
  if (!(await confirmPlateSelfie("Step 3 of 3: Selfie with number plate"))) return false;
  const plateSelfie = await captureAndUploadSelfie(`vehicles/${userId}/plate-selfie`, setBusy);
  if (!plateSelfie) return false;
  try {
    setBusy(true);
    await api.put(`/vehicles/${vehicle._id}/documents`, { rcPhoto: rc, insurancePhoto: insurance, plateSelfie });
    Alert.alert("Documents submitted", "Our team will review them shortly. We'll notify you once your vehicle is verified.");
    return true;
  } catch (err: any) {
    Alert.alert("Could not submit", err?.response?.data?.message ?? err.message);
    return false;
  } finally {
    setBusy(false);
  }
}

type Props = { onSaved: () => void; onCancel?: () => void };

// Adds a vehicle with the documents our team verifies: RC, insurance and a
// live selfie of the driver with the vehicle's number plate.
export default function VehicleForm({ onSaved, onCancel }: Props) {
  const { user } = useAuth();
  const [type, setType] = useState<VehicleType>("CAR");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [plateNo, setPlateNo] = useState("");
  const [seats, setSeats] = useState("4");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [rcPhoto, setRcPhoto] = useState<string | null>(null);
  const [rcUploading, setRcUploading] = useState(false);
  const [insurancePhoto, setInsurancePhoto] = useState<string | null>(null);
  const [insuranceUploading, setInsuranceUploading] = useState(false);
  const [plateSelfie, setPlateSelfie] = useState<string | null>(null);
  const [plateSelfieUploading, setPlateSelfieUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const uploading = photoUploading || rcUploading || insuranceUploading || plateSelfieUploading;
  const busy = saving || uploading;

  async function pick(path: string, setter: (url: string) => void, setBusy: (on: boolean) => void, title: string) {
    const url = await pickAndUploadImage(path, setBusy, title);
    if (url) setter(url);
  }

  async function takePlateSelfie() {
    const url = await captureAndUploadSelfie(`vehicles/${user?._id}/plate-selfie`, setPlateSelfieUploading);
    if (url) setPlateSelfie(url);
  }

  async function save() {
    const seatCount = Number(seats);
    if (!make.trim() || !model.trim() || !plateNo.trim()) {
      return Alert.alert("Gaadi ki details bharo", "Company, model aur number plate bharna zaroori hai.");
    }
    if (!Number.isInteger(seatCount) || seatCount < 1) {
      return Alert.alert("Seats", "Enter how many passengers you can take (not counting yourself).");
    }
    if (!rcPhoto || !insurancePhoto) {
      return Alert.alert("Documents needed", "Please add photos of the RC and the insurance.");
    }
    if (!plateSelfie) {
      return Alert.alert("Selfie with number plate", `${PLATE_SELFIE_HINT}.`);
    }
    setSaving(true);
    try {
      await api.post("/vehicles", {
        type,
        make: make.trim(),
        model: model.trim(),
        color: color.trim(),
        plateNo: plateNo.replace(/\s/g, ""),
        seats: seatCount,
        photo: photo ?? undefined,
        rcPhoto,
        insurancePhoto,
        plateSelfie,
      });
      onSaved();
    } catch (err: any) {
      Alert.alert("Could not save vehicle", err?.response?.data?.message ?? err.message);
    } finally {
      setSaving(false);
    }
  }

  const docsPath = `vehicles/${user?._id}/docs`;

  return (
    <View>
      <View style={styles.chipRow}>
        {(["CAR", "BIKE"] as VehicleType[]).map((t) => {
          const active = type === t;
          return (
            <TouchableOpacity key={t} style={[styles.chip, active && styles.chipActive]} onPress={() => setType(t)}>
              {t === "CAR" ? (
                <CarIcon size={16} color={active ? colors.white : colors.accent} />
              ) : (
                <BikeIcon size={16} color={active ? colors.white : colors.accent} />
              )}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{t === "CAR" ? "Car" : "Bike"}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.inputRow}>
        <View style={styles.half}>
          <Text style={styles.inputLabel}>Make</Text>
          <TextInput style={styles.input} placeholder="Maruti" placeholderTextColor={colors.ink300} value={make} onChangeText={setMake} />
        </View>
        <View style={styles.half}>
          <Text style={styles.inputLabel}>Model</Text>
          <TextInput style={styles.input} placeholder="Swift" placeholderTextColor={colors.ink300} value={model} onChangeText={setModel} />
        </View>
      </View>
      <View style={styles.inputRow}>
        <View style={styles.half}>
          <Text style={styles.inputLabel}>Colour</Text>
          <TextInput style={styles.input} placeholder="White" placeholderTextColor={colors.ink300} value={color} onChangeText={setColor} />
        </View>
        <View style={styles.half}>
          <Text style={styles.inputLabel}>Passenger seats</Text>
          <TextInput
            style={styles.input}
            placeholder="4"
            placeholderTextColor={colors.ink300}
            keyboardType="number-pad"
            maxLength={2}
            value={seats}
            onChangeText={setSeats}
          />
        </View>
      </View>
      <Text style={styles.inputLabel}>Number plate</Text>
      <TextInput
        style={styles.input}
        placeholder="UP14AB1234"
        placeholderTextColor={colors.ink300}
        autoCapitalize="characters"
        autoCorrect={false}
        value={plateNo}
        onChangeText={setPlateNo}
      />

      <Text style={styles.fieldLabel}>Documents</Text>
      <PhotoPickRow
        uri={rcPhoto}
        uploading={rcUploading}
        onPress={() => pick(docsPath, setRcPhoto, setRcUploading, "RC photo")}
        label="RC (Registration Certificate)"
        hint="Clear photo, number readable"
        disabled={busy}
      />
      <PhotoPickRow
        uri={insurancePhoto}
        uploading={insuranceUploading}
        onPress={() => pick(docsPath, setInsurancePhoto, setInsuranceUploading, "Insurance photo")}
        label="Insurance"
        hint="Valid policy, expiry date visible"
        disabled={busy}
      />
      <PhotoPickRow
        uri={plateSelfie}
        uploading={plateSelfieUploading}
        onPress={takePlateSelfie}
        label="Selfie with number plate"
        hint={PLATE_SELFIE_HINT}
        disabled={busy}
      />
      <PhotoPickRow
        uri={photo}
        uploading={photoUploading}
        onPress={() => pick(`vehicles/${user?._id}`, setPhoto, setPhotoUploading, "Vehicle photo")}
        label="Vehicle photo (optional)"
        hint="Shown to passengers so they can spot you"
        disabled={busy}
      />

      <TouchableOpacity style={[styles.button, busy && styles.buttonDisabled]} onPress={save} disabled={busy}>
        {saving ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Save & submit for verification</Text>}
      </TouchableOpacity>
      {onCancel && (
        <TouchableOpacity onPress={onCancel} disabled={saving} hitSlop={8}>
          <Text style={styles.cancel}>Cancel</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 16,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  chipTextActive: { color: colors.white },
  inputRow: { flexDirection: "row", gap: spacing.sm },
  half: { flex: 1 },
  inputLabel: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.ink500, marginBottom: 5, marginLeft: 2 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    marginBottom: spacing.sm,
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.ink900,
    backgroundColor: colors.surface,
  },
  fieldLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: spacing.sm,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
  cancel: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink500, textAlign: "center", marginTop: spacing.md },
});
