import React from "react";
import { StyleSheet, Text, View, ViewStyle } from "react-native";
import { colors, fonts } from "../theme";

// Red dot with the unread count, pinned to the corner of whatever it sits in
// (the parent needs no extra styling beyond not clipping it).
export default function UnreadBadge({ count, style }: { count: number; style?: ViewStyle }) {
  if (!count) return null;
  const label = count > 9 ? "9+" : String(count);
  return (
    <View
      style={[styles.badge, label.length > 1 && styles.wide, style]}
      accessibilityLabel={`${count} naye message`}
      pointerEvents="none"
    >
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: "absolute",
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  wide: { minWidth: 24 },
  text: { fontFamily: fonts.extrabold, fontSize: 10, lineHeight: 12, color: colors.white },
});
