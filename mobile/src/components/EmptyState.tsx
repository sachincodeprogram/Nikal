import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, fonts, radii, spacing } from "../theme";

type Props = {
  // loading: still fetching; error: the fetch failed (offers a retry).
  state: "loading" | "error" | "empty";
  icon?: React.ReactNode;
  title?: string;
  text?: string;
  actionLabel?: string;
  onAction?: () => void;
  onRetry?: () => void;
};

// Full-screen placeholder for a list: a spinner while loading, a clear
// message with "Dobara try karo" when loading failed, and a friendly empty
// state with one next step otherwise.
export default function EmptyState({ state, icon, title, text, actionLabel, onAction, onRetry }: Props) {
  if (state === "loading") {
    return (
      <View style={styles.wrap}>
        <ActivityIndicator size="large" color={colors.accent} />
      </View>
    );
  }
  const isError = state === "error";
  return (
    <View style={styles.wrap}>
      {!isError && !!icon && <View style={styles.icon}>{icon}</View>}
      <Text style={styles.title}>{isError ? "Load nahi ho paya" : title}</Text>
      <Text style={styles.text}>{isError ? "Internet check karo aur dobara try karo." : text}</Text>
      {isError
        ? onRetry && (
            <TouchableOpacity style={styles.btn} onPress={onRetry} activeOpacity={0.85}>
              <Text style={styles.btnText}>Dobara try karo</Text>
            </TouchableOpacity>
          )
        : actionLabel &&
          onAction && (
            <TouchableOpacity style={styles.btn} onPress={onAction} activeOpacity={0.85}>
              <Text style={styles.btnText}>{actionLabel}</Text>
            </TouchableOpacity>
          )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, padding: spacing.xxl },
  icon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  title: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.ink900, textAlign: "center" },
  text: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.ink500, textAlign: "center", marginTop: spacing.sm },
  btn: {
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xxl,
    paddingVertical: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  btnText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.white },
});
