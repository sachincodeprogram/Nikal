import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radii, spacing } from "../theme";
import { CancelKind, isLateCancel, LATE_CANCEL_HOURS, NOTE_MAX, OTHER_NOTE_MIN, reasonsFor } from "../utils/cancellation";
import { ClockIcon, XIcon } from "./icons";

export type CancelPayload = { reasonCode: string; note?: string };

type Props = {
  visible: boolean;
  kind: CancelKind;
  title: string;
  summary: string; // e.g. "Delhi → Gurugram · 11 Dec, 8:00 am"
  departureAt: string;
  impacts: string[]; // what happens when they confirm, one line each
  audience: string; // who sees the reason, e.g. "Driver" or "Passengers"
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (payload: CancelPayload) => Promise<void>;
};

// Bottom sheet that asks why before cancelling a booking or a ride, and says
// plainly what will happen. The reason is required; "other" needs a short note.
export default function CancelSheet(props: Props) {
  const { visible, kind, title, summary, departureAt, impacts, audience, confirmLabel, onClose, onConfirm } = props;
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    setCode(null);
    setNote("");
    setError("");
    setBusy(false);
  }, [visible]);

  const reasons = reasonsFor(kind, departureAt);
  const late = isLateCancel(departureAt);
  const departed = new Date(departureAt).getTime() <= Date.now();
  const needsNote = code === "other";
  const noteOk = !needsNote || note.trim().length >= OTHER_NOTE_MIN;
  const canSubmit = !!code && noteOk && !busy;

  async function submit() {
    if (!code || !noteOk) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm({ reasonCode: code, note: note.trim() || undefined });
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Cancel nahi ho paaya. Internet check karke dobara try karo.");
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={busy ? undefined : onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={busy ? undefined : onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm }]}>
          <View style={styles.grabber} />
          <View style={styles.headerRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.summary} numberOfLines={2}>
                {summary}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} disabled={busy} hitSlop={10} style={styles.closeBtn}>
              <XIcon size={13} color={colors.ink700} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {late && (
              <View style={styles.lateBox}>
                <ClockIcon size={15} color={colors.amberDark} />
                <Text style={styles.lateText}>
                  {departed
                    ? "Departure ka time nikal chuka hai, isliye yeh late cancellation ke roop me record hogi."
                    : `Departure me ${LATE_CANCEL_HOURS} ghante se kam bache hain, isliye yeh late cancellation ke roop me record hogi.`}
                </Text>
              </View>
            )}

            {impacts.length > 0 && (
              <View style={styles.impactBox}>
                <Text style={styles.impactTitle}>Cancel karne par</Text>
                {impacts.map((line) => (
                  <View key={line} style={styles.impactRow}>
                    <View style={styles.bullet} />
                    <Text style={styles.impactText}>{line}</Text>
                  </View>
                ))}
              </View>
            )}

            <Text style={styles.label}>Cancel karne ki wajah</Text>
            {reasons.map((r) => {
              const on = r.code === code;
              return (
                <TouchableOpacity
                  key={r.code}
                  style={[styles.reason, on && styles.reasonOn]}
                  onPress={() => {
                    setCode(r.code);
                    setError("");
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
                  <Text style={[styles.reasonText, on && styles.reasonTextOn]}>{r.label}</Text>
                </TouchableOpacity>
              );
            })}

            <View style={styles.noteHead}>
              <Text style={styles.label}>{needsNote ? "Wajah likho (zaroori)" : "Note (optional)"}</Text>
              <Text style={styles.counter}>
                {note.length}/{NOTE_MAX}
              </Text>
            </View>
            <TextInput
              style={[styles.input, needsNote && !noteOk && note.length > 0 && styles.inputBad]}
              placeholder={needsNote ? "Thoda batao kya hua" : "Kuch aur batana ho to likho"}
              placeholderTextColor={colors.ink300}
              value={note}
              onChangeText={(t) => setNote(t.slice(0, NOTE_MAX))}
              multiline
              maxLength={NOTE_MAX}
            />
            {needsNote && !noteOk && (
              <Text style={styles.noteHint}>Kam se kam {OTHER_NOTE_MIN} akshar likho.</Text>
            )}
            <Text style={styles.help}>{audience} ko aapki wajah aur note dikhega. Kisi ki personal jaankari mat likho.</Text>

            {!!error && <Text style={styles.error}>{error}</Text>}
          </ScrollView>

          <View style={styles.actions}>
            <TouchableOpacity style={styles.backBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.backText}>Wapas jao</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, !canSubmit && styles.confirmOff]}
              onPress={submit}
              disabled={!canSubmit}
            >
              {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.confirmText}>{confirmLabel}</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(21,34,32,0.45)" },
  sheet: {
    maxHeight: "90%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.ink200, marginBottom: spacing.md },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, marginBottom: spacing.md },
  title: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.ink900 },
  summary: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500, marginTop: 3 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  body: { flexGrow: 0 },
  lateBox: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.amberTint,
    marginBottom: spacing.md,
  },
  lateText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: "#7A520A" },
  impactBox: { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.bg, marginBottom: spacing.lg },
  impactTitle: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  impactRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 4 },
  bullet: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.ink400, marginTop: 7 },
  impactText: { flex: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink700 },
  label: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
  },
  reason: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  reasonOn: { borderColor: colors.danger, backgroundColor: colors.dangerTint },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.ink300,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { borderColor: colors.danger },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  reasonText: { flex: 1, fontFamily: fonts.semibold, fontSize: 14, color: colors.ink900 },
  reasonTextOn: { fontFamily: fonts.bold, color: colors.dangerDark },
  noteHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: spacing.sm },
  counter: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink400, marginBottom: spacing.sm },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    minHeight: 72,
    textAlignVertical: "top",
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.ink900,
  },
  inputBad: { borderColor: colors.danger },
  noteHint: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 6 },
  help: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink400, marginTop: 6, marginBottom: spacing.md },
  error: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.dangerDark, marginBottom: spacing.md },
  actions: { flexDirection: "row", gap: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  backBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: radii.md,
    backgroundColor: colors.ink100,
    alignItems: "center",
  },
  backText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink700 },
  confirmBtn: { flex: 1.4, paddingVertical: 14, borderRadius: radii.md, backgroundColor: colors.danger, alignItems: "center" },
  confirmOff: { opacity: 0.45 },
  confirmText: { fontFamily: fonts.bold, fontSize: 14, color: colors.white },
});
