import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useMemo, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { CalendarIcon, PinIcon, SearchIcon } from "../components/icons";
import { useKycGate } from "../components/KycGate";
import LocationAutocomplete, { Place } from "../components/LocationAutocomplete";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { dateChoices, todayKey } from "../utils/dates";
import { isKycError } from "../utils/verification";

type Props = NativeStackScreenProps<RootStackParamList, "Search">;

const SEARCH_DAYS = 30;

export default function SearchScreen({ navigation }: Props) {
  const [from, setFrom] = useState<Place | null>(null);
  const [to, setTo] = useState<Place | null>(null);
  const [date, setDate] = useState(todayKey);
  const choices = useMemo(() => dateChoices(SEARCH_DAYS), []);
  const [loading, setLoading] = useState(false);
  const kycGate = useKycGate();

  async function search() {
    if (!from || !to) {
      Alert.alert("From/To address chunna zaroori hai");
      return;
    }
    if (!(await kycGate.ensure("passenger"))) return;
    setLoading(true);
    try {
      // nearby: also rides that pass close to both places ("Aas-paas ki rides").
      const query = { fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng, date, tzOffset: new Date().getTimezoneOffset(), nearby: 1 };
      const { data } = await api.get("/rides/search", { params: query });
      navigation.navigate("RideResults", { rides: data, dropTo: { name: to.name, lat: to.lat, lng: to.lng }, query });
    } catch (err: any) {
      if (isKycError(err)) kycGate.show("passenger");
      else Alert.alert("Search failed", err?.response?.data?.message ?? err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.routeCard}>
        <View style={styles.connector} />

        <View style={styles.routeRow}>
          <View style={[styles.pinBadge, { backgroundColor: colors.accentTint }]}>
            <PinIcon size={15} color={colors.accentDark} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>From</Text>
            <LocationAutocomplete placeholder="Address search karo" onSelect={setFrom} currentLocation />
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.routeRow}>
          <View style={[styles.pinBadge, { backgroundColor: colors.ink100 }]}>
            <PinIcon size={15} color={colors.ink700} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.fieldLabel}>To</Text>
            <LocationAutocomplete placeholder="Address search karo" onSelect={setTo} />
          </View>
        </View>
      </View>

      <View style={styles.dateCard}>
        <View style={styles.dateHeader}>
          <View style={[styles.pinBadge, { backgroundColor: colors.amberTint }]}>
            <CalendarIcon size={15} color={colors.amberDark} />
          </View>
          <Text style={[styles.fieldLabel, { marginBottom: 0 }]}>Kab jaana hai?</Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateRow}>
          {choices.map(({ key, label, sub }) => {
            const active = key === date;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.dateChip, active && styles.dateChipActive]}
                onPress={() => setDate(key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.dateChipText, active && styles.dateChipTextActive]}>{label}</Text>
                <Text style={[styles.dateChipSub, active && styles.dateChipTextActive]}>{sub}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <TouchableOpacity style={styles.button} onPress={search} disabled={loading}>
        {loading ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <>
            <SearchIcon size={18} color={colors.white} />
            <Text style={styles.buttonText}>Search Rides</Text>
          </>
        )}
      </TouchableOpacity>
      {kycGate.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg, padding: spacing.xl },
  routeCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xxl,
    paddingHorizontal: spacing.lg,
    position: "relative",
  },
  connector: {
    position: "absolute",
    left: 34,
    top: 44,
    bottom: 44,
    width: 0,
    borderLeftWidth: 2,
    borderLeftColor: colors.ink200,
    borderStyle: "dashed",
  },
  routeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.md },
  pinBadge: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  fieldLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  divider: { height: 1, backgroundColor: colors.border, marginLeft: 42 },
  dateCard: {
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: spacing.lg,
  },
  dateHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.md },
  dateRow: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  dateChip: {
    alignItems: "center",
    minWidth: 76,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  dateChipActive: { backgroundColor: colors.amber, borderColor: colors.amber },
  dateChipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink900 },
  dateChipSub: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink500, marginTop: 1 },
  dateChipTextActive: { color: colors.white },
  button: {
    marginTop: spacing.xxl,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.accent,
    borderRadius: radii.lg,
    paddingVertical: 16,
    ...shadow.button,
  },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
});
