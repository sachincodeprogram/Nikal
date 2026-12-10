import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "../api/client";
import { ShieldCheckIcon, StarIcon } from "../components/icons";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { PublicProfile } from "../types";

type Props = NativeStackScreenProps<RootStackParamList, "UserProfile">;

function monthYear(date: string) {
  return new Date(date).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

function reviewDate(date: string) {
  return new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function Stars({ value, size = 13 }: { value: number; size?: number }) {
  return (
    <View style={styles.starsRow}>
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon key={n} size={size} color={n <= Math.round(value) ? colors.amber : colors.ink200} />
      ))}
    </View>
  );
}

// Another user's public profile: who they are, how verified they are, and
// what people who travelled with them said.
export default function UserProfileScreen({ route }: Props) {
  const { userId } = route.params;
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get(`/users/${userId}/profile`)
      .then(({ data }) => setProfile(data))
      .catch((err) => setError(err?.response?.data?.message ?? "Could not load this profile. Please try again."));
  }, [userId]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>{error}</Text>
      </View>
    );
  }
  if (!profile) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const total = profile.ratingCount;
  const written = profile.reviews.filter((r) => r.comment);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.headerRow}>
          {profile.photo ? (
            <Image source={{ uri: profile.photo }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Text style={styles.avatarText}>{profile.name.charAt(0).toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.name}>{profile.name}</Text>
            <Text style={styles.muted}>Member since {monthYear(profile.memberSince)}</Text>
            <View style={styles.ratingLine}>
              <StarIcon size={15} />
              <Text style={styles.ratingBig}>{total ? profile.avgRating.toFixed(1) : "New"}</Text>
              <Text style={styles.muted}>
                {total ? `· ${total} rating${total === 1 ? "" : "s"}` : "· No ratings yet"}
              </Text>
            </View>
          </View>
        </View>

        {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}

        <View style={styles.badges}>
          <View style={[styles.badge, !profile.verified.kyc && styles.badgeOff]}>
            <ShieldCheckIcon size={13} color={profile.verified.kyc ? colors.accent : colors.ink400} />
            <Text style={[styles.badgeText, !profile.verified.kyc && styles.badgeTextOff]}>
              {profile.verified.kyc ? "KYC verified" : "KYC not completed"}
            </Text>
          </View>
          {profile.verified.drivingLicence && (
            <View style={styles.badge}>
              <ShieldCheckIcon size={13} color={colors.accent} />
              <Text style={styles.badgeText}>Driving licence verified</Text>
            </View>
          )}
        </View>

        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{profile.ridesDriven}</Text>
            <Text style={styles.statLabel}>Rides as driver</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.stat}>
            <Text style={styles.statValue}>{profile.tripsTaken}</Text>
            <Text style={styles.statLabel}>Trips as passenger</Text>
          </View>
        </View>
      </View>

      {total > 0 && (
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Rating summary</Text>
          {[5, 4, 3, 2, 1].map((n) => {
            const count = profile.breakdown[n] ?? 0;
            return (
              <View key={n} style={styles.barRow}>
                <Text style={styles.barLabel}>{n}</Text>
                <StarIcon size={11} />
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${total ? (count / total) * 100 : 0}%` }]} />
                </View>
                <Text style={styles.barCount}>{count}</Text>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Reviews{written.length ? ` (${written.length})` : ""}</Text>
        {profile.reviews.length === 0 ? (
          <Text style={styles.muted}>{profile.name} has not received any reviews yet.</Text>
        ) : (
          profile.reviews.map((r, i) => (
            <View key={r._id} style={[styles.review, i > 0 && styles.reviewBorder]}>
              <View style={styles.reviewHead}>
                <Stars value={r.stars} />
                <Text style={styles.reviewDate}>{reviewDate(r.createdAt)}</Text>
              </View>
              {r.comment ? <Text style={styles.reviewText}>“{r.comment}”</Text> : null}
              <Text style={styles.reviewer}>
                {r.reviewerName} · {r.reviewerRole === "driver" ? "Driver" : "Passenger"}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, backgroundColor: colors.bg },
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, ...shadow.card },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing.lg },
  avatar: { width: 68, height: 68, borderRadius: 34 },
  avatarFallback: { backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.extrabold, fontSize: 26, color: colors.accentDark },
  name: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink900 },
  muted: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink500 },
  ratingLine: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 6 },
  ratingBig: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.ink900 },
  bio: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.ink700, marginTop: spacing.md },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.accentTint,
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeOff: { backgroundColor: colors.ink100 },
  badgeText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  badgeTextOff: { color: colors.ink500 },
  stats: {
    flexDirection: "row",
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stat: { flex: 1, alignItems: "center" },
  statDivider: { width: 1, backgroundColor: colors.border },
  statValue: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.ink900 },
  statLabel: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  sectionTitle: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.ink900, marginBottom: spacing.md },
  barRow: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 },
  barLabel: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink700, width: 10, textAlign: "right" },
  barTrack: { flex: 1, height: 7, borderRadius: 4, backgroundColor: colors.ink100, overflow: "hidden" },
  barFill: { height: 7, borderRadius: 4, backgroundColor: colors.amber },
  barCount: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, width: 24, textAlign: "right" },
  starsRow: { flexDirection: "row", gap: 2 },
  review: { paddingVertical: spacing.md },
  reviewBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  reviewHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  reviewDate: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink400 },
  reviewText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.ink900, marginTop: 6 },
  reviewer: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500, marginTop: 6 },
});
