import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import {
  CarIcon,
  IdCardIcon,
  ReportIcon,
  TicketIcon,
  UserIcon,
} from "../components/icons";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, spacing } from "../theme";

type Props = NativeStackScreenProps<RootStackParamList, "AdminDashboard">;

const SECTIONS: {
  label: string;
  sub: string;
  screen: keyof RootStackParamList;
  icon: (c: string) => React.ReactNode;
  tint: string;
  iconColor: string;
}[] = [
  {
    label: "Users",
    sub: "Dhoondho, verify ya ban karo",
    screen: "AdminUsers",
    icon: (c) => <UserIcon size={19} color={c} />,
    tint: colors.ink100,
    iconColor: colors.ink700,
  },
  {
    label: "Driver Documents",
    sub: "Licence, RC, insurance verify karo",
    screen: "AdminDriverDocs",
    icon: (c) => <IdCardIcon size={19} color={c} />,
    tint: colors.amberTint,
    iconColor: colors.amberDark,
  },
  {
    label: "Rides",
    sub: "Saari publish hui rides",
    screen: "AdminRides",
    icon: (c) => <CarIcon size={19} color={c} />,
    tint: colors.accentTint,
    iconColor: colors.accentDark,
  },
  {
    label: "Bookings",
    sub: "Saari bookings",
    screen: "AdminBookings",
    icon: (c) => <TicketIcon size={19} color={c} />,
    tint: colors.blueTint,
    iconColor: colors.blue,
  },
  {
    label: "Reports",
    sub: "Shikayatein dekho aur suljhao",
    screen: "AdminReports",
    icon: (c) => <ReportIcon size={19} color={c} />,
    tint: colors.dangerTint,
    iconColor: colors.dangerDark,
  },
  {
    label: "Payouts",
    sub: "Drivers ko payment karke mark karo",
    screen: "AdminPayouts",
    icon: (c) => <TicketIcon size={19} color={c} />,
    tint: colors.amberTint,
    iconColor: colors.amberDark,
  },
];

type Stats = {
  kycPending: number;
  licencesPending: number;
  vehiclesPending: number;
  openReports: number;
  pendingPayouts: { count: number };
};

export default function AdminDashboardScreen({ navigation }: Props) {
  // What is waiting for the admin, so the work is visible at a glance.
  const [stats, setStats] = useState<Stats | null>(null);
  useFocusEffect(
    useCallback(() => {
      api
        .get("/admin/stats")
        .then(({ data }) => setStats(data))
        .catch(() => {});
    }, [])
  );

  const waiting: Partial<Record<keyof RootStackParamList, { n: number; text: string }>> = stats
    ? {
        AdminUsers: { n: stats.kycPending, text: `${stats.kycPending} KYC verify karni hai` },
        AdminDriverDocs: {
          n: stats.licencesPending + stats.vehiclesPending,
          text: [
            stats.licencesPending ? `${stats.licencesPending} licence` : "",
            stats.vehiclesPending ? `${stats.vehiclesPending} gaadi` : "",
          ]
            .filter(Boolean)
            .join(" · ") + " verify karni hai",
        },
        AdminReports: { n: stats.openReports, text: `${stats.openReports} report khuli hain` },
        AdminPayouts: { n: stats.pendingPayouts?.count ?? 0, text: `${stats.pendingPayouts?.count ?? 0} payout baaki` },
      }
    : {};
  const toVerify = stats ? stats.kycPending + stats.licencesPending + stats.vehiclesPending : 0;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {stats && (
        <TouchableOpacity
          style={[styles.todo, toVerify === 0 && styles.todoDone]}
          disabled={toVerify === 0}
          onPress={() =>
            stats.kycPending > 0
              ? navigation.navigate("AdminUsers", { tab: "pending" })
              : navigation.navigate("AdminDriverDocs")
          }
          activeOpacity={0.85}
        >
          <Text style={[styles.todoCount, toVerify === 0 && styles.todoCountDone]}>{toVerify === 0 ? "✓" : toVerify}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.todoTitle, toVerify === 0 && styles.todoTitleDone]}>
              {toVerify === 0 ? "Koi verification baaki nahi" : "Verification ka intezaar"}
            </Text>
            <Text style={[styles.todoSub, toVerify === 0 && styles.todoSubDone]}>
              {toVerify === 0
                ? "Saare users aur gaadiyan check ho chuki hain"
                : "Inhe verify karoge tabhi ye ride dhoondh ya publish kar payenge. Tap karke shuru karo"}
            </Text>
          </View>
        </TouchableOpacity>
      )}
      {SECTIONS.map((s) => {
        const w = waiting[s.screen];
        const busy = !!w && w.n > 0;
        return (
          <TouchableOpacity
            key={s.screen}
            style={styles.card}
            onPress={() =>
              s.screen === "AdminUsers" && stats?.kycPending
                ? navigation.navigate("AdminUsers", { tab: "pending" })
                : navigation.navigate(s.screen as any)
            }
          >
            <View style={[styles.icon, { backgroundColor: s.tint }]}>{s.icon(s.iconColor)}</View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{s.label}</Text>
              <Text style={[styles.sub, busy && styles.subBusy]}>{busy ? w!.text : s.sub}</Text>
            </View>
            {busy && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{w!.n}</Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.xl, gap: spacing.md },
  todo: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amber,
  },
  todoDone: { backgroundColor: colors.accentTint, borderColor: colors.accentTint },
  todoCount: { fontFamily: fonts.extrabold, fontSize: 30, color: colors.amberDark, minWidth: 40, textAlign: "center" },
  todoCountDone: { color: colors.accentDark },
  todoTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.amberDark },
  todoTitleDone: { color: colors.accentDark },
  todoSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.amberDark, marginTop: 2 },
  todoSubDone: { color: colors.accentDark },
  subBusy: { color: colors.amberDark, fontFamily: fonts.bold },
  badge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 12,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontFamily: fonts.extrabold, fontSize: 12, color: colors.white },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink900 },
  sub: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 2 },
});
