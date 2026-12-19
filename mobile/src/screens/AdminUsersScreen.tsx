import React, { useCallback, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { api } from "../api/client";
import { CheckIcon, SearchIcon } from "../components/icons";
import PaginationBar from "../components/PaginationBar";
import { colors, fonts, radii, spacing } from "../theme";
import { KycStatus, Paginated, User } from "../types";
import { keyboardAwareScroll } from "../components/KeyboardAware";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { RootStackParamList } from "../navigation/RootNavigator";
import { agoText, showDone } from "../utils/adminFeedback";

type Props = NativeStackScreenProps<RootStackParamList, "AdminUsers">;
type Tab = KycStatus | "all" | "banned";

const DOC_LABELS: Record<string, string> = {
  aadhaar: "Aadhaar",
  driving_license: "Driving Licence",
  passport: "Passport",
  voter_id: "Voter ID",
};

const VIA_LABELS: Record<string, string> = {
  manual: "Admin ne verify kiya",
  digilocker: "DigiLocker se verified",
  cashfree_dl: "DL + selfie se auto-verified",
};

const TABS: { key: Tab; label: string }[] = [
  { key: "pending", label: "Verify karna hai" },
  { key: "all", label: "Sab" },
  { key: "rejected", label: "Rejected" },
  { key: "verified", label: "Verified" },
  { key: "banned", label: "Banned" },
];

export default function AdminUsersScreen({ route }: Props) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>(route.params?.tab ?? "all");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Paginated<User> | null>(null);
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get("/admin/users", {
        params: {
          q: q || undefined,
          kycStatus: tab === "all" || tab === "banned" ? undefined : tab,
          // Banned accounts are not waiting for review.
          banned: tab === "banned" ? "true" : tab === "pending" ? "false" : undefined,
          page,
          limit: 20,
        },
      })
      .then(({ data }) => setData(data))
      .catch((err) => Alert.alert("Users load nahi hue", err?.response?.data?.message ?? err.message))
      .finally(() => setLoading(false));
  }, [q, tab, page]);

  useFocusEffect(load);

  // Runs an admin action, reloads on success, and shows the error otherwise
  // (instead of an unhandled promise rejection).
  async function runAction(request: () => Promise<unknown>, done?: string) {
    try {
      await request();
      if (done) showDone(done);
      load();
    } catch (err: any) {
      Alert.alert("Action fail hua", err?.response?.data?.message ?? err.message);
    }
  }

  function verify(id: string, name: string, hasDocs: boolean) {
    Alert.alert(
      `${name} ko verify karein?`,
      hasDocs
        ? "Check kiya: selfie document ki photo se milti hai, naam match karta hai, aur document asli dikhta hai?"
        : "Is user ne abhi ID documents nahi bheje hain. Verify tabhi karo jab aapne inki pehchaan khud pakki kar li ho.",
      [
        { text: "Nahi", style: "cancel" },
        { text: "Haan, verify karo", onPress: () => runAction(() => api.patch(`/admin/users/${id}/verify`), `✓ ${name} verify ho gaya`) },
      ]
    );
  }

  function rejectWith(id: string, reason: string, name?: string) {
    runAction(() => api.patch(`/admin/users/${id}/reject-kyc`, { reason }), `${name ?? "User"} ki KYC reject hui. Unhe wajah bata di gayi`);
  }

  // Android alerts show at most 3 buttons, so reasons come in two steps.
  function reject(id: string, name: string) {
    Alert.alert(`${name} ki KYC reject karein?`, "Reason chuno", [
      { text: "Cancel", style: "cancel" },
      { text: "Photo saaf nahi", onPress: () => rejectWith(id, "Photo saaf nahi hai", name) },
      {
        text: "Aur reasons…",
        onPress: () =>
          // No room for a Cancel button here, so let back/outside-tap dismiss it.
          Alert.alert(
            "Reason chuno",
            "Cancel karne ke liye bahar tap karo",
            [
              { text: "Selfie match nahi", onPress: () => rejectWith(id, "Selfie document ki photo se match nahi hui", name) },
              { text: "Naam match nahi", onPress: () => rejectWith(id, "Document par naam profile ke naam se alag hai", name) },
              {
                text: "Fake / invalid document",
                style: "destructive",
                onPress: () => rejectWith(id, "Document fake ya invalid hai", name),
              },
            ],
            { cancelable: true }
          ),
      },
    ]);
  }

  function unban(id: string, name: string) {
    Alert.alert(`${name} ko unban karein?`, "Ye phir se app use kar payenge.", [
      { text: "Nahi", style: "cancel" },
      { text: "Haan, unban karo", onPress: () => runAction(() => api.patch(`/admin/users/${id}/unban`), `${name} unban ho gaya`) },
    ]);
  }

  // The reason is shown to the user, so it is picked, not left blank.
  // Android alerts fit 3 buttons, so the reasons come in two steps.
  function ban(id: string, name: string) {
    const banWith = (reason: string) =>
      runAction(() => api.patch(`/admin/users/${id}/ban`, { reason }), `${name} ban ho gaya`);
    Alert.alert(`${name} ko ban karein?`, "Ban hone par ye app use nahi kar payenge. Wajah chuno:", [
      { text: "Nahi", style: "cancel" },
      { text: "Fake profile / fraud", style: "destructive", onPress: () => banWith("Fake profile ya fraud") },
      {
        text: "Aur wajah…",
        onPress: () =>
          Alert.alert(
            "Ban ki wajah chuno",
            "Cancel karne ke liye bahar tap karo",
            [
              { text: "Galat bartaav", onPress: () => banWith("Doosre users ke saath galat bartaav") },
              { text: "Baar-baar no-show", onPress: () => banWith("Baar-baar booking karke nahi aaye") },
              { text: "Policy ka ullanghan", style: "destructive", onPress: () => banWith("Nikal ki policy ka ullanghan") },
            ],
            { cancelable: true }
          ),
      },
    ]);
  }

  return (
    <View style={styles.screen}>
      <View style={styles.searchRow}>
        <SearchIcon size={16} color={colors.ink500} />
        <TextInput
          style={styles.searchInput}
          placeholder="Naam ya phone se search karein"
          placeholderTextColor={colors.ink300}
          value={q}
          onChangeText={(v) => {
            setQ(v);
            setPage(1);
          }}
        />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabScroll}
        contentContainerStyle={styles.tabRow}
      >
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.tab, active && styles.tabActive]}
              onPress={() => {
                setTab(t.key);
                setPage(1);
              }}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading && !data ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.xxl }} />
      ) : (
        <FlatList
          renderScrollComponent={keyboardAwareScroll}
          data={data?.items ?? []}
          keyExtractor={(u) => u._id}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.emptyText}>
              {tab === "pending" && !q ? "Sab ho gaya! Koi verification baaki nahi hai." : "Koi user nahi mila"}
            </Text>
          }
          renderItem={({ item }) => {
            const kyc = item.kyc;
            return (
              <View style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{item.name}</Text>
                    <Text style={styles.phone}>{item.phone ?? item.email}</Text>
                  </View>
                  {item.banned && (
                    <View style={[styles.pill, { backgroundColor: colors.dangerTint }]}>
                      <Text style={[styles.pillText, { color: colors.dangerDark }]}>Banned</Text>
                    </View>
                  )}
                  {item.isVerified && !item.banned && (
                    <View style={[styles.pill, { backgroundColor: colors.accentTint }]}>
                      <CheckIcon size={10} color={colors.accentDark} />
                      <Text style={[styles.pillText, { color: colors.accentDark }]}>Verified</Text>
                    </View>
                  )}
                  {!item.isVerified && kyc?.status === "pending" && (
                    <View style={[styles.pill, { backgroundColor: colors.amberTint }]}>
                      <Text style={[styles.pillText, { color: colors.amberDark }]}>KYC Pending</Text>
                    </View>
                  )}
                  {!item.isVerified && !item.banned && kyc?.status === "rejected" && (
                    <View style={[styles.pill, { backgroundColor: colors.dangerTint }]}>
                      <Text style={[styles.pillText, { color: colors.dangerDark }]}>Rejected</Text>
                    </View>
                  )}
                  {!item.isVerified && !item.banned && (!kyc?.status || kyc.status === "unsubmitted") && (
                    <View style={[styles.pill, { backgroundColor: colors.ink100 }]}>
                      <Text style={[styles.pillText, { color: colors.ink500 }]}>Docs nahi bheje</Text>
                    </View>
                  )}
                </View>

                {kyc?.status && kyc.status !== "unsubmitted" && (
                  <View style={styles.kycBlock}>
                    {(kyc.docType || kyc.docNumber) && (
                      <Text style={styles.kycDocLine}>
                        {[DOC_LABELS[kyc.docType ?? ""] ?? kyc.docType, kyc.docNumber].filter(Boolean).join(" · ")}
                      </Text>
                    )}
                    {kyc.status === "pending" && kyc.submittedAt && (
                      <Text style={styles.kycMetaLine}>KYC bheji: {agoText(kyc.submittedAt)}</Text>
                    )}
                    {kyc.verifiedVia && (
                      <Text style={styles.kycMetaLine}>{VIA_LABELS[kyc.verifiedVia]}</Text>
                    )}
                    {kyc.verifiedName && (
                      <Text style={styles.kycMetaLine}>Record par naam: {kyc.verifiedName}</Text>
                    )}
                    {kyc.status === "rejected" && (
                      <Text style={styles.kycRejectedLine}>Rejected: {kyc.rejectionReason}</Text>
                    )}
                    <View style={styles.photoRow}>
                      {(
                        [
                          ["Selfie", kyc.selfie],
                          ["Aage", kyc.docPhoto],
                          ["Peeche", kyc.docPhotoBack],
                        ] as const
                      ).map(([label, uri]) =>
                        uri ? (
                          <TouchableOpacity key={label} onPress={() => setPreview(uri)} style={styles.photoCell}>
                            <Image source={{ uri }} style={styles.docThumb} />
                            <Text style={styles.photoLabel}>{label}</Text>
                          </TouchableOpacity>
                        ) : null
                      )}
                    </View>
                  </View>
                )}

                {item.banned && (item as User & { banReason?: string }).banReason && (
                  <Text style={styles.kycRejectedLine}>Ban ki wajah: {(item as User & { banReason?: string }).banReason}</Text>
                )}
                <View style={styles.actions}>
                  {!item.isVerified && (
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => verify(item._id, item.name, !!(kyc?.docPhoto || kyc?.selfie))}
                    >
                      <Text style={styles.actionText}>Verify</Text>
                    </TouchableOpacity>
                  )}
                  {!item.isVerified && kyc?.status === "pending" && (
                    <TouchableOpacity style={[styles.actionBtn, styles.rejectBtn]} onPress={() => reject(item._id, item.name)}>
                      <Text style={[styles.actionText, styles.rejectText]}>Reject</Text>
                    </TouchableOpacity>
                  )}
                  {item.banned ? (
                    <TouchableOpacity style={styles.actionBtn} onPress={() => unban(item._id, item.name)}>
                      <Text style={styles.actionText}>Unban</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={[styles.actionBtn, styles.banBtn]} onPress={() => ban(item._id, item.name)}>
                      <Text style={[styles.actionText, styles.banText]}>Ban</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            );
          }}
          ListFooterComponent={
            data ? <PaginationBar page={data.page} pages={data.pages} onChange={setPage} /> : null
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
  screen: { flex: 1, backgroundColor: colors.bg },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    margin: spacing.xl,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
  },
  searchInput: { flex: 1, paddingVertical: 12, fontFamily: fonts.semibold, fontSize: 14, color: colors.ink900 },
  tabScroll: { flexGrow: 0 },
  tabRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.xl, marginBottom: spacing.md },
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
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  name: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  phone: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  pill: { flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 9, borderRadius: radii.pill },
  pillText: { fontFamily: fonts.extrabold, fontSize: 10, textTransform: "uppercase" },
  kycBlock: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  photoRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.sm },
  photoCell: { alignItems: "center" },
  photoLabel: { fontFamily: fonts.semibold, fontSize: 10.5, color: colors.ink500, marginTop: 3 },
  docThumb: { width: 72, height: 72, borderRadius: 10, backgroundColor: colors.ink100 },
  kycDocLine: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink900 },
  kycMetaLine: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 2 },
  previewBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.9)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  previewImage: { width: "100%", height: "80%" },
  previewHint: { fontFamily: fonts.semibold, fontSize: 12, color: colors.white, marginTop: spacing.md },
  kycRejectedLine: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  actionBtn: {
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 9,
    backgroundColor: colors.accentTint,
  },
  actionText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  rejectBtn: { backgroundColor: colors.dangerTint },
  rejectText: { color: colors.dangerDark },
  banBtn: { backgroundColor: colors.dangerTint },
  banText: { color: colors.dangerDark },
});
