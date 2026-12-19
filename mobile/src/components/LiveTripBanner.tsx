import { useFocusEffect } from "@react-navigation/native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Booking, Ride } from "../types";
import { formatTime, liveTripAvailable, liveTripOpen } from "../utils/geo";
import { PinIcon } from "./icons";

type Trip = { rideId: string; role: "driver" | "passenger"; title: string; departureAt: string };

// On Home, the trip that is about to start (or is on): one tap opens the
// live map, so nobody has to dig through their bookings at pickup time.
export default function LiveTripBanner({ onOpen }: { onOpen: (rideId: string) => void }) {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [now, setNow] = useState(Date.now());

  useFocusEffect(
    useCallback(() => {
      let off = false;
      Promise.allSettled([api.get("/bookings/mine"), api.get("/rides/mine")]).then(([b, r]) => {
        if (off) return;
        const t = Date.now();
        const trips: Trip[] = [];
        if (b.status === "fulfilled") {
          for (const bk of b.value.data as Booking[]) {
            const ride = bk.rideId as Ride | undefined;
            if (bk.status !== "confirmed" || !ride?._id || !liveTripAvailable(ride.departureAt, ride.status, t)) continue;
            trips.push({ rideId: ride._id, role: "passenger", title: `${ride.from.name} → ${ride.to.name}`, departureAt: ride.departureAt });
          }
        }
        if (r.status === "fulfilled") {
          for (const ride of r.value.data as (Ride & { bookings?: Booking[] })[]) {
            const riders = (ride.bookings ?? []).some((x) => x.status === "confirmed");
            if (!riders || !liveTripAvailable(ride.departureAt, ride.status, t)) continue;
            trips.push({ rideId: ride._id, role: "driver", title: `${ride.from.name} → ${ride.to.name}`, departureAt: ride.departureAt });
          }
        }
        // Only trips starting within the hour (or already on), soonest first.
        const soon = trips
          .filter((x) => new Date(x.departureAt).getTime() - t <= 60 * 60_000)
          .sort((a, c) => new Date(a.departureAt).getTime() - new Date(c.departureAt).getTime());
        setTrip(soon[0] ?? null);
      });
      return () => {
        off = true;
      };
    }, [])
  );

  // Re-check every half minute: the button turns live on time.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
      // A few pulses to catch the eye, then still: an endless animation
      // keeps the phone busy (battery) and never lets the screen settle.
      { iterations: 4 }
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  if (!trip) return null;
  const open = liveTripOpen(trip.departureAt, now);
  const other = trip.role === "driver" ? "passengers" : "driver";
  return (
    <TouchableOpacity style={styles.card} onPress={() => onOpen(trip.rideId)} activeOpacity={0.85}>
      <View style={styles.iconBox}>
        <PinIcon size={20} color={colors.white} />
        {open && <Animated.View style={[styles.pulse, {
                  opacity: Animated.subtract(1, pulse),
                  transform: [{ scale: Animated.add(1, Animated.multiply(pulse, 0.3)) }],
                }]} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.kicker}>{open ? "● LIVE TRIP" : `TRIP ${formatTime(new Date(trip.departureAt))} PAR`}</Text>
        <Text style={styles.title} numberOfLines={1}>
          {trip.title}
        </Text>
        <Text style={styles.sub} numberOfLines={2}>
          {open
            ? `Map par dekho ${other} kahan hai, call ki zaroorat nahi`
            : `${formatTime(new Date(new Date(trip.departureAt).getTime() - 30 * 60_000))} se ${other} ki live location dikhegi`}
        </Text>
      </View>
      <Text style={styles.cta}>Kholo ›</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginHorizontal: spacing.xl,
    marginTop: spacing.xl,
    padding: spacing.lg,
    borderRadius: radii.xl,
    backgroundColor: colors.ink900,
    ...shadow.card,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  pulse: {
    position: "absolute",
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: "#3DDC97",
  },
  kicker: { fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 0.8, color: "#3DDC97" },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.white, marginTop: 2 },
  sub: { fontFamily: fonts.semibold, fontSize: 12, color: "rgba(255,255,255,0.72)", marginTop: 2 },
  cta: { fontFamily: fonts.bold, fontSize: 13, color: "#3DDC97" },
});
