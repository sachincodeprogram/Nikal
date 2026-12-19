import { useRefreshOnFocus } from "../utils/useRefreshOnFocus";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useCallback, useState } from "react";
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { api } from "../api/client";
import { CalendarIcon, CarIcon, ChatIcon, CheckIcon, ClockIcon, DotsIcon, PinIcon, StarIcon, XIcon } from "../components/icons";
import EmptyState from "../components/EmptyState";
import UserActionsSheet from "../components/UserActionsSheet";
import { CallButton, useContactActions } from "../components/ContactActions";
import UnreadBadge from "../components/UnreadBadge";
import { useUnread } from "../context/UnreadContext";
import CancelSheet, { CancelPayload } from "../components/CancelSheet";
import CancellationInfo from "../components/CancellationInfo";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Booking, PickupPoint, Ride, User, rideTemplate } from "../types";
import RideMap from "../components/RideMap";
import {
  formatTime,
  liveTripAvailable,
  liveTripOpen,
  openDirections,
  pickupTime,
  ridePickupPoints,
  routeLine,
  toLatLng,
} from "../utils/geo";
import { keyboardAwareScroll } from "../components/KeyboardAware";
import { canCompleteTrip, confirmCompleteTrip } from "../utils/completeTrip";

type Props = NativeStackScreenProps<RootStackParamList, "DriverRides">;

type RideWithBookings = Ride & { bookings: Booking[] };
type CancelTarget = { ride: RideWithBookings; booking?: Booking };

function when(date: string) {
  return new Date(date).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function seatsText(n: number) {
  return `${n} seat${n === 1 ? "" : "s"}`;
}

const OPEN_RIDE = ["active", "full", "started"];
// Rides that are over: the driver can publish the same ride again on new dates.
const ENDED_RIDE = ["completed", "expired", "cancelled"];

// Index of the pickup point a booking boards at. Bookings made before pickup
// points existed have no pickupPointId and board at the start (point 0).
function pointIndexOf(points: PickupPoint[], booking: Booking) {
  const i = points.findIndex((p) => p._id && p._id === booking.pickupPointId);
  return i >= 0 ? i : 0;
}

function PickupPlan({ ride }: { ride: RideWithBookings }) {
  const [showMap, setShowMap] = useState(false);
  const points = ridePickupPoints(ride);
  const active = (ride.bookings ?? []).filter((b) => b.status === "confirmed" || b.status === "pending");
  const byPoint = points.map((_, i) => active.filter((b) => pointIndexOf(points, b) === i));
  const fromLL = toLatLng(ride.from);
  const toLL = toLatLng(ride.to);

  // Where each passenger gets off, grouped by place. Bookings from before
  // drop points existed go to the end of the route.
  const dropGroups = new Map<string, Booking[]>();
  for (const b of active) {
    const name = b.drop?.name || ride.to.name;
    dropGroups.set(name, [...(dropGroups.get(name) ?? []), b]);
  }
  const drops = [...dropGroups.entries()].map(([name, bookings]) => ({ name, bookings }));

  // One entry per person (and per confirmed/request state), seats added up,
  // so a passenger with several bookings isn't listed again and again.
  const who = (list: Booking[]) => {
    const groups = new Map<string, { name: string; seats: number; pending: boolean }>();
    for (const b of list) {
      const user = b.passengerId as User;
      const pending = b.status === "pending";
      const key = `${user?._id ?? b._id}:${pending}`;
      const g = groups.get(key);
      if (g) g.seats += b.seats;
      else groups.set(key, { name: user?.name ?? "Passenger", seats: b.seats, pending });
    }
    return [...groups.values()].map((g) => `${g.name} (${g.seats})${g.pending ? " · request" : ""}`).join(", ");
  };

  return (
    <>
      <View style={styles.hr} />
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionLabel, { marginBottom: 0 }]}>Pickup plan</Text>
        <TouchableOpacity onPress={() => setShowMap((v) => !v)} hitSlop={8}>
          <Text style={styles.linkText}>{showMap ? "Map band karo" : "Map par dekho"}</Text>
        </TouchableOpacity>
      </View>

      {showMap && (
        <RideMap
          preview
          style={styles.map}
          from={fromLL}
          to={toLL}
          route={routeLine(ride.routePolyline, fromLL, toLL)}
          points={points.map((p, i) => ({
            key: String(i),
            coordinate: toLatLng(p),
            label: byPoint[i].length ? `${i + 1} (${byPoint[i].reduce((n, b) => n + b.seats, 0)})` : String(i + 1),
            title: `${p.name} · ${formatTime(pickupTime(ride.departureAt, p.offsetMin))}`,
            description: byPoint[i].length ? who(byPoint[i]) : "Abhi koi passenger nahi",
          }))}
        />
      )}

      {points.map((p, i) => (
        <View key={p._id || i} style={styles.planRow}>
          <View style={[styles.planNum, byPoint[i].length > 0 && styles.planNumBusy]}>
            <Text style={[styles.planNumText, byPoint[i].length > 0 && styles.planNumTextBusy]}>{i + 1}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.requestName} numberOfLines={1}>
              {formatTime(pickupTime(ride.departureAt, p.offsetMin))} · {p.name}
            </Text>
            <Text style={styles.requestAmount} numberOfLines={2}>
              {byPoint[i].length ? who(byPoint[i]) : "Abhi koi passenger nahi"}
            </Text>
          </View>
          {byPoint[i].length > 0 && OPEN_RIDE.includes(ride.status) && (
            <TouchableOpacity style={styles.navBtn} onPress={() => openDirections(p, "driving")}>
              <Text style={styles.navText}>Navigate</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}

      {drops.length > 0 && (
        <>
          <Text style={[styles.sectionLabel, { marginTop: 14 }]}>Drop plan</Text>
          {drops.map((d) => (
            <View key={d.name} style={styles.planRow}>
              <View style={styles.planDrop}>
                <PinIcon size={11} color={colors.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.requestName} numberOfLines={1}>
                  {d.name}
                </Text>
                <Text style={styles.requestAmount} numberOfLines={2}>
                  {who(d.bookings)} · ₹{d.bookings.reduce((n, b) => n + b.amount, 0)}
                </Text>
              </View>
            </View>
          ))}
        </>
      )}
    </>
  );
}

const STATUS_PILL: Record<string, { label: string; bg: string; fg: string }> = {
  active: { label: "Active", bg: colors.accentTint, fg: colors.accentDark },
  full: { label: "Full", bg: colors.amberTint, fg: colors.amberDark },
  started: { label: "In progress", bg: colors.blueTint, fg: colors.blue },
  completed: { label: "Completed", bg: colors.ink100, fg: colors.ink700 },
  cancelled: { label: "Cancelled", bg: colors.dangerTint, fg: colors.dangerDark },
  expired: { label: "Expired", bg: colors.ink100, fg: colors.ink500 },
};

export default function DriverRidesScreen({ navigation }: Props) {
  // A tap on a passenger's name opens their public profile (ratings and reviews).
  const openProfile = (u?: User) => {
    if (u?._id) navigation.navigate("UserProfile", { userId: u._id, name: u.name });
  };
  const ratingOf = (u?: User) =>
    u?.ratingCount ? (
      <Text>
        {"  "}
        <Text style={styles.star}>★</Text> {u.avgRating.toFixed(1)}
      </Text>
    ) : null;
  const [rides, setRides] = useState<RideWithBookings[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "error" | "done">("loading");
  const [actionsFor, setActionsFor] = useState<Booking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<CancelTarget | null>(null);
  const unread = useUnread();
  const contact = useContactActions();

  const load = useCallback(() => {
    api.get("/rides/mine").then(({ data }: { data: RideWithBookings[] }) => {
      // Upcoming and running rides first, soonest on top; then finished,
      // cancelled and expired ones, newest first.
      const open = (r: RideWithBookings) => OPEN_RIDE.includes(r.status) || r.status === "started";
      const t = (r: RideWithBookings) => new Date(r.departureAt).getTime();
      setRides(
        [...data].sort((a, b) => (open(a) !== open(b) ? (open(a) ? -1 : 1) : open(a) ? t(a) - t(b) : t(b) - t(a)))
      );
      setLoadState("done");
    })
    .catch(() => setLoadState((s) => (s === "done" ? s : "error")));
  }, []);

  useRefreshOnFocus(load);

  async function decide(bookingId: string, status: "confirmed" | "rejected") {
    try {
      await api.patch(`/bookings/${bookingId}/status`, { status });
      load();
    } catch (err: any) {
      Alert.alert("Failed", err?.response?.data?.message ?? err.message);
    }
  }

  async function confirmCancel(payload: CancelPayload) {
    if (!cancelTarget) return;
    if (cancelTarget.booking) {
      await api.patch(`/bookings/${cancelTarget.booking._id}/cancel`, payload);
    } else {
      await api.patch(`/rides/${cancelTarget.ride._id}/status`, { status: "cancelled", ...payload });
    }
    setCancelTarget(null);
    load();
  }

  // What the driver is told will happen, in plain words.
  function cancelImpacts(t: CancelTarget): string[] {
    if (t.booking) {
      const name = (t.booking.passengerId as User)?.name ?? "Passenger";
      return [
        `${name} ko turant notification jayega, wajah ke saath.`,
        `${seatsText(t.booking.seats)} wapas khul jayegi aur doosre passengers book kar sakenge.`,
        "Passenger ka payment hua tha to refund ho jayega.",
      ];
    }
    const open = (t.ride.bookings ?? []).filter((b) => b.status === "confirmed" || b.status === "pending");
    const confirmed = open.filter((b) => b.status === "confirmed");
    const lines = [
      confirmed.length
        ? `${confirmed.length} confirmed passenger${confirmed.length === 1 ? "" : "s"} ko turant notification jayega, wajah ke saath.`
        : "Abhi koi confirmed passenger nahi hai.",
    ];
    if (confirmed.length) lines.push("Unka payment hua tha to refund ho jayega.");
    if (open.length > confirmed.length) lines.push("Pending booking requests bhi band ho jayengi.");
    lines.push("Ride search me dikhna band ho jayegi. Yeh wapas nahi hoga.");
    return lines;
  }

  if (rides.length === 0) {
    return (
      <EmptyState
        state={loadState === "done" ? "empty" : loadState}
        icon={<CarIcon size={28} color={colors.accentDark} />}
        title="Abhi koi ride publish nahi ki"
        text="Apni khaali seats share karo: route, stops aur time daalo, passengers khud book kar lenge."
        actionLabel="Ride publish karo"
        onAction={() => navigation.navigate("PublishRide")}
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
        data={rides}
        keyExtractor={(r) => r._id}
        renderItem={({ item }) => {
          const pending = (item.bookings ?? []).filter((b) => b.status === "pending");
          const confirmed = (item.bookings ?? []).filter((b) => b.status === "confirmed");
          const completed = (item.bookings ?? []).filter((b) => b.status === "completed");
          // One row per passenger, however many bookings they held: they are
          // rated once per trip, and the server treats all their bookings on
          // this ride as one.
          const riders = [
            ...completed
              .reduce((m, b) => {
                const id = String((b.passengerId as User | undefined)?._id ?? b.passengerId);
                const r = m.get(id);
                if (r) {
                  r.seats += b.seats;
                  r.rated = r.rated || !!b.ratedByMe;
                } else m.set(id, { booking: b, seats: b.seats, rated: !!b.ratedByMe });
                return m;
              }, new Map<string, { booking: Booking; seats: number; rated: boolean }>())
              .values(),
          ];
          const pill = STATUS_PILL[item.status] ?? STATUS_PILL.active;
          const points = ridePickupPoints(item);
          const pickupOf = (b: Booking) => {
            const i = pointIndexOf(points, b);
            return `Pickup ${i + 1}: ${points[i]?.name ?? item.from.name}`;
          };
          return (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.route} numberOfLines={1}>
                  {item.from.name} → {item.to.name}
                </Text>
                <View style={[styles.pill, { backgroundColor: pill.bg }]}>
                  <Text style={[styles.pillText, { color: pill.fg }]}>{pill.label}</Text>
                </View>
              </View>
              <View style={styles.metaRow}>
                <ClockIcon size={13} color={colors.ink400} />
                <Text style={styles.metaText}>
                  {when(item.departureAt)}
                  {OPEN_RIDE.includes(item.status) ? `  ·  ${seatsText(item.seatsLeft)} khaali` : ""}
                </Text>
              </View>

              {item.status === "cancelled" && <CancellationInfo cancellation={item.cancellation} viewer="driver" />}

              {OPEN_RIDE.includes(item.status) && <PickupPlan ride={item} />}
              {item.status === "expired" && (
                <Text style={styles.expiredNote}>Kisi passenger ki booking confirm nahi hui, isliye ride apne aap band ho gayi.</Text>
              )}

              {liveTripAvailable(item.departureAt, item.status) && (
                <TouchableOpacity style={styles.liveBtn} onPress={() => navigation.navigate("LiveTrip", { rideId: item._id })}>
                  {liveTripOpen(item.departureAt) && <View style={styles.liveDot} />}
                  <Text style={styles.liveText}>
                    {liveTripOpen(item.departureAt) ? "Live trip: passengers kahan hain, dekho" : "Live trip (departure se 30 min pehle shuru)"}
                  </Text>
                </TouchableOpacity>
              )}

              {canCompleteTrip(item.departureAt, item.status, confirmed.length) && (
                <TouchableOpacity
                  style={styles.doneBtn}
                  onPress={() => confirmCompleteTrip(item._id, confirmed.reduce((n, b) => n + b.seats, 0), load)}
                >
                  <CheckIcon size={15} color={colors.accentDark} />
                  <Text style={styles.doneText}>Trip poori ho gayi</Text>
                </TouchableOpacity>
              )}

              {pending.length > 0 && (
                <>
                  <View style={styles.hr} />
                  <Text style={styles.sectionLabel}>Booking Requests</Text>
                  {pending.map((b) => {
                    const passenger = b.passengerId as User | undefined;
                    return (
                      <View key={b._id} style={styles.requestRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.requestName} numberOfLines={1}>
                            <Text style={styles.nameLink} onPress={() => openProfile(passenger)}>{passenger?.name ?? "Passenger"}</Text>
                            {ratingOf(passenger)} · {seatsText(b.seats)}
                          </Text>
                          <Text style={styles.requestAmount} numberOfLines={1}>{pickupOf(b)}</Text>
                          <Text style={styles.requestAmount} numberOfLines={1}>
                            Drop: {b.drop?.name || item.to.name} · <Text style={styles.requestFare}>₹{b.amount}</Text>
                          </Text>
                        </View>
                        <View style={styles.requestActions}>
                          <TouchableOpacity style={styles.approveBtn} onPress={() => decide(b._id, "confirmed")}>
                            <CheckIcon size={12} color={colors.white} />
                            <Text style={styles.approveText}>Approve</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.rejectBtn} onPress={() => decide(b._id, "rejected")}>
                            <XIcon size={12} color={colors.ink700} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}
                </>
              )}

              {confirmed.length > 0 && (
                <>
                  <View style={styles.hr} />
                  <Text style={styles.sectionLabel}>Confirmed Passengers</Text>
                  {confirmed.map((b) => {
                    const passenger = b.passengerId as User | undefined;
                    return (
                      <View key={b._id} style={styles.requestRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.requestName} numberOfLines={1}>
                            <Text style={styles.nameLink} onPress={() => openProfile(passenger)}>{passenger?.name ?? "Passenger"}</Text>
                            {ratingOf(passenger)} · {seatsText(b.seats)}
                          </Text>
                          <Text style={styles.requestAmount} numberOfLines={1}>{pickupOf(b)}</Text>
                          <Text style={styles.requestAmount} numberOfLines={1}>
                            Drop: {b.drop?.name || item.to.name} · <Text style={styles.requestFare}>₹{b.amount}</Text>
                          </Text>
                        </View>
                        <View style={styles.requestActions}>
                          {OPEN_RIDE.includes(item.status) && (
                            <CallButton
                              onPress={() => contact.call(b._id, passenger?.name)}
                              loading={contact.loadingId === b._id}
                            />
                          )}
                          <TouchableOpacity
                            style={styles.iconBtn}
                            onPress={() => navigation.navigate("Chat", { bookingId: b._id, otherUserName: passenger?.name })}
                          >
                            <ChatIcon size={16} color={colors.blue} />
                            <UnreadBadge count={unread.byBooking[b._id] ?? 0} />
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.iconBtn} onPress={() => setActionsFor(b)} hitSlop={6}>
                            <DotsIcon size={16} color={colors.ink400} />
                          </TouchableOpacity>
                          {OPEN_RIDE.includes(item.status) && (
                            <TouchableOpacity
                              style={styles.removeBtn}
                              onPress={() => setCancelTarget({ ride: item, booking: b })}
                              hitSlop={6}
                              accessibilityLabel={`${passenger?.name ?? "Passenger"} ki booking cancel karo`}
                            >
                              <XIcon size={11} color={colors.dangerDark} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    );
                  })}
                </>
              )}

              {completed.length > 0 && (
                <>
                  <View style={styles.hr} />
                  <Text style={styles.sectionLabel}>{riders.every((r) => r.rated) ? "Passengers" : "Passengers ko rating do"}</Text>
                  {riders.map(({ booking: b, seats, rated }) => {
                    const passenger = b.passengerId as User | undefined;
                    return (
                      <View key={b._id} style={styles.requestRow}>
                        <Text style={[styles.requestName, { flex: 1 }]} numberOfLines={2}>
                          <Text style={styles.nameLink} onPress={() => openProfile(passenger)}>{passenger?.name ?? "Passenger"}</Text>
                          {ratingOf(passenger)} · {seatsText(seats)}
                        </Text>
                        {rated ? (
                          <View style={styles.ratedPill}>
                            <CheckIcon size={11} color={colors.ink500} />
                            <Text style={styles.ratedText}>Rating di</Text>
                          </View>
                        ) : (
                          <TouchableOpacity
                            style={styles.rateBtn}
                            onPress={() => navigation.navigate("RateTrip", { bookingId: b._id, rateeName: passenger?.name })}
                          >
                            <StarIcon size={12} />
                            <Text style={styles.rateText}>Rating do</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    );
                  })}
                </>
              )}

              {(() => {
                // Bookings cancelled one by one (not by cancelling the ride), with why.
                const dropped = (item.bookings ?? []).filter((b) => b.status === "cancelled" && !b.cancellation?.rideCancelled);
                if (dropped.length === 0) return null;
                return (
                  <>
                    <View style={styles.hr} />
                    <Text style={styles.sectionLabel}>Cancelled bookings</Text>
                    {dropped.map((b) => (
                      <View key={b._id} style={styles.requestRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.requestName, styles.dimmed]} numberOfLines={1}>
                            {(b.passengerId as User)?.name ?? "Passenger"} · {seatsText(b.seats)}
                          </Text>
                          {b.cancellation?.reasonLabel ? (
                            <CancellationInfo cancellation={b.cancellation} viewer="driver" compact />
                          ) : (
                            <Text style={styles.requestAmount}>Cancelled</Text>
                          )}
                        </View>
                      </View>
                    ))}
                  </>
                );
              })()}

              {(() => {
                // Passengers whose seats went when the ride itself was cancelled.
                const told = (item.bookings ?? []).filter((b) => b.status === "cancelled" && b.cancellation?.rideCancelled);
                if (item.status !== "cancelled" || told.length === 0) return null;
                return (
                  <>
                    <View style={styles.hr} />
                    <Text style={styles.sectionLabel}>Inki booking cancel hui (notification gaya)</Text>
                    {told.map((b) => (
                      <View key={b._id} style={styles.requestRow}>
                        <Text style={[styles.requestName, styles.dimmed, { flex: 1 }]} numberOfLines={1}>
                          {(b.passengerId as User)?.name ?? "Passenger"} · {seatsText(b.seats)}
                          {b.drop?.name ? ` · ${b.drop.name} tak` : ""}
                        </Text>
                      </View>
                    ))}
                  </>
                );
              })()}

              {ENDED_RIDE.includes(item.status) && (
                <TouchableOpacity
                  style={styles.againBtn}
                  onPress={() => navigation.navigate("PublishRide", { repeat: rideTemplate(item) })}
                  accessibilityRole="button"
                >
                  <CalendarIcon size={15} color={colors.accentDark} />
                  <Text style={styles.againText}>Ride again (nayi date chuno)</Text>
                </TouchableOpacity>
              )}

              {OPEN_RIDE.includes(item.status) && (
                <>
                  <View style={styles.hr} />
                  <TouchableOpacity style={styles.cancelRow} onPress={() => setCancelTarget({ ride: item })}>
                    <XIcon size={13} color={colors.danger} />
                    <Text style={styles.cancelText}>{item.status === "started" ? "Trip cancel karo" : "Ride cancel karo"}</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>
          );
        }}
      />

      <CancelSheet
        visible={!!cancelTarget}
        kind={cancelTarget?.booking ? "driverBooking" : "ride"}
        title={
          cancelTarget?.booking
            ? `${(cancelTarget.booking.passengerId as User)?.name ?? "Passenger"} ki booking cancel karo`
            : cancelTarget?.ride.status === "started"
            ? "Trip cancel karo"
            : "Ride cancel karo"
        }
        summary={cancelTarget ? `${cancelTarget.ride.from.name} → ${cancelTarget.ride.to.name} · ${when(cancelTarget.ride.departureAt)}` : ""}
        departureAt={cancelTarget?.ride.departureAt ?? new Date().toISOString()}
        impacts={cancelTarget ? cancelImpacts(cancelTarget) : []}
        audience={cancelTarget?.booking ? "Passenger" : "Passengers"}
        confirmLabel={cancelTarget?.booking ? "Booking cancel karo" : "Ride cancel karo"}
        onClose={() => setCancelTarget(null)}
        onConfirm={confirmCancel}
      />

      {contact.sheet}
      <UserActionsSheet
        visible={!!actionsFor}
        onClose={() => setActionsFor(null)}
        targetUserId={((actionsFor?.passengerId as User)?._id ?? (actionsFor?.passengerId as string)) || ""}
        targetName={(actionsFor?.passengerId as User)?.name}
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
  route: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink900, flexShrink: 1 },
  pill: { paddingVertical: 5, paddingHorizontal: 10, borderRadius: radii.pill },
  pillText: { fontFamily: fonts.extrabold, fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.3 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm },
  metaText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500 },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  sectionLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
  },
  requestRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  requestName: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink900 },
  nameLink: { color: colors.accentDark, textDecorationLine: "underline" },
  star: { color: colors.amber },
  requestAmount: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 1 },
  requestActions: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  iconBtn: { padding: 2 },
  approveBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: colors.accent,
  },
  approveText: { color: colors.white, fontFamily: fonts.bold, fontSize: 11.5 },
  rejectBtn: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: colors.ink100,
  },
  linkText: { fontFamily: fonts.bold, fontSize: 12, color: colors.blue },
  map: { height: 220, marginTop: spacing.md, marginBottom: spacing.xs },
  planRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.md },
  planNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.ink300,
    alignItems: "center",
    justifyContent: "center",
  },
  planNumBusy: { borderColor: colors.accent, backgroundColor: colors.accent },
  planDrop: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink900, alignItems: "center", justifyContent: "center" },
  planNumText: { fontFamily: fonts.extrabold, fontSize: 11, color: colors.ink500 },
  planNumTextBusy: { color: colors.white },
  navBtn: { paddingVertical: 7, paddingHorizontal: 11, borderRadius: 10, backgroundColor: colors.blueTint },
  navText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.blue },
  againBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.lg,
    paddingVertical: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentTint,
  },
  againText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.accentDark },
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
  doneBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.sm,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.accentTint,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  doneText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.accentDark },
  liveText: { fontFamily: fonts.bold, fontSize: 13, color: colors.white },
  cancelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  cancelText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.danger },
  removeBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.dangerTint,
    alignItems: "center",
    justifyContent: "center",
  },
  dimmed: { color: colors.ink500 },
  rateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
    backgroundColor: colors.accentTint,
  },
  rateText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
  ratedPill: { flexDirection: "row", alignItems: "center", gap: 5 },
  ratedText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500 },
  requestFare: { fontFamily: fonts.extrabold, color: colors.accentDark },
  expiredNote: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.ink500, marginTop: 10, lineHeight: 18 },
});
