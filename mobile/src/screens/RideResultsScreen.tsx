import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator } from "react-native";
import { dateChoices, departureFor } from "../utils/dates";
import { api } from "../api/client";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { BikeIcon, CarIcon, ChevronRightIcon, ClockIcon, PinIcon, ShieldCheckIcon, StarIcon } from "../components/icons";
import { formatDistance, formatTime, pickupTime } from "../utils/geo";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Ride, User, Vehicle } from "../types";

type Props = NativeStackScreenProps<RootStackParamList, "RideResults">;

const AVATAR_COLORS = [colors.accent, colors.blue, colors.amberDark, colors.danger];

function initialsOf(name?: string) {
  if (!name) return "?";
  return name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export default function RideResultsScreen({ route, navigation }: Props) {
  const { dropTo, query } = route.params;
  const [rides, setRides] = useState<Ride[]>(route.params.rides);
  // Coming back (after booking, or later) shows fresh seats and prices, not
  // the list as it was when they searched.
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      if (!query) return;
      api
        .get("/rides/search", { params: query })
        .then(({ data }) => setRides(data))
        .catch(() => {});
    }, [query])
  );

  // Nothing on this day: look at the next few days, so the passenger can
  // jump to a day that has rides instead of guessing.
  const [otherDays, setOtherDays] = useState<{ key: string; label: string; count: number }[] | null>(null);
  useEffect(() => {
    if (rides.length > 0 || !query?.date) return;
    let cancelled = false;
    const base = departureFor(String(query.date), 0, 0).getTime();
    const days = dateChoices(14).filter((d) => {
      const t = departureFor(d.key, 0, 0).getTime();
      return t > base && t <= base + 4 * 24 * 3600_000;
    });
    Promise.all(
      days.map((d) =>
        api
          .get("/rides/search", { params: { ...query, date: d.key } })
          .then(({ data }) => ({ key: d.key, label: `${d.label} · ${d.sub}`, count: (data as Ride[]).length }))
          .catch(() => ({ key: d.key, label: `${d.label} · ${d.sub}`, count: 0 }))
      )
    ).then((list) => !cancelled && setOtherDays(list));
    return () => {
      cancelled = true;
    };
  }, [rides.length, query]);

  async function openDay(key: string) {
    if (!query) return;
    const nextQuery = { ...query, date: key };
    try {
      const { data } = await api.get("/rides/search", { params: nextQuery });
      navigation.replace("RideResults", { rides: data, dropTo, query: nextQuery });
    } catch {
      // Stay here; the passenger can try again or go back.
    }
  }

  if (rides.length === 0) {
    const withRides = (otherDays ?? []).filter((d) => d.count > 0);
    return (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <CarIcon size={28} color={colors.accentDark} />
        </View>
        <Text style={styles.emptyTitle}>Is din koi ride nahi mili</Text>
        <Text style={styles.emptyText}>
          Abhi is raste par is date ki koi ride publish nahi hui hai. Aas-paas ki dates dekho, ya thodi der baad dobara search karo.
        </Text>
        {query?.date && otherDays === null && (
          <View style={styles.emptyChecking}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.emptyHint}>Agle kuch din check kar rahe hain…</Text>
          </View>
        )}
        {withRides.length > 0 && (
          <View style={styles.dayList}>
            {withRides.map((d) => (
              <TouchableOpacity key={d.key} style={styles.dayRow} onPress={() => openDay(d.key)} activeOpacity={0.8}>
                <Text style={styles.dayLabel}>{d.label}</Text>
                <Text style={styles.dayCount}>
                  {d.count} ride{d.count > 1 ? "s" : ""}
                </Text>
                <ChevronRightIcon size={16} color={colors.accentDark} />
              </TouchableOpacity>
            ))}
          </View>
        )}
        {otherDays !== null && withRides.length === 0 && (
          <Text style={styles.emptyHint}>Agle 4 din me bhi is raste par koi ride nahi hai.</Text>
        )}
        <TouchableOpacity style={styles.emptyBtn} onPress={() => navigation.goBack()} activeOpacity={0.85}>
          <Text style={styles.emptyBtnText}>Date ya jagah badlo</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Real matches first; then the rides that only pass close, under their own heading.
  const exact = rides.filter((r) => !r.nearby);
  const close = rides.filter((r) => r.nearby);
  const searchedTo = dropTo?.name?.split(",")[0];
  const rows: (Ride | { _id: "nearby-header" })[] = [...exact, ...(close.length ? [{ _id: "nearby-header" as const }] : []), ...close];

  return (
    <FlatList
      style={styles.list}
      contentContainerStyle={styles.listContent}
      data={rows}
      keyExtractor={(r) => r._id}
      renderItem={({ item: row }) => {
        if (!("from" in row)) {
          return (
            <View style={[styles.nearbyHead, exact.length > 0 && { marginTop: spacing.md }]}>
              <View style={styles.nearbyHeadRow}>
                <PinIcon size={16} color={colors.blue} />
                <Text style={styles.nearbyTitle}>Aas-paas ki rides</Text>
                <Text style={styles.nearbyCount}>{close.length}</Text>
              </View>
              <Text style={styles.nearbyText}>
                {exact.length
                  ? "Yeh rides aapki jagah ke paas se shuru hokar aapki manzil ke paas tak jaati hain."
                  : "Is raste par seedhi ride nahi mili. Yeh rides aapke paas se shuru hokar aapki manzil ke paas tak jaati hain. Pickup tak aur drop se aage thoda khud jaana hoga."}
              </Text>
            </View>
          );
        }
        const item = row;
        const nb = item.nearby;
        const driver = item.driverId as User | undefined;
        const vehicle = item.vehicleId as Vehicle | undefined;
        const isBike = vehicle?.type === "BIKE";
        return (
          <TouchableOpacity
            style={styles.card}
            onPress={() =>
              navigation.navigate("RideDetail", {
                rideId: item._id,
                preferPickupId: item.nearestPickup?._id,
                // A nearby ride leaves them at its own stop, not at the searched place.
                dropTo: nb ? { name: nb.dropName ?? dropTo?.name ?? item.to.name, lat: nb.dropLat, lng: nb.dropLng } : dropTo,
              })
            }
            activeOpacity={0.75}
          >
            <View style={styles.rowBetween}>
              <View style={styles.routeRow}>
                <View style={[styles.vehicleBadge, { backgroundColor: isBike ? colors.amberTint : colors.accentTint }]}>
                  {isBike ? <BikeIcon size={17} color={colors.amberDark} /> : <CarIcon size={17} color={colors.accentDark} />}
                </View>
                <Text style={styles.route} numberOfLines={1}>
                  {item.from.name} → {item.to.name}
                </Text>
              </View>
              <ChevronRightIcon size={17} color={colors.ink300} />
            </View>

            <View style={styles.metaRow}>
              <ClockIcon size={13} color={colors.ink400} />
              <Text style={styles.metaText}>
                {new Date(item.departureAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                {item.nearestPickup?.rideKm
                  ? `  ·  ${item.nearestPickup.rideKm} km aapki ride`
                  : item.totalKm
                  ? `  ·  ${item.totalKm.toFixed(1)} km`
                  : ""}
              </Text>
            </View>

            {nb && (
              <View style={styles.nearbyBox}>
                <View style={styles.nearbyLine}>
                  <View style={[styles.nearbyDot, { backgroundColor: colors.accent }]} />
                  <Text style={styles.nearbyLineText} numberOfLines={1}>
                    {item.nearestPickup ? `${formatTime(pickupTime(item.departureAt, item.nearestPickup.offsetMin))} · ` : ""}Pickup: {nb.pickupName}
                  </Text>
                  <Text style={styles.nearbyKm}>aapse {Math.max(1, Math.round(nb.pickupKm))} km</Text>
                </View>
                <View style={styles.nearbyLine}>
                  <View style={[styles.nearbyDot, { backgroundColor: colors.ink900 }]} />
                  <Text style={styles.nearbyLineText} numberOfLines={1}>
                    Drop: {(nb.dropName ?? searchedTo ?? item.to.name).split(",")[0]}
                  </Text>
                  <Text style={styles.nearbyKm}>
                    {nb.dropKm >= 1 ? `${searchedTo ?? "manzil"} se ${Math.round(nb.dropKm)} km` : "aapki manzil"}
                  </Text>
                </View>
              </View>
            )}
            {!nb && item.nearestPickup && (
              <View style={styles.pickupRow}>
                <PinIcon size={13} color={colors.accentDark} />
                <Text style={styles.pickupText} numberOfLines={1}>
                  {formatTime(pickupTime(item.departureAt, item.nearestPickup.offsetMin))} · Pickup: {item.nearestPickup.name}
                </Text>
                <Text style={styles.pickupDist}>{formatDistance(item.nearestPickup.distanceM)} door</Text>
              </View>
            )}
            {!nb && !!item.dropStop && (
              <View style={styles.pickupRow}>
                <PinIcon size={13} color={colors.ink700} />
                <Text style={styles.pickupText} numberOfLines={1}>
                  Drop: {item.dropStop}
                </Text>
              </View>
            )}

            <View style={styles.hr} />

            <View style={styles.rowBetween}>
              <View style={styles.driverRow}>
                <View style={[styles.avatar, { backgroundColor: AVATAR_COLORS[(driver?.name?.length ?? 0) % AVATAR_COLORS.length] }]}>
                  <Text style={styles.avatarText}>{initialsOf(driver?.name)}</Text>
                </View>
                <Text style={styles.driverName}>{driver?.name ?? "Driver"}</Text>
                {driver?.isVerified && <ShieldCheckIcon size={13} color={colors.accent} />}
                <View style={styles.ratingRow}>
                  <StarIcon size={12} />
                  <Text style={styles.ratingText}>{driver?.ratingCount ? driver.avgRating.toFixed(1) : "New"}</Text>
                </View>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={styles.price}>₹{Math.round(item.passengerFare ?? item.pricePerSeat)}</Text>
                {item.dropStop || dropTo?.name ? (
                  <Text style={styles.seats} numberOfLines={1}>
                    {(item.dropStop ?? dropTo!.name).split(",")[0]} tak
                  </Text>
                ) : null}
                <Text style={styles.seats}>{item.seatsLeft} {item.seatsLeft === 1 ? "seat" : "seats"} left</Text>
              </View>
            </View>
          </TouchableOpacity>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.bg },
  nearbyHead: { paddingHorizontal: spacing.xs, paddingTop: spacing.xs },
  nearbyHeadRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  nearbyTitle: { flex: 1, fontFamily: fonts.extrabold, fontSize: 16, color: colors.ink900 },
  nearbyCount: {
    fontFamily: fonts.bold,
    fontSize: 12,
    color: colors.blue,
    backgroundColor: colors.blueTint,
    paddingHorizontal: 9,
    paddingVertical: 2,
    borderRadius: radii.pill,
    overflow: "hidden",
  },
  nearbyText: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink500, marginTop: 4 },
  nearbyBox: { marginTop: spacing.sm, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.blueTint, gap: 8 },
  nearbyLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  nearbyDot: { width: 8, height: 8, borderRadius: 4 },
  nearbyLineText: { flex: 1, fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink900 },
  nearbyKm: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.blue },
  listContent: { padding: spacing.xl, gap: spacing.md },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg, padding: spacing.xxl },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentTint,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  emptyTitle: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.ink900, textAlign: "center" },
  emptyText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19, color: colors.ink500, textAlign: "center", marginTop: spacing.sm },
  emptyHint: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500, textAlign: "center", marginTop: spacing.md },
  emptyChecking: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.lg },
  dayList: { alignSelf: "stretch", marginTop: spacing.lg, gap: spacing.sm },
  dayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.accentTint2,
  },
  dayLabel: { flex: 1, fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  dayCount: { fontFamily: fonts.bold, fontSize: 13, color: colors.accentDark },
  emptyBtn: {
    marginTop: spacing.xl,
    paddingHorizontal: spacing.xxl,
    paddingVertical: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  emptyBtnText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.white },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  routeRow: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, marginRight: spacing.sm },
  vehicleBadge: { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  route: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink900, flexShrink: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  metaText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500 },
  pickupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.accentTint,
  },
  pickupText: { flex: 1, fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  pickupDist: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500 },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  driverRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  avatar: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  avatarText: { fontFamily: fonts.extrabold, fontSize: 10, color: colors.white },
  driverName: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink900 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  ratingText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink500 },
  price: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.accentDark },
  seats: { fontFamily: fonts.semibold, fontSize: 10.5, color: colors.ink500, marginTop: 1 },
});
