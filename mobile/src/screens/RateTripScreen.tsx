import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { api } from "../api/client";
import { StarIcon } from "../components/icons";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { KeyboardScroll } from "../components/KeyboardAware";

type Props = NativeStackScreenProps<RootStackParamList, "RateTrip">;

const SCORE_LABELS: Record<number, string> = {
  1: "Bahut kharab",
  2: "Kharab",
  3: "Theek-thaak",
  4: "Achha",
  5: "Bahut badhiya",
};

export default function RateTripScreen({ route, navigation }: Props) {
  const { bookingId, rateeName } = route.params;
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    try {
      await api.post("/ratings", { bookingId, stars: score, comment: comment.trim() || undefined });
      Alert.alert("Shukriya!", "Aapki rating chali gayi.", [
        { text: "OK", onPress: () => navigation.goBack() },
      ]);
    } catch (err: any) {
      if (err?.response?.status === 409) {
        Alert.alert("Rating pehle hi de di hai", "Is trip ki rating aap pehle de chuke ho.", [
          { text: "OK", onPress: () => navigation.goBack() },
        ]);
      } else {
        Alert.alert("Rating nahi ja payi", err?.response?.data?.message ?? err.message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardScroll style={styles.scroll} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Trip kaisi rahi?</Text>
        <Text style={styles.subtitle}>
          {rateeName ? `${rateeName} ke saath aapka experience kaisa raha?` : "Aapka experience kaisa raha?"} Aapki rating se
          Nikal sabke liye safe aur bharosemand banta hai.
        </Text>

        <View style={styles.stars}>
          {[1, 2, 3, 4, 5].map((n) => (
            <TouchableOpacity key={n} onPress={() => setScore(n)} hitSlop={8}>
              <StarIcon size={34} color={n <= score ? colors.amber : colors.ink200} />
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.scoreLabel}>{SCORE_LABELS[score]}</Text>

        <TextInput
          style={styles.input}
          placeholder="Kuch batana chahte ho? (optional)"
          placeholderTextColor={colors.ink300}
          value={comment}
          onChangeText={setComment}
          multiline
        />

        <TouchableOpacity style={styles.button} onPress={submit} disabled={submitting}>
          {submitting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>Rating bhejo</Text>}
        </TouchableOpacity>
      </View>
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, padding: spacing.xl, justifyContent: "center" },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xxl,
    padding: spacing.xxl,
    ...shadow.card,
  },
  title: { fontFamily: fonts.extrabold, fontSize: 19, color: colors.ink900, marginBottom: spacing.sm, textAlign: "center" },
  subtitle: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink500,
    textAlign: "center",
    marginBottom: spacing.xl,
  },
  stars: { flexDirection: "row", justifyContent: "center", marginBottom: spacing.sm, gap: 8 },
  scoreLabel: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink700, textAlign: "center", marginBottom: spacing.xl },
  input: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
    minHeight: 84,
    textAlignVertical: "top",
    marginBottom: spacing.lg,
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.ink900,
  },
  button: {
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: "center",
    ...shadow.button,
  },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
});
