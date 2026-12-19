import { useFocusEffect } from "@react-navigation/native";
import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { api } from "../api/client";
import PaginationBar from "../components/PaginationBar";
import { colors, fonts, radii, spacing } from "../theme";
import { KycStatus, Paginated, User, Vehicle } from "../types";
import { showDone } from "../utils/adminFeedback";

type Kind = "vehicles" | "licences";
// The list endpoint populates the owner's name and contact.
type VehicleWithOwner = Omit<Vehicle, "userId"> & {
  userId: { _id: string; name: string; phone?: string; email?: string } | null;
};

const KINDS: { key: Kind; label: string }[] = [
  { key: "vehicles", label: "Gaadi (RC + insurance)" },
  { key: "licences", label: "Driving licence" },
];

const STATUSES: { key: KycStatus; label: string }[] = [
  { key: "pending", label: "Pending" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
];

const VEHICLE_REASONS = [
  "RC ya insurance ki photo saaf nahi hai",
  "Insurance expire ho chuka hai",
  "RC par number plate gaadi se match nahi karta",
];
const LICENCE_REASONS = [
  "Licence ki photo saaf nahi hai",
  "Licence expire ho chuka hai",
  "Licence par naam profile ke naam se alag hai",
];

export default function AdminDriverDocsScreen() {
  const [kind, setKind] = useState<Kind>("vehicles");
  const [status, setStatus] = useState<KycStatus>("pending");
  const [page, setPage] = useState(1);
  const [vehicles, setVehicles] = useState<Paginated<VehicleWithOwner> | null>(null);
  const [licences, setLicences] = useState<Paginated<User> | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);

  // Ignores responses from an older request when the admin switches tabs or
  // pages faster than the server answers.
  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const requestId = ++latestRequest.current;
    const isLatest = () => requestId === latestRequest.current;
    setLoading(true);
    const request =
      kind === "vehicles"
        ? api
            .get("/admin/vehicles", { params: { docsStatus: status, page, limit: 20 } })
            .then(({ data }) => isLatest() && setVehicles(data))
        : api
            .get("/admin/driving-licences", { params: { status, page, limit: 20 } })
            .then(({ data }) => isLatest() && setLicences(data));
    request
      .catch((err) => isLatest() && Alert.alert("Load nahi hua", err?.response?.data?.message ?? err.message))
      .finally(() => isLatest() && setLoading(false));
  }, [kind, status, page]);

  useFocusEffect(load);

  async function runAction(request: () => Promise<unknown>, done?: string) {
    try {
      await request();
      if (done) showDone(done);
      load();
    } catch (err: any) {
      Alert.alert("Action fail hua", err?.response?.data?.message ?? err.message);
    }
  }

  function confirm(title: string, onYes: () => Promise<unknown>, done: string) {
    Alert.alert(title, undefined, [
      { text: "Nahi", style: "cancel" },
      { text: "Haan, verify karo", onPress: () => runAction(onYes, done) },
    ]);
  }

  // Android alerts show at most 3 buttons: two reasons, then "more". The first
  // step has no room for Cancel, so back/outside-tap dismisses it.
  function chooseReason(reasons: string[], onPick: (reason: string) => Promise<unknown>) {
    const pick = (r: string) => runAction(() => onPick(r), "Reject ho gaya. User ko wajah bata di gayi");
    Alert.alert(
      "Reject ka reason chuno",
      "Cancel karne ke liye bahar tap karo",
      [
        { text: reasons[0], onPress: () => pick(reasons[0]) },
        { text: reasons[1], onPress: () => pick(reasons[1]) },
        {
          text: "Aur…",
          onPress: () =>
            Alert.alert("Reject ka reason chuno", undefined, [
              { text: "Cancel", style: "cancel" },
              { text: reasons[2], onPress: () => pick(reasons[2]) },
              { text: "Fake document", style: "destructive", onPress: () => pick("Document fake ya invalid hai") },
            ]),
        },
      ],
      { cancelable: true }
    );
  }

  function thumbs(items: [string, string | undefined | null][]) {
    return (
      <View style={styles.photoRow}>
        {items.map(([label, uri]) =>
          uri ? (
            <TouchableOpacity key={label} onPress={() => setPreview(uri)} style={styles.photoCell}>
              <Image source={{ uri }} style={styles.thumb} />
              <Text style={styles.photoLabel}>{label}</Text>
            </TouchableOpacity>
          ) : null
        )}
      </View>
    );
  }

  function actions(onVerify: () => void, onReject: () => void) {
    return (
      <View style={styles.actions}>
        {status !== "verified" && (
          <TouchableOpacity style={styles.actionBtn} onPress={onVerify}>
            <Text style={styles.actionText}>Verify</Text>
          </TouchableOpacity>
        )}
        {status !== "rejected" && (
          <TouchableOpacity style={[styles.actionBtn, styles.rejectBtn]} onPress={onReject}>
            <Text style={[styles.actionText, styles.rejectText]}>Reject</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  const data = kind === "vehicles" ? vehicles : licences;

  return (
    <View style={styles.screen}>
      <View style={styles.tabRow}>
        {KINDS.map((k) => (
          <TouchableOpacity
            key={k.key}
            style={[styles.tab, kind === k.key && styles.tabActive]}
            onPress={() => {
              setKind(k.key);
              setVehicles(null);
              setLicences(null);
              setPage(1);
            }}
          >
            <Text style={[styles.tabText, kind === k.key && styles.tabTextActive]}>{k.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.tabRow}>
        {STATUSES.map((s) => (
          <TouchableOpacity
            key={s.key}
            style={[styles.tab, status === s.key && styles.tabActive]}
            onPress={() => {
              setStatus(s.key);
              setVehicles(null);
              setLicences(null);
              setPage(1);
            }}
          >
            <Text style={[styles.tabText, status === s.key && styles.tabTextActive]}>{s.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading && !data ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xxl }} />
      ) : kind === "vehicles" ? (
        <FlatList
          data={vehicles?.items ?? []}
          keyExtractor={(v) => v._id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {status === "pending" ? "Sab ho gaya! Koi document check karna baaki nahi." : "Kuch nahi mila"}
            </Text>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.title}>
                {item.make} {item.model} · {item.plateNo}
              </Text>
              <Text style={styles.sub}>
                {item.userId?.name ?? "—"} · {item.userId?.phone ?? item.userId?.email ?? ""}
              </Text>
              {item.rejectionReason && status === "rejected" && (
                <Text style={styles.rejectedLine}>Rejected: {item.rejectionReason}</Text>
              )}
              {thumbs([
                ["Gaadi", item.photo],
                ["RC", item.rcPhoto],
                ["Insurance", item.insurancePhoto],
                ["Plate selfie", item.plateSelfie],
              ])}
              {actions(
                () =>
                  confirm(`${item.plateNo} verify karein? RC par number, insurance ki date aur plate selfie check ki?`, () =>
                    api.patch(`/admin/vehicles/${item._id}/verify`),
                    `✓ ${item.plateNo} verify ho gayi`
                  ),
                () => chooseReason(VEHICLE_REASONS, (reason) => api.patch(`/admin/vehicles/${item._id}/reject`, { reason }))
              )}
            </View>
          )}
          ListFooterComponent={
            vehicles ? <PaginationBar page={vehicles.page} pages={vehicles.pages} onChange={setPage} /> : null
          }
        />
      ) : (
        <FlatList
          data={licences?.items ?? []}
          keyExtractor={(u) => u._id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {status === "pending" ? "Sab ho gaya! Koi document check karna baaki nahi." : "Kuch nahi mila"}
            </Text>
          }
          renderItem={({ item }) => (
            <View style={styles.card}>
              <Text style={styles.title}>{item.name}</Text>
              <Text style={styles.sub}>
                {item.phone ?? item.email} · DL {item.drivingLicence?.number}
              </Text>
              {item.drivingLicence?.rejectionReason && status === "rejected" && (
                <Text style={styles.rejectedLine}>Rejected: {item.drivingLicence.rejectionReason}</Text>
              )}
              {thumbs([
                ["Profile", item.photo],
                ["Selfie", item.kyc?.selfie],
                ["Aage", item.drivingLicence?.photo],
                ["Peeche", item.drivingLicence?.photoBack],
              ])}
              {actions(
                () =>
                  confirm(`${item.name} ka licence verify karein? Naam, photo aur validity check ki?`, () =>
                    api.patch(`/admin/users/${item._id}/verify-dl`),
                    `✓ ${item.name} ka licence verify ho gaya`
                  ),
                () => chooseReason(LICENCE_REASONS, (reason) => api.patch(`/admin/users/${item._id}/reject-dl`, { reason }))
              )}
            </View>
          )}
          ListFooterComponent={
            licences ? <PaginationBar page={licences.page} pages={licences.pages} onChange={setPage} /> : null
          }
        />
      )}

      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <Pressable style={styles.previewBackdrop} onPress={() => setPreview(null)}>
          {preview && <Image source={{ uri: preview }} style={styles.previewImage} resizeMode="contain" />}
          <Text style={styles.previewHint}>Band karne ke liye kahin bhi tap karo</Text>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg, paddingTop: spacing.lg },
  tabRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, paddingHorizontal: spacing.xl, marginBottom: spacing.md },
  tab: {
    paddingVertical: 7,
    paddingHorizontal: 13,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tabActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  tabText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink700 },
  tabTextActive: { color: colors.white },
  listContent: { paddingHorizontal: spacing.xl },
  emptyText: { fontFamily: fonts.semibold, color: colors.ink500, textAlign: "center", marginTop: spacing.xxl },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  title: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  sub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  rejectedLine: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 4 },
  photoRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.md },
  photoCell: { alignItems: "center" },
  thumb: { width: 68, height: 68, borderRadius: 10, backgroundColor: colors.ink100 },
  photoLabel: { fontFamily: fonts.semibold, fontSize: 10.5, color: colors.ink500, marginTop: 3 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 9, backgroundColor: colors.accentTint },
  actionText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  rejectBtn: { backgroundColor: colors.dangerTint },
  rejectText: { color: colors.dangerDark },
  previewBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.9)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  previewImage: { width: "100%", height: "80%" },
  previewHint: { fontFamily: fonts.semibold, fontSize: 12, color: colors.white, marginTop: spacing.md },
});
