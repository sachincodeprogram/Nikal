import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { colors, fonts, radii, spacing } from "../theme";
import { KycDocType } from "../types";
import { captureAndUploadSelfie, pickAndUploadImage } from "../utils/uploadImage";
import { ClockIcon, ShieldCheckIcon } from "./icons";
import PhotoPickRow from "./PhotoPickRow";

// UIDAI's own site, where anyone can download a masked e-Aadhaar.
const MASKED_AADHAAR_URL = "https://myaadhaar.uidai.gov.in/";

const DOC_TYPES: { key: KycDocType; label: string }[] = [
  { key: "aadhaar", label: "Aadhaar" },
  { key: "driving_license", label: "Driving Licence" },
  { key: "passport", label: "Passport" },
  { key: "voter_id", label: "Voter ID" },
];

type Method = "upload" | "instant";

/**
 * KYC step 2: a government ID (front/back) and a live selfie holding that ID,
 * reviewed by our team. When the server offers it, a driving licence can be
 * verified instantly instead (licence record + face match).
 */
export default function IdentityVerifyCard() {
  const { user, refreshMe } = useAuth();
  const status = user?.kyc?.status ?? "unsubmitted";
  // Instant (Cashfree) verification shows only when the server has keys.
  const [instantKyc, setInstantKyc] = useState(false);
  const [method, setMethod] = useState<Method>("upload");

  const [docType, setDocType] = useState<KycDocType>("aadhaar");
  const [docNumber, setDocNumber] = useState("");
  const [docPhoto, setDocPhoto] = useState<string | null>(null);
  const [docPhotoUploading, setDocPhotoUploading] = useState(false);
  const [docPhotoBack, setDocPhotoBack] = useState<string | null>(null);
  const [docPhotoBackUploading, setDocPhotoBackUploading] = useState(false);
  const [idSelfie, setIdSelfie] = useState<string | null>(null);
  const [idSelfieUploading, setIdSelfieUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [dlNumber, setDlNumber] = useState("");
  const [dlDob, setDlDob] = useState("");
  const [faceSelfie, setFaceSelfie] = useState<string | null>(null);
  const [faceSelfieUploading, setFaceSelfieUploading] = useState(false);
  const [dlVerifying, setDlVerifying] = useState(false);

  useEffect(() => {
    api
      .get("/users/kyc/options")
      .then(({ data }) => setInstantKyc(!!data.instantKyc))
      .catch(() => setInstantKyc(false));
  }, []);

  const busy =
    submitting || dlVerifying || docPhotoUploading || docPhotoBackUploading || idSelfieUploading || faceSelfieUploading;
  const needsBack = docType !== "passport";
  const kycPath = `users/${user?._id}/kyc`;

  async function pickDoc(setter: (url: string) => void, setUploading: (on: boolean) => void, title: string) {
    const url = await pickAndUploadImage(kycPath, setUploading, title);
    if (url) setter(url);
  }

  async function submitUpload() {
    const number = docNumber.replace(/\s/g, "");
    if (!number) return Alert.alert("ID number needed", "Please enter the number printed on your ID.");
    // Same rule as the server, checked before anything is sent.
    if (docType === "aadhaar" && !/^\d{12}$/.test(number)) {
      return Alert.alert("Check your Aadhaar number", "An Aadhaar number has 12 digits.");
    }
    if (!docPhoto) return Alert.alert("Add the front of your ID", "Please add a clear photo of the front side.");
    if (needsBack && !docPhotoBack) return Alert.alert("Add the back of your ID", "Please add a clear photo of the back side.");
    if (!idSelfie) {
      return Alert.alert("Selfie with your ID", "Please take a selfie holding your ID next to your face.");
    }
    setSubmitting(true);
    try {
      await api.post("/users/me/kyc", {
        docType,
        docNumber: number,
        docPhoto,
        docPhotoBack: needsBack ? docPhotoBack : undefined,
        selfie: idSelfie,
      });
      await refreshMe();
      setDocNumber("");
      setDocPhoto(null);
      setDocPhotoBack(null);
      setIdSelfie(null);
    } catch (err: any) {
      Alert.alert("Could not submit", err?.response?.data?.message ?? err.message);
    } finally {
      setSubmitting(false);
    }
  }

  // Types DD/MM/YYYY with the slashes filled in automatically.
  function onDobChange(text: string) {
    const digits = text.replace(/\D/g, "").slice(0, 8);
    setDlDob([digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("/"));
  }

  async function verifyInstantly() {
    const dob = dlDob.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dlNumber.replace(/[\s-]/g, "").length < 8) return Alert.alert("Enter your driving licence number");
    if (!dob) return Alert.alert("Enter your date of birth", "Use the DD/MM/YYYY format.");
    if (!faceSelfie) return Alert.alert("Take a selfie", "It is matched with the photo on your licence.");
    setDlVerifying(true);
    try {
      await api.post("/users/me/kyc/driving-licence", {
        dlNumber,
        dob: `${dob[3]}-${dob[2]}-${dob[1]}`,
        selfie: faceSelfie,
      });
      await refreshMe();
      Alert.alert("You're verified", "Your identity has been verified with your driving licence.");
    } catch (err: any) {
      Alert.alert("Could not verify", err?.response?.data?.message ?? err.message);
      // A failed face match usually means a poor selfie: ask for a new one.
      setFaceSelfie(null);
    } finally {
      setDlVerifying(false);
    }
  }

  if (status === "verified") {
    return (
      <View style={styles.stateRow}>
        <ShieldCheckIcon size={18} color={colors.accent} />
        <Text style={styles.verifiedText}>Your ID is verified</Text>
      </View>
    );
  }

  if (status === "pending") {
    return (
      <View style={styles.reviewBox}>
        <ClockIcon size={18} color={colors.amberDark} />
        <Text style={styles.reviewText}>
          Thank you! Our team is reviewing your ID — this usually takes a few hours (at most 24). We'll notify you as soon
          as it's done.
        </Text>
      </View>
    );
  }

  return (
    <View>
      {status === "rejected" && (
        <View style={styles.rejectedBox}>
          <Text style={styles.rejectedTitle}>We couldn't verify your last submission</Text>
          <Text style={styles.rejectedText}>
            {user?.kyc?.rejectionReason || "The photos were not clear enough"}. Please try again below.
          </Text>
        </View>
      )}

      {instantKyc && (
        <View style={styles.segment}>
          {(["upload", "instant"] as Method[]).map((m) => {
            const active = method === m;
            return (
              <TouchableOpacity
                key={m}
                style={[styles.segmentItem, active && styles.segmentItemActive]}
                onPress={() => setMethod(m)}
                disabled={busy}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {m === "upload" ? "Upload ID" : "Instant · Driving licence"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {method === "upload" || !instantKyc ? (
        <>
          <Text style={styles.fieldLabel}>Choose your ID</Text>
          <View style={styles.chipRow}>
            {DOC_TYPES.map((d) => {
              const active = docType === d.key;
              return (
                <TouchableOpacity
                  key={d.key}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setDocType(d.key)}
                  disabled={busy}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{d.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            style={styles.input}
            placeholder={docType === "aadhaar" ? "Aadhaar number (12 digits)" : "ID number"}
            placeholderTextColor={colors.ink300}
            keyboardType={docType === "aadhaar" ? "number-pad" : "default"}
            // 12 digits, with room for "1234 5678 9012" spacing.
            maxLength={docType === "aadhaar" ? 14 : 30}
            autoCapitalize="characters"
            autoCorrect={false}
            value={docNumber}
            onChangeText={setDocNumber}
          />
          {docType === "aadhaar" && (
            <View style={styles.hintBox}>
              <Text style={styles.hintText}>
                Tip: use a masked Aadhaar — only the last 4 digits are visible. We store only the last 4 digits.
              </Text>
              <TouchableOpacity onPress={() => Linking.openURL(MASKED_AADHAAR_URL)} hitSlop={6}>
                <Text style={styles.hintLink}>Download masked Aadhaar from UIDAI →</Text>
              </TouchableOpacity>
            </View>
          )}

          <PhotoPickRow
            uri={docPhoto}
            uploading={docPhotoUploading}
            onPress={() => pickDoc(setDocPhoto, setDocPhotoUploading, "Front of your ID")}
            label="Front of your ID"
            hint="All four corners visible, text readable"
            disabled={busy}
          />
          {needsBack && (
            <PhotoPickRow
              uri={docPhotoBack}
              uploading={docPhotoBackUploading}
              onPress={() => pickDoc(setDocPhotoBack, setDocPhotoBackUploading, "Back of your ID")}
              label="Back of your ID"
              hint="All four corners visible, text readable"
              disabled={busy}
            />
          )}
          <PhotoPickRow
            uri={idSelfie}
            uploading={idSelfieUploading}
            onPress={async () => {
              const url = await captureAndUploadSelfie(`${kycPath}/selfie`, setIdSelfieUploading);
              if (url) setIdSelfie(url);
            }}
            label="Selfie holding your ID"
            hint="Hold the ID next to your face, in good light"
            disabled={busy}
          />

          <TouchableOpacity style={[styles.button, busy && styles.buttonDisabled]} onPress={submitUpload} disabled={busy}>
            {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Submit for verification</Text>}
          </TouchableOpacity>
          <Text style={styles.footnote}>Reviewed by our team, usually within a few hours.</Text>
        </>
      ) : (
        <>
          <Text style={styles.helper}>Verified in seconds using your driving licence record and a live selfie.</Text>
          <TextInput
            style={styles.input}
            placeholder="Driving licence number (e.g. UP1420190012345)"
            placeholderTextColor={colors.ink300}
            autoCapitalize="characters"
            autoCorrect={false}
            value={dlNumber}
            onChangeText={setDlNumber}
          />
          <TextInput
            style={styles.input}
            placeholder="Date of birth (DD/MM/YYYY)"
            placeholderTextColor={colors.ink300}
            keyboardType="number-pad"
            maxLength={10}
            value={dlDob}
            onChangeText={onDobChange}
          />
          <PhotoPickRow
            uri={faceSelfie}
            uploading={faceSelfieUploading}
            onPress={async () => {
              const url = await captureAndUploadSelfie(`${kycPath}/selfie`, setFaceSelfieUploading);
              if (url) setFaceSelfie(url);
            }}
            label="Live selfie"
            hint="Only your face in the frame, in good light"
            disabled={busy}
          />
          <TouchableOpacity style={[styles.button, busy && styles.buttonDisabled]} onPress={verifyInstantly} disabled={busy}>
            {dlVerifying ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Verify instantly</Text>}
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  stateRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  verifiedText: { flex: 1, fontFamily: fonts.bold, fontSize: 13.5, color: colors.accentDark },
  reviewBox: {
    flexDirection: "row",
    gap: spacing.sm,
    backgroundColor: colors.amberTint,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  reviewText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink700 },
  rejectedBox: { backgroundColor: colors.dangerTint, borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.md },
  rejectedTitle: { fontFamily: fonts.bold, fontSize: 13, color: colors.dangerDark },
  rejectedText: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink700, marginTop: 2 },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.ink100,
    borderRadius: radii.md,
    padding: 3,
    marginBottom: spacing.lg,
  },
  segmentItem: { flex: 1, paddingVertical: 9, borderRadius: 11, alignItems: "center" },
  segmentItemActive: { backgroundColor: colors.surface },
  segmentText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink500 },
  segmentTextActive: { color: colors.ink900 },
  fieldLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
  },
  helper: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink500, marginBottom: spacing.md },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink700 },
  chipTextActive: { color: colors.white },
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
    backgroundColor: colors.surface,
  },
  hintBox: { backgroundColor: colors.amberTint, borderRadius: radii.md, padding: spacing.md, marginBottom: spacing.md, gap: 6 },
  hintText: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 17, color: colors.ink700 },
  hintLink: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    marginTop: spacing.sm,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
  footnote: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink400, textAlign: "center", marginTop: spacing.sm },
});
