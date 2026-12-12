import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../api/client";
import {
  BikeIcon,
  CalendarIcon,
  CarIcon,
  ChevronRightIcon,
  DotsIcon,
  PinIcon,
  SeatIcon,
  ShieldCheckIcon,
  StarIcon,
} from "../components/icons";
import UserActionsSheet from "../components/UserActionsSheet";
import { useFreshUser } from "../utils/useFreshUser";
import { handleKycError, missingKycSteps, promptKyc } from "../utils/verification";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { placeLat, placeLng, Ride, RideStop, RideStops, User, Vehicle } from "../types";
import RideMap from "../components/RideMap";
import { formatTime, openDirections, pickupTime, ridePickupPoints, routeLine, toLatLng } from "../utils/geo";
import { KeyboardScroll } from "../components/KeyboardAware";

type Props = NativeStackScreenProps<RootStackParamList, "RideDetail">;

const pointKey = (id: string) => id || "start";

// The server sends where one can get on and off and the fare between each
// pair. An older server sends only pickup points, each priced to the end.
function stopsOf(ride: Ride): RideStops {
  if (ride.stops) return ride.stops;
  const pickups = ridePickupPoints(ride).map((p) => ({
    key: pointKey(p._id),
    _id: p._id,
    name: p.name,
    note: p.note,
    offsetMin: p.offsetMin,
    lat: p.loc.coordinates[1],
    lng: p.loc.coordinates[0],
  }));
  const end: RideStop = { key: "end", kind: "end", name: ride.to.name, lat: placeLat(ride.to), lng: placeLng(ride.to) };
  const fares = Object.fromEntries(
    ridePickupPoints(ride).map((p) => [pointKey(p._id), { end: p.fare ?? ride.pricePerSeat }])
  );
  return { pickups, drops: [end], fares };
}

function dropSub(d: RideStop, departureAt: string, km: number | null) {
  const dist = km != null ? ` · ${km} km` : "";
  if (d.kind === "end") return `Aakhri manzil${dist}`;
  if (d.kind === "search") return `Aapki search ki jagah${dist}`;
  return `Lagbhag ${formatTime(pickupTime(departureAt, d.offsetMin ?? 0))}${dist}`;
}

export default function RideDetailScreen({ route, navigation }: Props) {
  const { rideId, preferPickupId, dropTo } = route.params;
  const insets = useSafeAreaInsets();
  const { user } = useFreshUser();
  const [ride, setRide] = useState<Ride | null>(null);
  const [booking, setBooking] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [dropKey, setDropKey] = useState<string | null>(null);

  useEffect(() => {
    const params = dropTo ? { dropLat: dropTo.lat, dropLng: dropTo.lng, dropName: dropTo.name } : undefined;
    api.get(`/rides/${rideId}`, { params }).then(({ data }: { data: Ride }) => {
      setRide(data);
      const points = ridePickupPoints(data);
      // Pre-select the point nearest to where they searched from, if known.
      const preferred = preferPickupId && points.find((p) => p._id === preferPickupId);
      const pickKey = preferred ? pointKey(preferred._id) : points.length === 1 ? pointKey(points[0]._id) : null;
      if (pickKey) setSelectedKey(pickKey);
      // Get off where they searched for if the ride passes it, else at the end.
      const st = stopsOf(data);
      // searchKey (newer server) also covers a search that is one of the pins.
      const wanted = st.searchKey ?? (st.drops.some((d) => d.key === "search") ? "search" : "end");
      if (!pickKey || st.fares[pickKey]?.[wanted] != null) setDropKey(wanted);
    });
  }, [rideId]);

  // A new pickup can make the chosen drop impossible (it is behind them).
  function choosePickup(key: string) {
    setSelectedKey(key);
    if (ride && dropKey && stopsOf(ride).fares[key]?.[dropKey] == null) setDropKey(null);
  }

  // The passenger boards at one of the driver's pickup points and gets off at
  // a later pin, the end of the route or the place they searched for.
  async function book() {
    if (!ride) return;
    const openProfile = () => navigation.navigate("Profile");
    const missing = missingKycSteps(user);
    if (missing.length) {
      promptKyc(missing, "book a ride", openProfile);
      return;
    }
    const point = ridePickupPoints(ride).find((p) => pointKey(p._id) === selectedKey);
    if (!point) {
      Alert.alert("Pickup point chuno", "Map ya list me se woh jagah chuno jahan aap driver se miloge.");
      return;
    }
    const dropStop = stopsOf(ride).drops.find((d) => d.key === dropKey);
    if (!dropStop) {
      Alert.alert("Drop point chuno", "Woh jagah chuno jahan aap utroge. Kiraya wahin tak ka lagega.");
      return;
    }
    setBooking(true);
    try {
      const { data } = await api.post("/bookings", {
        rideId,
        seats: 1,
        pickupPointId: point._id || undefined,
        pickup: { name: point.name, lat: point.loc.coordinates[1], lng: point.loc.coordinates[0] },
        dropPointId: dropStop.kind === "search" ? undefined : dropStop.key,
        drop: { name: dropStop.name, lat: dropStop.lat, lng: dropStop.lng },
      });
      const when = formatTime(pickupTime(ride.departureAt, point.offsetMin));
      Alert.alert(
        data.status === "confirmed" ? "Booking confirmed!" : "Request bheji gayi",
        (data.status === "confirmed"
          ? "Aapki seat confirm ho gayi hai."
          : "Driver approve karega to confirm hogi.") +
          `\n\nPickup: ${point.name}, ${when}\nDrop: ${dropStop.name}\nKiraya: ₹${data.amount}\n\nTime se 5 minute pehle pahunch jaana, driver ${ride.waitMin ?? 3} min tak rukega. ` +
          "Driver aane se pehle aur pahunchte hi app notification bhejega, call karne ki zaroorat nahi.",
        [{ text: "My Bookings dekho", onPress: () => navigation.replace("MyBookings") }],
        { cancelable: false }
      );
    } catch (err: any) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.bookingId) {
        Alert.alert("Pehle se booked", data.message, [
          { text: "Theek hai", style: "cancel" },
          { text: "My Bookings", onPress: () => navigation.navigate("MyBookings") },
        ]);
      } else if (!handleKycError(err, "book a ride", () => navigation.navigate("Profile"))) {
        Alert.alert("Booking nahi hui", data?.message ?? err.message);
      }
    } finally {
      setBooking(false);
    }
  }

  if (!ride) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const driver = ride.driverId as User;
  const vehicle = ride.vehicleId as Vehicle;
  const isBike = vehicle?.type === "BIKE";
  const points = ridePickupPoints(ride);
  const selected = points.find((p) => pointKey(p._id) === selectedKey);
  const stops = stopsOf(ride);
  const pickupFares = selectedKey ? stops.fares[selectedKey] ?? {} : null;
  // Drops after the chosen pickup (or anywhere reachable, before one is chosen).
  const dropChoices = stops.drops.filter((d) =>
    pickupFares ? pickupFares[d.key] != null : Object.values(stops.fares).some((f) => f[d.key] != null)
  );
  const dropStop = dropChoices.find((d) => d.key === dropKey);
  const fare = selectedKey && dropKey ? stops.fares[selectedKey]?.[dropKey] : undefined;
  const cheapestTo = (key: string) => {
    const all = Object.values(stops.fares)
      .map((f) => f[key])
      .filter((n): n is number => n != null);
    return all.length ? Math.min(...all) : undefined;
  };
  // The chosen drop on the map, drawn dark. The destination has its own dot.
  const dropPin =
    dropStop && dropStop.kind !== "end"
      ? [
          {
            key: `drop:${dropStop.key}`,
            coordinate: { latitude: dropStop.lat, longitude: dropStop.lng },
            label: "Utro",
            title: dropStop.name,
            description: "Yahan utroge",
            tone: "drop" as const,
          },
        ]
      : [];
  const fromLL = toLatLng(ride.from);
  const toLL = toLatLng(ride.to);

  // How far the passenger rides, for showing the fare's working. Only an
  // up-to-date server sends route positions.
  const pickupStop = stops.pickups.find((p) => p.key === selectedKey);
  const kmFrom = (d: RideStop) =>
    pickupStop?.alongKm != null && d.alongKm != null ? Math.max(0, Math.round((d.alongKm - pickupStop.alongKm) * 10) / 10) : null;
  const tripKm = dropStop ? kmFrom(dropStop) : null;
  const totalKm = stops.totalKm ?? null;
  const share = tripKm != null && totalKm ? Math.min(100, Math.round((tripKm / totalKm) * 100)) : null;
  // The fare is the share of the full price, unless the minimum fare applies.
  // The distance share of the seat price, from the exact km (not the
  // rounded %), so it matches what the server charges.
  const shareFare = tripKm != null && totalKm ? Math.round((ride.pricePerSeat * Math.min(tripKm, totalKm)) / totalKm) : null;
  const minFareApplied = fare != null && shareFare != null && fare > shareFare + 5;

  return (
    <View style={styles.screen}>
      <KeyboardScroll contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.connector} />
          <View style={styles.routeRow}>
            <View style={[styles.pinBadge, { backgroundColor: colors.accentTint }]}>
              <PinIcon size={14} color={colors.accentDark} />
            </View>
            <Text style={styles.placeName}>{ride.from.name}</Text>
          </View>
          <View style={{ height: 22 }} />
          <View style={styles.routeRow}>
            <View style={[styles.pinBadge, { backgroundColor: colors.ink100 }]}>
              <PinIcon size={14} color={colors.ink700} />
            </View>
            <Text style={styles.placeName}>{ride.to.name}</Text>
          </View>
          <View style={styles.hr} />
          <View style={styles.metaRow}>
            <CalendarIcon size={14} color={colors.ink400} />
            <Text style={styles.metaText}>
              {new Date(ride.departureAt).toLocaleDateString([], { day: "numeric", month: "short" })} ·{" "}
              {new Date(ride.departureAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <StepTitle n={1} title="Kahan se baithoge?" done={!!selected} sub="Driver ka pickup point chuno" />
          <RideMap
            preview
            style={styles.map}
            from={fromLL}
            to={toLL}
            route={routeLine(ride.routePolyline, fromLL, toLL)}
            points={[
              ...points
                .map((p, i) => ({
                  key: pointKey(p._id),
                  coordinate: toLatLng(p),
                  label: String(i + 1),
                  title: p.name,
                  description: formatTime(pickupTime(ride.departureAt, p.offsetMin)),
                }))
                .filter((p) => `drop:${p.key}` !== dropPin[0]?.key),
              ...dropPin,
            ]}
            selectedKey={selectedKey}
            onSelect={(key) => {
              if (!key.startsWith("drop:")) choosePickup(key);
            }}
          />
          {points.map((p, i) => {
            const key = pointKey(p._id);
            const active = key === selectedKey;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.pointRow, active && styles.pointRowActive]}
                onPress={() => choosePickup(key)}
                activeOpacity={0.8}
              >
                <View style={[styles.radio, active && styles.radioActive]}>
                  {active && <View style={styles.radioDot} />}
                </View>
                <View style={[styles.pointNum, active && styles.pointNumActive]}>
                  <Text style={[styles.pointNumText, active && styles.pointNumTextActive]}>{i + 1}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.pointName} numberOfLines={2}>
                    {p.name}
                  </Text>
                  <Text style={styles.pointMeta} numberOfLines={2}>
                    {formatTime(pickupTime(ride.departureAt, p.offsetMin))}
                    {p.note ? ` · ${p.note}` : ""}
                  </Text>
                  {active && (
                    <TouchableOpacity onPress={() => openDirections(p)} hitSlop={6}>
                      <Text style={styles.directions}>Directions kholo ↗</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {dropStop && stops.fares[key]?.[dropStop.key] != null && (
                  <View style={styles.fareCol}>
                    <Text style={styles.pointFare}>₹{stops.fares[key][dropStop.key]}</Text>
                    <Text style={styles.fareKm} numberOfLines={1}>
                      {dropStop.name.split(",")[0].slice(0, 14)} tak
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            );
          })}
          <Text style={styles.pointHint}>
            Driver sirf inhi points par rukega, aur har point par {ride.waitMin ?? 3} min tak wait karega. Time se 5 min pehle pahunchna. Driver aate hi app aapko notification bhejega, call karne ki zaroorat nahi.
          </Text>
        </View>

        <View style={styles.card}>
          <StepTitle n={2} title="Kahan utroge?" done={!!dropStop} sub="Jahan utroge, kiraya wahin tak ka lagega" />
          {dropChoices.length === 0 ? (
            <Text style={styles.pointHint}>Is pickup ke baad route par koi drop point nahi hai. Pehle wala pickup chuno.</Text>
          ) : (
            dropChoices.map((d) => {
              const active = d.key === dropKey;
              const price = pickupFares ? pickupFares[d.key] : cheapestTo(d.key);
              return (
                <TouchableOpacity
                  key={d.key}
                  style={[styles.pointRow, active && styles.dropRowActive]}
                  onPress={() => setDropKey(d.key)}
                  activeOpacity={0.8}
                >
                  <View style={[styles.radio, active && styles.radioDrop]}>
                    {active && <View style={[styles.radioDot, styles.radioDotDrop]} />}
                  </View>
                  <View style={[styles.dropIcon, active && styles.dropIconActive]}>
                    <PinIcon size={12} color={active ? colors.white : colors.ink700} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pointName} numberOfLines={2}>
                      {d.name}
                    </Text>
                    <Text style={styles.pointMeta} numberOfLines={1}>
                      {dropSub(d, ride.departureAt, kmFrom(d))}
                    </Text>
                  </View>
                  {price != null && (
                    <View style={styles.fareCol}>
                      <Text style={styles.dropFare}>
                        {pickupFares ? "" : "se "}₹{price}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })
          )}
          <Text style={styles.pointHint}>Kiraya utni hi doori ka lagega jitna aap safar karoge.</Text>
        </View>

        <View style={[styles.card, fare != null && styles.tripCard]}>
          <Text style={styles.label}>Aapki trip</Text>
          {fare != null && selected && dropStop ? (
            <>
              <View style={styles.timeline}>
                <View style={styles.timelineRail}>
                  <View style={[styles.timelineDot, { backgroundColor: colors.accent }]} />
                  <View style={styles.timelineLine} />
                  <View style={[styles.timelineDot, { backgroundColor: colors.ink900 }]} />
                </View>
                <View style={{ flex: 1, gap: 14 }}>
                  <View>
                    <Text style={styles.timelineKicker}>
                      Pickup · {formatTime(pickupTime(ride.departureAt, selected.offsetMin))}
                    </Text>
                    <Text style={styles.timelinePlace} numberOfLines={2}>
                      {selected.name}
                    </Text>
                  </View>
                  {tripKm != null && <Text style={styles.timelineKm}>{tripKm} km safar</Text>}
                  <View>
                    <Text style={styles.timelineKicker}>Drop</Text>
                    <Text style={styles.timelinePlace} numberOfLines={2}>
                      {dropStop.name}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.hr} />
              <View style={styles.billRow}>
                <Text style={styles.billLabel}>Poori ride{totalKm ? ` (${totalKm} km)` : ""}</Text>
                <Text style={styles.billValue}>₹{ride.pricePerSeat}</Text>
              </View>
              {share != null && share < 100 && (
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>
                    Aapka hissa ({tripKm} km · {share}%)
                  </Text>
                  <Text style={styles.billValue}>₹{minFareApplied || fare == null ? shareFare : fare}</Text>
                </View>
              )}
              {minFareApplied && (
                <View style={styles.billRow}>
                  <Text style={styles.billLabel}>Minimum kiraya laga</Text>
                  <Text style={styles.billValue}>₹{fare}</Text>
                </View>
              )}
              <View style={[styles.billRow, styles.billTotal]}>
                <Text style={styles.billTotalLabel}>Aapka kiraya / seat</Text>
                <Text style={styles.billTotalValue}>₹{fare}</Text>
              </View>
              {fare < ride.pricePerSeat && (
                <View style={styles.saveChip}>
                  <Text style={styles.saveChipText}>Poori ride se ₹{ride.pricePerSeat - fare} kam</Text>
                </View>
              )}
              <Text style={styles.priceNote}>
                Driver ko bhi yahi kiraya aur aapka drop point dikhega. {ride.seatsLeft} / {ride.seatsTotal} seats khaali.
              </Text>
            </>
          ) : (
            <Text style={styles.priceNote}>
              {!selected ? "Pehle pickup point chuno." : "Ab drop point chuno."} Uske baad yahan aapki trip aur kiraya ka poora hisaab
              dikhega.
            </Text>
          )}
        </View>

        <View style={styles.card}>
          <View style={styles.driverHeaderRow}>
            <Text style={[styles.label, { marginBottom: 0 }]}>Driver</Text>
            <TouchableOpacity onPress={() => setShowActions(true)} hitSlop={8}>
              <DotsIcon size={16} color={colors.ink400} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.driverRow}
            activeOpacity={0.7}
            disabled={!driver?._id}
            onPress={() => driver?._id && navigation.navigate("UserProfile", { userId: driver._id, name: driver.name })}
            accessibilityLabel={`View ${driver?.name ?? "driver"}'s profile and reviews`}
          >
            <View style={styles.driverAvatar}>
              <Text style={styles.driverAvatarText}>{(driver?.name ?? "?").charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={styles.driverNameRow}>
                <Text style={styles.driverName}>{driver?.name}</Text>
                {driver?.isVerified && <ShieldCheckIcon size={14} color={colors.accent} />}
              </View>
              <View style={styles.ratingRow}>
                <StarIcon size={13} />
                <Text style={styles.ratingText}>
                  {driver?.ratingCount
                    ? `${driver.avgRating.toFixed(1)} · ${driver.ratingCount} review${driver.ratingCount === 1 ? "" : "s"}`
                    : "New driver · No reviews yet"}
                </Text>
              </View>
              <Text style={styles.profileLink}>View profile & reviews</Text>
            </View>
            <ChevronRightIcon />
          </TouchableOpacity>
        </View>

        <UserActionsSheet
          visible={showActions}
          onClose={() => setShowActions(false)}
          targetUserId={driver?._id}
          targetName={driver?.name}
        />

        <View style={styles.card}>
          <Text style={styles.label}>Vehicle</Text>
          <View style={styles.vehicleRow}>
            <View style={[styles.vehicleBadge, { backgroundColor: isBike ? colors.amberTint : colors.accentTint }]}>
              {isBike ? <BikeIcon size={21} color={colors.amberDark} /> : <CarIcon size={21} color={colors.accentDark} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.vehicleName}>
                {vehicle?.make} {vehicle?.model} · {vehicle?.color}
              </Text>
              <View style={styles.vehicleMetaRow}>
                <Text style={styles.plateChip}>{vehicle?.plateNo}</Text>
                <View style={styles.seatRow}>
                  <SeatIcon size={13} color={colors.ink400} />
                  <Text style={styles.seatText}>{vehicle?.seats} seats</Text>
                </View>
              </View>
            </View>
          </View>
        </View>

      </KeyboardScroll>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, spacing.xxl) }]}>
        {fare != null && selected && dropStop ? (
          <View style={styles.barSummary}>
            <Text style={styles.barFare}>
              ₹{fare}
              <Text style={styles.barUnit}> / seat</Text>
            </Text>
            <Text style={styles.barRoute} numberOfLines={1}>
              {selected.name} → {dropStop.name}
            </Text>
          </View>
        ) : null}
        <TouchableOpacity
          style={[styles.button, fare != null && styles.buttonCompact, fare == null && styles.buttonDisabled]}
          onPress={book}
          disabled={booking}
        >
          {booking ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.buttonText}>
              {!selected
                ? "① Pickup point chuno"
                : fare == null
                ? "② Drop point chuno"
                : ride.approval === "auto"
                ? "Book karo"
                : "Request bhejo"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

// A numbered booking step; turns into a tick once it's done.
function StepTitle({ n, title, sub, done }: { n: number; title: string; sub: string; done: boolean }) {
  return (
    <View style={styles.step}>
      <View style={[styles.stepNum, done && styles.stepNumDone]}>
        <Text style={[styles.stepNumText, done && styles.stepNumTextDone]}>{done ? "✓" : n}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepSub}>{sub}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md },
  stepNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink300,
    alignItems: "center",
    justifyContent: "center",
  },
  stepNumDone: { backgroundColor: colors.accent, borderColor: colors.accent },
  stepNumText: { fontFamily: fonts.extrabold, fontSize: 12.5, color: colors.ink500 },
  stepNumTextDone: { color: colors.white },
  stepTitle: { fontFamily: fonts.extrabold, fontSize: 15.5, color: colors.ink900 },
  stepSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 1 },
  fareCol: { alignItems: "flex-end" },
  fareKm: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink500, marginTop: 1 },
  tripCard: { borderColor: colors.accent, borderWidth: 1.5 },
  timeline: { flexDirection: "row", gap: spacing.md },
  timelineRail: { alignItems: "center", paddingTop: 4, paddingBottom: 4 },
  timelineDot: { width: 12, height: 12, borderRadius: 6 },
  timelineLine: { flex: 1, width: 2, backgroundColor: colors.ink200, marginVertical: 3 },
  timelineKicker: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  timelinePlace: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900, marginTop: 1 },
  timelineKm: {
    alignSelf: "flex-start",
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.ink700,
    backgroundColor: colors.ink100,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    overflow: "hidden",
  },
  billRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 4 },
  billLabel: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink500 },
  billValue: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  billTotal: { borderTopWidth: 1, borderTopColor: colors.border, borderStyle: "dashed", marginTop: 6, paddingTop: 10 },
  billTotalLabel: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.ink900 },
  billTotalValue: { fontFamily: fonts.extrabold, fontSize: 22, color: colors.accentDark },
  saveChip: {
    alignSelf: "flex-start",
    backgroundColor: colors.accentTint,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    marginTop: 8,
  },
  saveChipText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  barSummary: { flex: 1, marginRight: spacing.md },
  barFare: { fontFamily: fonts.extrabold, fontSize: 21, color: colors.ink900 },
  barUnit: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500 },
  barRoute: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 1 },
  buttonCompact: { flex: 0, paddingHorizontal: 26 },
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  container: { padding: spacing.xl, gap: spacing.md, paddingBottom: 130 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    position: "relative",
    ...shadow.card,
  },
  connector: {
    position: "absolute",
    left: 33,
    top: 38,
    bottom: 38,
    width: 0,
    borderLeftWidth: 2,
    borderLeftColor: colors.ink200,
    borderStyle: "dashed",
  },
  routeRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  pinBadge: { width: 28, height: 28, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  placeName: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  map: { height: 220, marginBottom: spacing.sm },
  pointRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  pointRowActive: { borderColor: colors.accent, backgroundColor: colors.accentTint },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.ink300,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { borderColor: colors.accent },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  pointNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  pointNumActive: { backgroundColor: colors.accent },
  pointNumText: { fontFamily: fonts.extrabold, fontSize: 11, color: colors.accentDark },
  pointNumTextActive: { color: colors.white },
  pointName: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  pointMeta: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 1 },
  pointFare: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.accentDark },
  dropRowActive: { borderColor: colors.ink900, backgroundColor: colors.ink100 },
  radioDrop: { borderColor: colors.ink900 },
  radioDotDrop: { backgroundColor: colors.ink900 },
  dropIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.ink100,
    alignItems: "center",
    justifyContent: "center",
  },
  dropIconActive: { backgroundColor: colors.ink900 },
  dropFare: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.ink900 },
  tripLine: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 },
  tripDot: { width: 8, height: 8, borderRadius: 4 },
  tripText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink700 },
  directions: { fontFamily: fonts.bold, fontSize: 12, color: colors.blue, marginTop: 4 },
  pointHint: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: spacing.md },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500 },
  label: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.md,
  },
  driverHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  driverRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  driverAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  driverAvatarText: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.white },
  driverNameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  driverName: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink900 },
  ratingRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  profileLink: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark, marginTop: 4 },
  ratingText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink500 },
  vehicleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  vehicleBadge: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  vehicleName: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  vehicleMetaRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: 4 },
  plateChip: {
    fontFamily: fonts.extrabold,
    fontSize: 11,
    letterSpacing: 0.4,
    color: colors.ink700,
    backgroundColor: colors.ink100,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  seatRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  seatText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500 },
  priceRow: { flexDirection: "row", alignItems: "baseline", gap: 5 },
  price: { fontFamily: fonts.extrabold, fontSize: 22, color: colors.accentDark },
  priceUnit: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink500 },
  priceNote: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 6 },
  bottomBar: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.xl,
    paddingBottom: spacing.xxl,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
  },
  button: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
    borderRadius: radii.lg,
    paddingVertical: 16,
    ...shadow.button,
  },
  buttonDisabled: { backgroundColor: colors.ink300, shadowOpacity: 0, elevation: 0 },
  buttonText: { color: colors.white, fontFamily: fonts.bold, fontSize: 15 },
});
