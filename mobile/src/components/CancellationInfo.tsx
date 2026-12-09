import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, fonts, radii, spacing } from "../theme";
import { Cancellation } from "../types";

type Props = {
  cancellation?: Cancellation;
  viewer: "passenger" | "driver";
  // When the driver cancels the ride, the ride card says so once instead of
  // repeating it for every passenger.
  compact?: boolean;
};

function whoCancelled(c: Cancellation, viewer: Props["viewer"]) {
  if (c.by === "admin") return "Nikal team ne cancel kiya";
  if (c.by === "system") return viewer === "driver" ? "Request apne aap band ho gayi" : "Request expire ho gayi";
  if (c.by === viewer) return c.rideCancelled ? "Aapne ride cancel ki" : "Aapne cancel kiya";
  if (c.by === "driver") return c.rideCancelled ? "Driver ne ride cancel kar di" : "Driver ne booking cancel ki";
  return "Passenger ne cancel kiya";
}

// Who cancelled, why, and whether it was late. Renders nothing for records
// cancelled before reasons existed.
export default function CancellationInfo({ cancellation: c, viewer, compact }: Props) {
  if (!c?.reasonLabel) return null;
  if (compact) {
    return (
      <Text style={styles.compact} numberOfLines={2}>
        {whoCancelled(c, viewer)} · {c.reasonLabel}
        {c.late ? " · late" : ""}
      </Text>
    );
  }
  return (
    <View style={styles.box}>
      <View style={styles.headRow}>
        <Text style={styles.who}>{whoCancelled(c, viewer)}</Text>
        {c.late && (
          <View style={styles.lateTag}>
            <Text style={styles.lateText}>Late</Text>
          </View>
        )}
      </View>
      <Text style={styles.reason}>Wajah: {c.reasonLabel}</Text>
      {!!c.note && <Text style={styles.note}>"{c.note}"</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginTop: spacing.md, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.dangerTint },
  headRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  who: { flex: 1, fontFamily: fonts.bold, fontSize: 12.5, color: colors.dangerDark },
  lateTag: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: colors.amberTint },
  lateText: { fontFamily: fonts.extrabold, fontSize: 10, color: colors.amberDark, textTransform: "uppercase" },
  reason: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink900, marginTop: 3 },
  note: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink700, marginTop: 3, fontStyle: "italic" },
  compact: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.dangerDark, marginTop: 1 },
});
