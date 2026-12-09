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
import { BikeIcon, CalendarIcon, CarIcon, DotsIcon, PinIcon, SeatIcon, ShieldCheckIcon, StarIcon } from "../components/icons";
import UserActionsSheet from "../components/UserActionsSheet";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { placeLat, placeLng, Ride, User, Vehicle } from "../types";
import RideMap from "../components/RideMap";
import { formatTime, openDirections, pickupTime, ridePickupPoints, routeLine, toLatLng } from "../utils/geo";

type Props = NativeStackScreenProps<RootStackParamList, "RideDetail">;

const pointKey = (id: string) => id || "start";

export default function RideDetailScreen({ route }: Props) {
  const { rideId, preferPickupId } = route.params;
  const insets = useSafeAreaInsets();
  const [ride, setRide] = useState<Ride | null>(null);
  const [booking, setBooking] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    api.get(`/rides/${rideId}`).then(({ data }: { data: Ride }) => {
      setRide(data);
      const points = ridePickupPoints(data);
      // Pre-select the point nearest to where they searched from, if known.
      const preferred = preferPickupId && points.find((p) => p._id === preferPickupId);
      if (preferred) setSelectedKey(pointKey(preferred._id));
      else if (points.length === 1) setSelectedKey(pointKey(points[0]._id));
    });
  }, [rideId]);

  // The passenger boards at one of the driver's pickup points and rides to
  // the end of the route.
  async function book() {
    if (!ride) return;
    const point = ridePickupPoints(ride).find((p) => pointKey(p._id) === selectedKey);
    if (!point) {
      Alert.alert("Pickup point chuno", "Map ya list me se woh jagah chuno jahan aap driver se miloge.");
      return;
    }
    setBooking(true);
    try {
      const { data } = await api.post("/bookings", {
        rideId,
        seats: 1,
        pickupPointId: point._id || undefined,
        pickup: { name: point.name, lat: point.loc.coordinates[1], lng: point.loc.coordinates[0] },
        drop: { name: ride.to.name, lat: placeLat(ride.to), lng: placeLng(ride.to) },
      });
      const when = formatTime(pickupTime(ride.departureAt, point.offsetMin));
      Alert.alert(
        data.status === "confirmed" ? "Booking confirmed!" : "Request bheji gayi",
        (data.status === "confirmed"
          ? "Aapki seat confirm ho gayi hai."
          : "Driver approve karega to confirm hogi.") +
          `\n\nPickup: ${point.name}, ${when}. Time se 5 minute pehle pahunch jaana, driver ${ride.waitMin ?? 3} min tak rukega. ` +
          "Driver aane se pehle aur pahunchte hi app notification bhejega, call karne ki zaroorat nahi."
      );
    } catch (err: any) {
      Alert.alert("Booking failed", err?.response?.data?.message ?? err.message);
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
  const fare = selected?.fare ?? ride.pricePerSeat;
  const fromLL = toLatLng(ride.from);
  const toLL = toLatLng(ride.to);

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container}>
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
          <Text style={styles.label}>Kahan miloge? Pickup point chuno</Text>
          <RideMap
            preview
            style={styles.map}
            from={fromLL}
            to={toLL}
            route={routeLine(ride.routePolyline, fromLL, toLL)}
            points={points.map((p, i) => ({
              key: pointKey(p._id),
              coordinate: toLatLng(p),
              label: String(i + 1),
              title: p.name,
              description: formatTime(pickupTime(ride.departureAt, p.offsetMin)),
            }))}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
          />
          {points.map((p, i) => {
            const key = pointKey(p._id);
            const active = key === selectedKey;
            return (
              <TouchableOpacity
                key={key}
                style={[styles.pointRow, active && styles.pointRowActive]}
                onPress={() => setSelectedKey(key)}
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
                <Text style={styles.pointFare}>₹{p.fare ?? ride.pricePerSeat}</Text>
              </TouchableOpacity>
            );
          })}
          <Text style={styles.pointHint}>
            Driver sirf inhi points par rukega, aur har point par {ride.waitMin ?? 3} min tak wait karega. Time se 5 min pehle pahunchna. Driver aate hi app aapko notification bhejega, call karne ki zaroorat nahi.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.driverHeaderRow}>
            <Text style={[styles.label, { marginBottom: 0 }]}>Driver</Text>
            <TouchableOpacity onPress={() => setShowActions(true)} hitSlop={8}>
              <DotsIcon size={16} color={colors.ink400} />
            </TouchableOpacity>
          </View>
          <View style={styles.driverRow}>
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
                  {driver?.avgRating?.toFixed(1) ?? "—"} · {driver?.ratingCount ?? 0} reviews
                </Text>
              </View>
            </View>
          </View>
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

        <View style={styles.card}>
          <Text style={styles.label}>Price</Text>
          <View style={styles.priceRow}>
            <Text style={styles.price}>₹{ride.pricePerSeat}</Text>
            <Text style={styles.priceUnit}>/ seat</Text>
          </View>
          <Text style={styles.priceNote}>
            {ride.seatsLeft} of {ride.seatsTotal} seats available · fare may vary by pickup/drop
          </Text>
        </View>
      </ScrollView>

      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, spacing.xxl) }]}>
        <TouchableOpacity style={[styles.button, !selected && styles.buttonDisabled]} onPress={book} disabled={booking}>
          {booking ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.buttonText}>
              {!selected ? "Pickup point chuno" : `${ride.approval === "auto" ? "Book Now" : "Request to Book"} · ₹${fare}`}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
  },
  button: {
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
