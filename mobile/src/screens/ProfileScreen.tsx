import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import {
  BikeIcon,
  CameraIcon,
  CarIcon,
  IdCardIcon,
  PlusCircleIcon,
  ShieldCheckIcon,
  StarIcon,
} from "../components/icons";
import DrivingLicenceCard from "../components/DrivingLicenceCard";
import PhoneVerifyCard from "../components/PhoneVerifyCard";
import { missingKycSteps } from "../utils/verification";
import { useFreshUser } from "../utils/useFreshUser";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { KycDocType, Vehicle, VehicleType } from "../types";
import { captureAndUploadSelfie, pickAndUploadImage } from "../utils/uploadImage";
import { keyboardAwareScroll } from "../components/KeyboardAware";

// UIDAI's own site, where anyone can download a masked e-Aadhaar.
const MASKED_AADHAAR_URL = "https://myaadhaar.uidai.gov.in/";

const DOC_TYPES:{ key: KycDocType; label: string }[] = [
  { key: "aadhaar", label: "Aadhaar" },
  { key: "driving_license", label: "Driving Licence" },
  { key: "passport", label: "Passport" },
  { key: "voter_id", label: "Voter ID" },
];

export default function ProfileScreen() {
  const { user, refreshMe } = useFreshUser();
  const insets = useSafeAreaInsets();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);

  const [type, setType] = useState<VehicleType>("CAR");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [plateNo, setPlateNo] = useState("");
  const [seats, setSeats] = useState("4");
  const [vehiclePhoto, setVehiclePhoto] = useState<string | null>(null);
  const [vehiclePhotoUploading, setVehiclePhotoUploading] = useState(false);
  const [rcPhoto, setRcPhoto] = useState<string | null>(null);
  const [rcPhotoUploading, setRcPhotoUploading] = useState(false);
  const [insurancePhoto, setInsurancePhoto] = useState<string | null>(null);
  const [insurancePhotoUploading, setInsurancePhotoUploading] = useState(false);
  const [resendingVehicleId, setResendingVehicleId] = useState<string | null>(null);

  const [docType, setDocType] = useState<KycDocType>("aadhaar");
  const [docNumber, setDocNumber] = useState("");
  const [docPhoto, setDocPhoto] = useState<string | null>(null);
  const [docPhotoUploading, setDocPhotoUploading] = useState(false);
  const [docPhotoBack, setDocPhotoBack] = useState<string | null>(null);
  const [docPhotoBackUploading, setDocPhotoBackUploading] = useState(false);
  const [kycSubmitting, setKycSubmitting] = useState(false);
  // Instant (Cashfree) verification shows only when the server has keys.
  const [instantKyc, setInstantKyc] = useState(false);

  const [dlNumber, setDlNumber] = useState("");
  const [dlDob, setDlDob] = useState("");
  const [selfie, setSelfie] = useState<string | null>(null);
  const [selfieUploading, setSelfieUploading] = useState(false);
  const [dlVerifying, setDlVerifying] = useState(false);

  function loadVehicles() {
    api.get("/vehicles").then(({ data }) => setVehicles(data));
  }

  useEffect(loadVehicles, []);
  useEffect(() => {
    api
      .get("/users/kyc/options")
      .then(({ data }) => setInstantKyc(!!data.instantKyc))
      .catch(() => setInstantKyc(false));
  }, []);

  async function changeProfilePhoto() {
    const url = await pickAndUploadImage(`users/${user?._id}/profile`, setPhotoUploading);
    if (!url) return;
    try {
      await api.put("/users/me", { photo: url });
      await refreshMe();
    } catch (err: any) {
      Alert.alert("Photo save nahi hui", err?.response?.data?.message ?? err.message);
    }
  }

  async function addVehicle() {
    if (!make.trim() || !model.trim() || !plateNo.trim()) {
      Alert.alert("Make, model aur plate number bharo");
      return;
    }
    if (!rcPhoto || !insurancePhoto) {
      Alert.alert("Documents lagao", "Gaadi ki RC aur insurance dono ki photo lagao — admin inhe verify karega.");
      return;
    }
    try {
      await api.post("/vehicles", {
        type,
        make,
        model,
        color,
        plateNo,
        seats: Number(seats),
        photo: vehiclePhoto ?? undefined,
        rcPhoto,
        insurancePhoto,
      });
      setShowAdd(false);
      setMake("");
      setModel("");
      setColor("");
      setPlateNo("");
      setVehiclePhoto(null);
      setRcPhoto(null);
      setInsurancePhoto(null);
      loadVehicles();
    } catch (err: any) {
      Alert.alert("Failed", err?.response?.data?.message ?? err.message);
    }
  }

  function openAddVehicle() {
    if (user?.kyc?.status !== "verified") {
      Alert.alert(
        "KYC bhi kar lo",
        "Vehicle verified tab dikhegi jab tumhari KYC bhi verify ho jaye. Upar 'Identity Verification (KYC)' section me kar sakte ho — abhi vehicle add karna continue kar sakte ho.",
        [{ text: "OK, continue" }]
      );
    }
    setShowAdd(true);
  }

  async function pickDocPhoto() {
    const url = await pickAndUploadImage(`users/${user?._id}/kyc`, setDocPhotoUploading);
    if (url) setDocPhoto(url);
  }

  async function pickDocPhotoBack() {
    const url = await pickAndUploadImage(`users/${user?._id}/kyc`, setDocPhotoBackUploading);
    if (url) setDocPhotoBack(url);
  }

  async function pickVehiclePhoto() {
    const url = await pickAndUploadImage(`vehicles/${user?._id}`, setVehiclePhotoUploading);
    if (url) setVehiclePhoto(url);
  }

  async function pickRcPhoto() {
    const url = await pickAndUploadImage(`vehicles/${user?._id}/docs`, setRcPhotoUploading);
    if (url) setRcPhoto(url);
  }

  async function pickInsurancePhoto() {
    const url = await pickAndUploadImage(`vehicles/${user?._id}/docs`, setInsurancePhotoUploading);
    if (url) setInsurancePhoto(url);
  }

  // For a rejected vehicle (or one added before documents were required):
  // pick the RC, then the insurance, then send both.
  async function resendVehicleDocs(vehicle: Vehicle) {
    const uploading = (on: boolean) => setResendingVehicleId(on ? vehicle._id : null);
    const rc = await pickAndUploadImage(`vehicles/${user?._id}/docs`, uploading, "Step 1/2: RC ki photo");
    if (!rc) return;
    const insurance = await pickAndUploadImage(`vehicles/${user?._id}/docs`, uploading, "Step 2/2: Insurance ki photo");
    if (!insurance) return;
    try {
      setResendingVehicleId(vehicle._id);
      await api.put(`/vehicles/${vehicle._id}/documents`, { rcPhoto: rc, insurancePhoto: insurance });
      loadVehicles();
      Alert.alert("Bhej diya", "Admin documents check karke verify karega.");
    } catch (err: any) {
      Alert.alert("Nahi bheja gaya", err?.response?.data?.message ?? err.message);
    } finally {
      setResendingVehicleId(null);
    }
  }

  async function submitKyc() {
    if (!docNumber.trim()) {
      Alert.alert("Document number daalo");
      return;
    }
    // Same rule as the server, checked before the photos are uploaded.
    if (docType === "aadhaar" && !/^\d{12}$/.test(docNumber.replace(/\s/g, ""))) {
      Alert.alert("Aadhaar number 12 digit ka hona chahiye");
      return;
    }
    if (!docPhoto) {
      Alert.alert("Document ke aage ki photo lagao");
      return;
    }
    if (docType !== "passport" && !docPhotoBack) {
      Alert.alert("Document ke peeche ki photo lagao");
      return;
    }
    if (!selfie) {
      Alert.alert("Selfie lo", "Admin selfie ko document ki photo se milayega.");
      return;
    }
    setKycSubmitting(true);
    try {
      await api.post("/users/me/kyc", {
        docType,
        docNumber: docNumber.trim(),
        docPhoto,
        docPhotoBack: docPhotoBack ?? undefined,
        selfie,
      });
      await refreshMe();
      setDocNumber("");
      setDocPhoto(null);
      setDocPhotoBack(null);
    } catch (err: any) {
      Alert.alert("Submit nahi hua", err?.response?.data?.message ?? err.message);
    } finally {
      setKycSubmitting(false);
    }
  }

  // Types DD/MM/YYYY with the slashes filled in automatically.
  function onDobChange(text: string) {
    const digits = text.replace(/\D/g, "").slice(0, 8);
    const parts = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean);
    setDlDob(parts.join("/"));
  }

  async function takeSelfie() {
    const url = await captureAndUploadSelfie(`users/${user?._id}/kyc/selfie`, setSelfieUploading);
    if (url) setSelfie(url);
  }

  async function verifyDrivingLicence() {
    const dob = dlDob.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (dlNumber.replace(/[\s-]/g, "").length < 8) {
      Alert.alert("Driving licence number daalo");
      return;
    }
    if (!dob) {
      Alert.alert("Date of birth DD/MM/YYYY me daalo");
      return;
    }
    if (!selfie) {
      Alert.alert("Selfie lo", "Selfie licence ki photo se match ki jayegi.");
      return;
    }
    setDlVerifying(true);
    try {
      await api.post("/users/me/kyc/driving-licence", {
        dlNumber,
        dob: `${dob[3]}-${dob[2]}-${dob[1]}`,
        selfie,
      });
      await refreshMe();
      Alert.alert("Verified!", "Driving licence se tumhari identity verify ho gayi.");
    } catch (err: any) {
      Alert.alert("Verify nahi hua", err?.response?.data?.message ?? err.message);
      // A failed face match usually means a bad selfie — make them retake it.
      setSelfie(null);
    } finally {
      setDlVerifying(false);
    }
  }

  const kycStatus = user?.kyc?.status ?? "unsubmitted";
  const kycMissing = missingKycSteps(user);

  function photoRow(uri: string | null, uploading: boolean, onPress: () => void, label: string, disabled = false) {
    return (
      <TouchableOpacity style={styles.photoPickRow} onPress={onPress} disabled={uploading || disabled}>
        {uri ? (
          <Image source={{ uri }} style={styles.photoPickThumb} />
        ) : (
          <View style={[styles.photoPickThumb, styles.photoPickPlaceholder]}>
            {uploading ? <ActivityIndicator color={colors.accent} /> : <CameraIcon size={18} color={colors.ink500} />}
          </View>
        )}
        <Text style={styles.photoPickText}>{label}</Text>
      </TouchableOpacity>
    );
  }

  return (
    <>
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
                {kycMissing.length === 0 && <ShieldCheckIcon size={16} color={colors.accent} />}
              </View>
              <Text style={styles.phone}>{user?.email || user?.phone}</Text>
              <View style={styles.ratingRow}>
                <StarIcon size={14} />
                <Text style={styles.ratingText}>
                  {user?.avgRating?.toFixed(1) ?? "0.0"} · {user?.ratingCount ?? 0} reviews
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.sectionLabel}>KYC Verification</Text>
          <View style={styles.kycCard}>
            {kycMissing.length === 0 ? (
              <View style={[styles.kycStateRow, styles.kycSummary]}>
                <ShieldCheckIcon size={20} color={colors.accent} />
                <Text style={styles.kycVerifiedText}>KYC complete. You can book and publish rides.</Text>
              </View>
            ) : (
              <View style={styles.kycSummary}>
                <Text style={styles.kycSummaryTitle}>KYC incomplete · {2 - kycMissing.length} of 2 steps done</Text>
                <Text style={styles.kycHelper}>
                  Complete both steps below to book a ride as a passenger or publish a ride as a driver.
                </Text>
              </View>
            )}

            <Text style={styles.kycStepTitle}>Step 1 · Mobile number (OTP)</Text>
            <PhoneVerifyCard />

            <View style={styles.kycStepDivider} />
            <Text style={styles.kycStepTitle}>Step 2 · ID verification</Text>
            {kycStatus === "verified" && (
              <View style={styles.kycStateRow}>
                <ShieldCheckIcon size={18} color={colors.accent} />
                <Text style={styles.kycVerifiedText}>ID verified</Text>
              </View>
            )}

            {kycStatus === "pending" && (
              <View style={styles.kycStateRow}>
                <IdCardIcon size={20} color={colors.amberDark} />
                <Text style={styles.kycPendingText}>
                  Submit ho gaya — admin review kar raha hai. Thodi der me verified ho jayega.
                </Text>
              </View>
            )}

            {(kycStatus === "unsubmitted" || kycStatus === "rejected") && (
              <>
                {kycStatus === "rejected" && (
                  <Text style={styles.kycRejectedText}>
                    Reject ho gaya tha: {user?.kyc?.rejectionReason || "Documents clear nahi the"}. Dobara try karo.
                  </Text>
                )}

                <Text style={styles.kycHelper}>
                  Pehle ek selfie lo — achhi roshni me, chehra saaf dikhe. Ye aapke document ki photo se
                  milayi jayegi.
                </Text>
                {photoRow(selfie, selfieUploading, takeSelfie, selfie ? "Selfie dobara lo" : "Selfie lo", dlVerifying || kycSubmitting)}

                {instantKyc && (
                  <>
                    <View style={styles.dividerRow}>
                      <View style={styles.dividerLine} />
                      <Text style={styles.dividerText}>TURANT VERIFY (DRIVING LICENCE)</Text>
                      <View style={styles.dividerLine} />
                    </View>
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
                    <TouchableOpacity
                      style={styles.instantVerifyButton}
                      onPress={verifyDrivingLicence}
                      disabled={dlVerifying || selfieUploading}
                    >
                      {dlVerifying ? (
                        <ActivityIndicator color={colors.white} />
                      ) : (
                        <>
                          <IdCardIcon size={17} color={colors.white} />
                          <Text style={styles.instantVerifyButtonText}>Verify instantly</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </>
                )}

                <View style={styles.dividerRow}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>{instantKyc ? "YA DOCUMENT UPLOAD KARO" : "DOCUMENT UPLOAD KARO"}</Text>
                  <View style={styles.dividerLine} />
                </View>

                <Text style={styles.kycHelper}>
                  Ek government ID lagao — hamari team selfie aur document check karke 24 ghante me verify
                  karegi.
                </Text>
                <View style={styles.chipRow}>
                  {DOC_TYPES.map((d) => {
                    const active = docType === d.key;
                    return (
                      <TouchableOpacity
                        key={d.key}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setDocType(d.key)}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{d.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TextInput
                  style={styles.input}
                  placeholder={docType === "aadhaar" ? "Aadhaar number (12 digit)" : "Document number"}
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
                  <View style={styles.aadhaarHint}>
                    <Text style={styles.aadhaarHintText}>
                      Masked Aadhaar lagao — usme sirf last 4 digit dikhte hain, aapka poora number safe rehta
                      hai. Hum bhi sirf last 4 digit save karte hain.
                    </Text>
                    <TouchableOpacity onPress={() => Linking.openURL(MASKED_AADHAAR_URL)}>
                      <Text style={styles.aadhaarHintLink}>
                        UIDAI se masked Aadhaar download karo →
                      </Text>
                    </TouchableOpacity>
                    <Text style={styles.aadhaarHintSteps}>
                      myAadhaar me login karo → "Download Aadhaar" → "Do you want a masked Aadhaar?" tick karo.
                    </Text>
                  </View>
                )}
                {photoRow(docPhoto, docPhotoUploading, pickDocPhoto, docPhoto ? "Aage ki photo badlo" : "Document ke aage ki photo")}
                {docType !== "passport" &&
                  photoRow(
                    docPhotoBack,
                    docPhotoBackUploading,
                    pickDocPhotoBack,
                    docPhotoBack ? "Peeche ki photo badlo" : "Document ke peeche ki photo"
                  )}
                <TouchableOpacity
                  style={styles.button}
                  onPress={submitKyc}
                  disabled={kycSubmitting || selfieUploading || docPhotoUploading || docPhotoBackUploading}
                >
                  {kycSubmitting ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <Text style={styles.buttonText}>Submit for Verification</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>

          <Text style={styles.sectionLabel}>Driving Licence (drivers ke liye)</Text>
          <DrivingLicenceCard />

          <Text style={styles.sectionLabel}>My Vehicles</Text>
          <Text style={styles.kycHelper}>
            Ride publish karne ke liye KYC, driving licence aur gaadi (RC + insurance) teeno verified hone chahiye.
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
              {!item.verified && item.docsStatus === "pending" && (
                <Text style={styles.pendingText}>Documents review me</Text>
              )}
            </View>
            {item.docsStatus === "rejected" && (
              <Text style={styles.vehicleRejectedText}>Reject: {item.rejectionReason}</Text>
            )}
            {!item.verified && (item.docsStatus === "rejected" || !item.docsStatus || item.docsStatus === "unsubmitted") && (
              <TouchableOpacity
                style={styles.resendDocsButton}
                onPress={() => resendVehicleDocs(item)}
                disabled={resendingVehicleId === item._id}
              >
                {resendingVehicleId === item._id ? (
                  <ActivityIndicator size="small" color={colors.accentDark} />
                ) : (
                  <Text style={styles.resendDocsText}>
                    {item.docsStatus === "rejected" ? "Documents dobara bhejo" : "RC aur insurance bhejo"}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
      ListEmptyComponent={<Text style={styles.dim}>Koi vehicle nahi</Text>}
      ListFooterComponent={
        showAdd ? (
          <View style={styles.form}>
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
            <TextInput style={styles.input} placeholder="Make (e.g. Maruti)" placeholderTextColor={colors.ink300} value={make} onChangeText={setMake} />
            <TextInput style={styles.input} placeholder="Model (e.g. Swift)" placeholderTextColor={colors.ink300} value={model} onChangeText={setModel} />
            <TextInput style={styles.input} placeholder="Color" placeholderTextColor={colors.ink300} value={color} onChangeText={setColor} />
            <TextInput style={styles.input} placeholder="Plate number" placeholderTextColor={colors.ink300} value={plateNo} onChangeText={setPlateNo} />
            <TextInput
              style={styles.input}
              placeholder="Seats (driver ke alawa)"
              placeholderTextColor={colors.ink300}
              keyboardType="number-pad"
              value={seats}
              onChangeText={setSeats}
            />
            <TouchableOpacity style={styles.photoPickRow} onPress={pickVehiclePhoto} disabled={vehiclePhotoUploading}>
              {vehiclePhoto ? (
                <Image source={{ uri: vehiclePhoto }} style={styles.photoPickThumb} />
              ) : (
                <View style={[styles.photoPickThumb, styles.photoPickPlaceholder]}>
                  {vehiclePhotoUploading ? (
                    <ActivityIndicator color={colors.accent} />
                  ) : (
                    <CameraIcon size={18} color={colors.ink500} />
                  )}
                </View>
              )}
              <Text style={styles.photoPickText}>{vehiclePhoto ? "Photo badlo" : "Vehicle ki photo lagao"}</Text>
            </TouchableOpacity>
            <Text style={styles.kycHelper}>Documents (admin verify karega):</Text>
            {photoRow(rcPhoto, rcPhotoUploading, pickRcPhoto, rcPhoto ? "RC ki photo badlo" : "RC (Registration Certificate) ki photo")}
            {photoRow(insurancePhoto, insurancePhotoUploading, pickInsurancePhoto, insurancePhoto ? "Insurance ki photo badlo" : "Insurance ki photo")}
            <TouchableOpacity
              style={styles.button}
              onPress={addVehicle}
              disabled={vehiclePhotoUploading || rcPhotoUploading || insurancePhotoUploading}
            >
              <Text style={styles.buttonText}>Save Vehicle</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.addButton} onPress={openAddVehicle}>
            <PlusCircleIcon size={18} color={colors.ink700} />
            <Text style={styles.addButtonText}>Add Vehicle</Text>
          </TouchableOpacity>
        )
      }
    />
    </>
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
  kycStateRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  kycSummary: { paddingBottom: spacing.md, marginBottom: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  kycSummaryTitle: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.amberDark, marginBottom: 4 },
  kycStepTitle: { fontFamily: fonts.extrabold, fontSize: 13.5, color: colors.ink900, marginBottom: spacing.sm },
  kycStepDivider: { height: 1, backgroundColor: colors.border, marginVertical: spacing.lg },
  kycVerifiedText: { flex: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.accentDark },
  kycPendingText: { flex: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.amberDark },
  kycRejectedText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.dangerDark, marginBottom: spacing.md },
  aadhaarHint: {
    backgroundColor: colors.amberTint,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: 6,
  },
  aadhaarHintText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink700 },
  aadhaarHintLink: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
  aadhaarHintSteps: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink500 },
  kycHelper: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginBottom: spacing.md },
  instantVerifyButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 14,
  },
  instantVerifyButtonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 14 },
  dividerRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginVertical: spacing.lg },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.ink400, letterSpacing: 0.5 },
  photoPickRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md },
  photoPickThumb: { width: 48, height: 48, borderRadius: 12, backgroundColor: colors.ink100 },
  photoPickPlaceholder: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: colors.border,
    borderStyle: "dashed",
  },
  photoPickText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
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
  form: { marginTop: spacing.sm },
  chipRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md, flexWrap: "wrap" },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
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
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    ...shadow.button,
  },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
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
