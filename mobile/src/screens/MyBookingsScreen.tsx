import React, { useCallback, useState } from "react";
import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import EmptyState from "../components/EmptyState";
import { TicketIcon, ChatIcon, CheckIcon, ClockIcon, DotsIcon, FlagIcon, PinIcon, StarIcon, XIcon } from "../components/icons";
import { formatTime, liveTripAvailable, liveTripOpen, openDirections, pickupTime } from "../utils/geo";
import UserActionsSheet from "../components/UserActionsSheet";
import { CallButton, useContactActions } from "../components/ContactActions";
import UnreadBadge from "../components/UnreadBadge";
import { useUnread } from "../context/UnreadContext";
import CancelSheet, { CancelPayload } from "../components/CancelSheet";
import CancellationInfo from "../components/CancellationInfo";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Booking, BookingStatus, Ride, User } from "../types";
import { keyboardAwareScroll } from "../components/KeyboardAware";

type Props = NativeStackScreenProps<RootStackParamList, "MyBookings">;

const STATUS_META: Record<BookingStatus, { label: string; bg: string; fg: string; icon: (c: string) => React.ReactNode }> = {
  pending: { label: "Pending", bg: colors.amberTint, fg: "#92610C", icon: (c) => <ClockIcon size={10} color={c} /> },
  confirmed: { label: "Confirmed", bg: colors.accentTint, fg: colors.accentDark, icon: (c) => <CheckIcon size={10} color={c} /> },
  rejected: { label: "Rejected", bg: colors.dangerTint, fg: colors.dangerDark, icon: (c) => <XIcon size={10} color={c} /> },
  cancelled: { label: "Cancelled", bg: colors.dangerTint, fg: colors.dangerDark, icon: (c) => <XIcon size={10} color={c} /> },
  completed: { label: "Completed", bg: colors.ink100, fg: colors.ink700, icon: (c) => <FlagIcon size={10} color={c} /> },
};

// Chat opens once the booking is confirmed; afterwards it stays readable.
const CHATTABLE: BookingStatus[] = ["confirmed", "completed"];
const CANCELLABLE: BookingStatus[] = ["pending", "confirmed"];

function when(date?: string) {
  return date ? new Date(date).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
}

// A booking can be cancelled at any time until its ride is over.
function canCancel(b: Booking) {
  const ride = b.rideId as Ride | undefined;
  return CANCELLABLE.includes(b.status) && !!ride && !["completed", "cancelled", "expired"].includes(ride.status);
}

export default function MyBookingsScreen({ navigation }: Props) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "error" | "done">("loading");
  const [actionsFor, setActionsFor] = useState<Booking | null>(null);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const unread = useUnread();
  const contact = useContactActions();

  const load = useCallback(() => {
    api
      .get("/bookings/mine")
      .then(({ data }) => {
        setBookings(data);
        setLoadState("done");
      })
      // Keep what is on screen if a refresh fails; only an empty screen shows the error.
      .catch(() => setLoadState((s) => (s === "done" ? s : "error")));
  }, []);
  useRefreshOnFocus(load);

  async function confirmCancel(payload: CancelPayload) {
    if (!cancelling) return;
    const { data } = await api.patch(`/bookings/${cancelling._id}/cancel`, payload);
    // Keep the populated ride/driver; take the new status and reason.
    setBookings((list) => list.map((b) => (b._id === data._id ? { ...b, status: data.status, cancellation: data.cancellation } : b)));
    setCancelling(null);
    load();
  }

  const cancelRide = cancelling?.rideId as Ride | undefined;

  if (bookings.length === 0) {
    return (
      <EmptyState
        state={loadState === "done" ? "empty" : loadState}
        icon={<TicketIcon size={28} color={colors.accentDark} />}
        title="Abhi koi trip nahi hai"
        text="Jab aap koi ride book karoge, woh yahan dikhegi: driver, pickup ki jagah aur time ke saath."
        actionLabel="Ride dhoondho"
        onAction={() => navigation.navigate("Search")}
        onRetry={() => {
          setLoadState("loading");
          load();
        }}
      />
    );
  }

  return (
    <>
      <FlatList
        renderScrollComponent={keyboardAwareScroll}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        data={bookings}
        keyExtractor={(b) => b._id}
        renderItem={({ item }) => {
          const ride = item.rideId as Ride | undefined;
          const driver = item.driverId as User | undefined;
          const meta = STATUS_META[item.status];
          return (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.route} numberOfLines={1}>
                  {ride?.from?.name} → {ride?.to?.name}
                </Text>
                <View style={[styles.pill, { backgroundColor: meta.bg }]}>
                  {meta.icon(meta.fg)}
                  <Text style={[styles.pillText, { color: meta.fg }]}>{meta.label}</Text>
                </View>
              </View>
              <Text style={styles.meta}>
                {when(ride?.departureAt)}
                {driver?.name ? " · " : ""}
                {driver?.name ? (
                  <Text
                    style={styles.nameLink}
                    onPress={() => driver?._id && navigation.navigate("UserProfile", { userId: driver._id, name: driver.name })}
                  >
                    {driver.name}
                  </Text>
                ) : null}
                {driver?.ratingCount ? (
                  <Text>
                    {"  "}
                    <Text style={styles.star}>★</Text> {driver.avgRating.toFixed(1)}
                  </Text>
                ) : null}
              </Text>

              {item.pickup?.loc?.coordinates && ["pending", "confirmed"].includes(item.status) && (
                <View style={styles.pickupBox}>
                  <PinIcon size={15} color={colors.accentDark} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.pickupLabel}>
                      Pickup
                      {(() => {
                        const pt = ride?.pickupPoints?.find((p) => p._id === item.pickupPointId);
                        return pt && ride?.departureAt ? ` · ${formatTime(pickupTime(ride.departureAt, pt.offsetMin))}` : "";
                      })()}
                    </Text>
                    <Text style={styles.pickupName} numberOfLines={2}>
                      {item.pickup.name}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.directionsBtn} onPress={() => openDirections(item.pickup!)}>
                    <Text style={styles.directionsText}>Directions</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.dropRow}>
                <View style={styles.dropDot} />
                <Text style={styles.dropText} numberOfLines={1}>
                  Drop: {item.drop?.name || ride?.to?.name}
                </Text>
                <Text style={styles.fareText}>
                  ₹{item.amount}
                  {item.seats > 1 ? ` · ${item.seats} seats` : ""}
                </Text>
              </View>

              {item.status === "confirmed" && ride?._id && liveTripAvailable(ride.departureAt, ride.status) && (
                <TouchableOpacity style={styles.liveBtn} onPress={() => navigation.navigate("LiveTrip", { rideId: ride._id })}>
                  {liveTripOpen(ride.departureAt) && <View style={styles.liveDot} />}
                  <Text style={styles.liveText}>
                    {liveTripOpen(ride.departureAt) ? "Live: driver kahan hai, dekho" : "Live trip (departure se 30 min pehle shuru)"}
                  </Text>
                </TouchableOpacity>
              )}

              {item.status === "cancelled" && <CancellationInfo cancellation={item.cancellation} viewer="passenger" />}

              <View style={styles.hr} />
              <View style={styles.footerRow}>
                {canCancel(item) ? (
                  <TouchableOpacity style={styles.footerLink} onPress={() => setCancelling(item)} hitSlop={6}>
                    <XIcon size={12} color={colors.danger} />
                    <Text style={styles.cancelText}>{item.status === "pending" ? "Request wapas lo" : "Booking cancel karo"}</Text>
                  </TouchableOpacity>
                ) : item.status === "completed" && item.ratedByMe ? (
                  <View style={styles.footerLink}>
                    <CheckIcon size={12} color={colors.ink500} />
                    <Text style={styles.ratedText}>Rating di</Text>
                  </View>
                ) : item.status === "completed" ? (
                  <TouchableOpacity
                    style={styles.footerLink}
                    onPress={() => navigation.navigate("RateTrip", { bookingId: item._id, rateeName: driver?.name })}
                  >
                    <StarIcon size={13} />
                    <Text style={styles.rateText}>Driver ko rating do</Text>
                  </TouchableOpacity>
                ) : (
                  <View />
                )}
                <View style={styles.footerActions}>
                  {item.status === "confirmed" && (
                    <CallButton
                      onPress={() => contact.call(item._id, driver?.name)}
                      loading={contact.loadingId === item._id}
                    />
                  )}
                  {CHATTABLE.includes(item.status) && (
                    <TouchableOpacity
                      style={styles.iconBtn}
                      onPress={() => navigation.navigate("Chat", { bookingId: item._id, otherUserName: driver?.name })}
                    >
                      <ChatIcon size={16} color={colors.blue} />
                      <UnreadBadge count={unread.byBooking[item._id] ?? 0} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={styles.iconBtn} onPress={() => setActionsFor(item)} hitSlop={6}>
                    <DotsIcon size={16} color={colors.ink400} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          );
        }}
      />

      <CancelSheet
        visible={!!cancelling}
        kind="passenger"
        title={cancelling?.status === "pending" ? "Booking request wapas lo" : "Booking cancel karo"}
        summary={`${cancelRide?.from?.name ?? ""} → ${cancelRide?.to?.name ?? ""} · ${when(cancelRide?.departureAt)}`}
        departureAt={cancelRide?.departureAt ?? new Date().toISOString()}
        impacts={
          cancelling?.status === "pending"
            ? ["Aapki request wapas le li jayegi aur driver ko bata diya jayega."]
            : [
                `Driver ko turant notification jayega aur aapki ${cancelling?.seats ?? 1} seat doosron ke liye khul jayegi.`,
                "Payment hua tha to refund shuru ho jayega.",
                "Is ride par aapki live location share hona band ho jayegi.",
              ]
        }
        audience="Driver"
        confirmLabel={cancelling?.status === "pending" ? "Request wapas lo" : "Booking cancel karo"}
        onClose={() => setCancelling(null)}
        onConfirm={confirmCancel}
      />

      {contact.sheet}
      <UserActionsSheet
        visible={!!actionsFor}
        onClose={() => setActionsFor(null)}
        targetUserId={((actionsFor?.driverId as User)?._id ?? (actionsFor?.driverId as string)) || ""}
        targetName={(actionsFor?.driverId as User)?.name}
        bookingId={actionsFor?._id}
      />
    </>
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.bg },
  listContent: { padding: spacing.xl },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.bg },
  emptyText: { fontFamily: fonts.semibold, color: colors.ink500 },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  route: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink900, flexShrink: 1 },
  pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 5, paddingHorizontal: 10, borderRadius: radii.pill },
  pillText: { fontFamily: fonts.extrabold, fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.3 },
  meta: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 6 },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  footerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  footerLink: { flexDirection: "row", alignItems: "center", gap: 6 },
  dropRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },
  dropDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink900, marginLeft: 4 },
  dropText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink700 },
  fareText: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.accentDark },
  cancelText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.danger },
  ratedText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500 },
  nameLink: { color: colors.accentDark, textDecorationLine: "underline" },
  star: { color: colors.amber },
  rateText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
  footerActions: { flexDirection: "row", gap: spacing.md, marginLeft: "auto" },
  iconBtn: { padding: 2 },
  pickupBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.accentTint,
  },
  pickupLabel: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.accentDark, textTransform: "uppercase", letterSpacing: 0.3 },
  pickupName: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink900, marginTop: 1 },
  directionsBtn: { paddingVertical: 7, paddingHorizontal: 11, borderRadius: 10, backgroundColor: colors.surface },
  directionsText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.blue },
  liveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.ink900,
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#3DDC97" },
  liveText: { fontFamily: fonts.bold, fontSize: 13, color: colors.white },
});
