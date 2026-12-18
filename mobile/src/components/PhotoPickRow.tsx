import React from "react";
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, fonts, radii, spacing } from "../theme";
import { CameraIcon, CheckIcon } from "./icons";

type Props = {
  uri: string | null;
  uploading: boolean;
  onPress: () => void;
  label: string;
  hint?: string;
  disabled?: boolean;
};

// One photo to add (document side, selfie…): a thumbnail once taken, a dashed
// camera slot before that, with a short instruction beside it.
export default function PhotoPickRow({ uri, uploading, onPress, label, hint, disabled }: Props) {
  return (
    <TouchableOpacity
      style={[styles.row, !!uri && styles.rowDone]}
      onPress={onPress}
      disabled={uploading || disabled}
      activeOpacity={0.8}
    >
      {uri ? (
        <View>
          <Image source={{ uri }} style={styles.thumb} />
          <View style={styles.tick}>
            <CheckIcon size={10} />
          </View>
        </View>
      ) : (
        <View style={[styles.thumb, styles.placeholder]}>
          {uploading ? <ActivityIndicator color={colors.accent} /> : <CameraIcon size={19} color={colors.accentDark} />}
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        {!!hint && <Text style={styles.hint}>{uri ? "Tap to retake" : hint}</Text>}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.sm,
    paddingRight: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  rowDone: { borderColor: colors.accentTint2, backgroundColor: colors.accentTint },
  thumb: { width: 48, height: 48, borderRadius: 11, backgroundColor: colors.ink100 },
  placeholder: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accentTint,
    borderWidth: 1.5,
    borderColor: colors.accentTint2,
    borderStyle: "dashed",
  },
  tick: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.accent,
    borderWidth: 2,
    borderColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  hint: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 2, lineHeight: 16 },
});
