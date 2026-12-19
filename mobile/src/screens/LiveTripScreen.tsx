import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Location from "expo-location";
import * as Speech from "expo-speech";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Socket } from "socket.io-client";
import { api } from "../api/client";
import { connectSocket } from "../api/socket";
import { CarIcon, ChatIcon, ClockIcon, PhoneIcon, PinIcon } from "../components/icons";
import { CallButton, useContactActions } from "../components/ContactActions";
import { Avatar, PERSON_COLORS, PersonPin, PersonRow } from "../components/LivePeople";
import { useAuth } from "../context/AuthContext";
import { canCompleteTrip, confirmCompleteTrip } from "../utils/completeTrip";
import { RootStackParamList } from "../navigation/RootNavigator";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { GeoPlace, PickupPoint, Ride, Vehicle } from "../types";
import {
  distanceMeters,
  etaMinutes,
  formatDistance,
  formatTime,
  LatLng,
  openDirections,
  pickupTime,
  ridePickupPoints,
  routeLine,
  timeAgo,
  toLatLng,
} from "../utils/geo";

type Props = NativeStackScreenProps<RootStackParamList, "LiveTrip">;

type Role = "driver" | "passenger";
type Rider = {
  bookingId: string;
  userId: string;
  name?: string;
  photo?: string | null;
  seats: number;
  pickupPointId?: string;
  pickup?: GeoPlace;
};
type Pos = { lat: number; lng: number; at: number; heading?: number | null; speed?: number | null };
type TripStatus = {
  userId: string;
  role: Role;
  code: string;
  at: number;
  auto?: boolean; // set by the server from live positions, nobody tapped
  pointIndex?: number;
  pointName?: string;
};
type Snapshot = {
  driver: (Pos & { userId: string }) | null;
  passengers: (Pos & { userId: string })[];
  statuses: TripStatus[];
};
type LiveData = {
  role: Role;
  ride: Ride;
  driver: { _id: string; name?: string; photo?: string | null; avgRating?: number };
  vehicle: Vehicle | null;
  passengers: Rider[];
  me: Rider | null;
  window: { startsAt: string; endsAt: string };
  snapshot: Snapshot;
};

const STATUS_TEXT: Record<string, string> = {
  on_way: "Driver nikal gaya hai",
  arrived: "Driver pickup par pahunch gaya",
  waiting: "Driver aapka wait kar raha hai",
  coming: "Aa raha hai",
  at_pickup: "Pickup par pahunch gaya",
  late_5: "5 min late",
  late_10: "10 min late",
};

const DRIVER_ACTIONS = [
  { code: "on_way", label: "Nikal gaya" },
  { code: "arrived", label: "Pickup par hoon" },
  { code: "waiting", label: "Wait kar raha hoon" },
];
const PASSENGER_ACTIONS = [
  { code: "coming", label: "Aa raha hoon" },
  { code: "at_pickup", label: "Pickup par hoon" },
  { code: "late_5", label: "5 min late" },
  { code: "late_10", label: "10 min late" },
];

const STALE_MS = 2 * 60_000;
const DRIVING_SPEED_MS = 3; // ~11 km/h: above this the driver is driving
const APPROACH_SPEAK_M = 1500;

// What a status means, in words. The driver's auto "arrived" names the point.
function statusText(st: TripStatus) {
  if (st.role === "driver" && st.code === "arrived" && st.pointName) return `Driver ${st.pointName} par pahunch gaya`;
  if (st.role === "passenger" && st.code === "at_pickup") return "Pickup point par pahunch gaya";
  return STATUS_TEXT[st.code] ?? st.code;
}

const SPOKEN: Record<string, string> = {
  coming: "aa rahe hain",
  at_pickup: "pickup point par pahunch gaye hain",
  late_5: "paanch minute late hain",
  late_10: "das minute late hain",
};

// Voice prompts for the driver, so they never have to read the screen.
function say(text: string) {
  Speech.stop().catch(() => {});
  Speech.speak(text, { language: "en-IN", rate: 0.95 });
}

// Live mm:ss until `until`, re-rendering only itself.
function Countdown({ until, style }: { until: number; style?: object }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.round((until - now) / 1000));
  return <Text style={style}>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</Text>;
}
// Room for the pins (photo + name label) and the buttons over the map.
const EDGE = { top: 110, right: 70, bottom: 120, left: 70 };

const toLL = (p: { lat: number; lng: number }): LatLng => ({ latitude: p.lat, longitude: p.lng });

function pointOf(points: PickupPoint[], rider: Rider | null): PickupPoint | undefined {
  if (!rider) return undefined;
  return points.find((p) => p._id && p._id === rider.pickupPointId) ?? points[0];
}

// Around departure, driver and passengers see each other live on one map,
// and tap a status instead of calling. Location is shared only while this
// screen is open and the switch is on.
export default function LiveTripScreen({ route, navigation }: Props) {
  const { rideId } = route.params;
  const insets = useSafeAreaInsets();
  const contact = useContactActions();
  const { user } = useAuth();
  const mapRef = useRef<MapView>(null);
  const socketRef = useRef<Socket | null>(null);

  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [sharing, setSharing] = useState(true);
  const [permDenied, setPermDenied] = useState(false);
  const [myPos, setMyPos] = useState<Pos | null>(null);
  const [driverPos, setDriverPos] = useState<Pos | null>(null);
  const [riderPos, setRiderPos] = useState<Record<string, Pos>>({});
  const [statuses, setStatuses] = useState<Record<string, TripStatus>>({});
  const [sending, setSending] = useState<string | null>(null);
  const [approach, setApproach] = useState<{ distanceM: number; at: number } | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  // Socket handlers are set up once; they read the latest values from refs.
  const dataRef = useRef<LiveData | null>(null);
  const voiceRef = useRef(true);
  const spokenRef = useRef(new Set<string>());
  dataRef.current = data;
  voiceRef.current = voiceOn;

  const applySnapshot = useCallback((s: Snapshot | undefined) => {
    if (!s) return;
    if (s.driver) setDriverPos(s.driver);
    setRiderPos(Object.fromEntries(s.passengers.map((p) => [p.userId, p])));
    setStatuses(Object.fromEntries(s.statuses.map((st) => [st.userId, st])));
  }, []);

  // Trip details.
  useEffect(() => {
    api
      .get(`/rides/${rideId}/live`)
      .then(({ data }) => {
        setData(data);
        applySnapshot(data.snapshot);
      })
      .catch((err) => setError(err?.response?.data?.message ?? "Live trip load nahi ho paya"));
  }, [rideId, applySnapshot]);

  // Clock for "x sec pehle" and for opening the window on time.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // Realtime channel.
  useEffect(() => {
    let cancelled = false;
    connectSocket().then((socket) => {
      if (cancelled) {
        socket.disconnect();
        return;
      }
      socketRef.current = socket;
      const join = () =>
        socket.emit("trip:join", rideId, (res: { ok: boolean; snapshot?: Snapshot; message?: string }) => {
          if (!res?.ok) {
            setError(res?.message ?? "Live trip join nahi ho paya");
            return;
          }
          setConnected(true);
          applySnapshot(res.snapshot);
        });
      socket.on("connect", join);
      socket.on("disconnect", () => setConnected(false));
      if (socket.connected) join();

      socket.on("trip:location", (ev: Pos & { role: Role; userId: string }) => {
        if (ev.role === "driver") setDriverPos(ev);
        else setRiderPos((prev) => ({ ...prev, [ev.userId]: ev }));
      });
      socket.on("trip:status", (ev: TripStatus) => {
        setStatuses((prev) => {
          const before = prev[ev.userId];
          const changed = before?.code !== ev.code || before?.pointIndex !== ev.pointIndex;
          if (changed) announce(ev);
          return { ...prev, [ev.userId]: ev };
        });
      });
      socket.on("trip:approach", (ev: { distanceM: number }) => setApproach({ distanceM: ev.distanceM, at: Date.now() }));
      socket.on("trip:passengerLeft", ({ userId }: { userId: string }) => {
        setRiderPos(({ [userId]: _, ...rest }) => rest);
        setData((d) => (d ? { ...d, passengers: d.passengers.filter((p) => p.userId !== userId) } : d));
      });
      socket.on("trip:ended", () => setEnded(true));
    });
    return () => {
      cancelled = true;
      socketRef.current?.emit("trip:leave", rideId);
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [rideId, applySnapshot]);

  // Driver only: speak passenger updates and arrivals.
  function announce(ev: TripStatus) {
    const d = dataRef.current;
    if (!d || d.role !== "driver" || !voiceRef.current) return;
    if (ev.role === "passenger") {
      const name = d.passengers.find((p) => p.userId === ev.userId)?.name ?? "Passenger";
      if (SPOKEN[ev.code]) say(`${name} ${SPOKEN[ev.code]}`);
    } else if (ev.code === "arrived" && ev.auto && ev.pointName) {
      const pts = ridePickupPoints(d.ride);
      const names = d.passengers
        .filter((r) => pts.indexOf(pointOf(pts, r)!) === ev.pointIndex)
        .map((r) => r.name)
        .filter(Boolean);
      say(`Aap ${ev.pointName} pahunch gaye.${names.length ? ` ${names.join(" aur ")} yahan milenge.` : ""}`);
    }
  }

  const startsAt = data ? new Date(data.window.startsAt).getTime() : 0;
  const endsAt = data ? new Date(data.window.endsAt).getTime() : 0;
  const rideClosed = data ? ["completed", "cancelled", "expired"].includes(data.ride.status) : false;
  const phase: "loading" | "waiting" | "live" | "ended" = !data
    ? "loading"
    : ended || rideClosed || now > endsAt
    ? "ended"
    : now < startsAt
    ? "waiting"
    : "live";

  // Keep the screen on while live: if the phone sleeps, sharing stops.
  useEffect(() => {
    if (phase !== "live") return;
    const tag = `live-trip-${rideId}`;
    activateKeepAwakeAsync(tag).catch(() => {});
    return () => {
      deactivateKeepAwake(tag).catch(() => {});
    };
  }, [phase, rideId]);

  // Share my location while live, this screen is open and sharing is on.
  useEffect(() => {
    if (phase !== "live" || !sharing) return;
    let sub: Location.LocationSubscription | null = null;
    let stopped = false;
    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setPermDenied(true);
        return;
      }
      setPermDenied(false);
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 10 },
        (loc) => {
          const pos = {
            lat: loc.coords.latitude,
            lng: loc.coords.longitude,
            heading: loc.coords.heading,
            speed: loc.coords.speed,
            at: loc.timestamp,
          };
          setMyPos(pos);
          socketRef.current?.emit("trip:location", {
            rideId,
            lat: pos.lat,
            lng: pos.lng,
            heading: pos.heading,
            speed: pos.speed,
          });
        }
      );
      if (stopped) s.remove();
      else sub = s;
    })();
    return () => {
      stopped = true;
      sub?.remove();
    };
  }, [phase, sharing, rideId]);

  const role = data?.role;
  const points = useMemo(() => (data ? ridePickupPoints(data.ride) : []), [data]);
  const myPoint = pointOf(points, data?.me ?? null);
  const fromLL = data ? toLatLng(data.ride.from) : undefined;
  const toLLd = data ? toLatLng(data.ride.to) : undefined;
  const line = data && fromLL && toLLd ? routeLine(data.ride.routePolyline, fromLL, toLLd) : [];
  const carPos = role === "driver" ? myPos : driverPos;
  const driving = role === "driver" && phase === "live" && (myPos?.speed ?? 0) >= DRIVING_SPEED_MS;

  // Driver: the next pickup point that still has passengers to collect.
  const driverSt = Object.values(statuses).find((s) => s.role === "driver");
  const lastArrived = driverSt?.code === "arrived" && driverSt.pointIndex != null ? driverSt.pointIndex : -1;
  // One entry per person at a point: a passenger with two bookings shows once,
  // with their seats added up.
  const ridersAt = (i: number) => {
    const byUser = new Map<string, NonNullable<typeof data>["passengers"][number]>();
    for (const r of data?.passengers ?? []) {
      if (points.indexOf(pointOf(points, r)!) !== i) continue;
      const seen = byUser.get(r.userId);
      byUser.set(r.userId, seen ? { ...seen, seats: seen.seats + r.seats } : r);
    }
    return [...byUser.values()];
  };
  // The point last arrived at stays "next" while the driver waits there; once
  // the wait is over or the car has moved off, the next point takes over.
  const waitOver = lastArrived >= 0 && now - (driverSt?.at ?? 0) > (data?.ride.waitMin ?? 3) * 60_000;
  const movedOff =
    lastArrived >= 0 && !!myPos && distanceMeters(toLL(myPos), toLatLng(points[lastArrived])) > 300;
  const firstCandidate = lastArrived < 0 ? 0 : waitOver || movedOff ? lastArrived + 1 : lastArrived;
  const nextIndex = role === "driver" ? points.findIndex((_, i) => i >= firstCandidate && ridersAt(i).length > 0) : -1;
  const nextPoint = nextIndex >= 0 ? points[nextIndex] : undefined;
  const nextDist = nextPoint && myPos ? distanceMeters(toLL(myPos), toLatLng(nextPoint)) : null;

  // Driver: say the next pickup once as it comes within ~1.5 km.
  useEffect(() => {
    if (role !== "driver" || !voiceOn || nextIndex < 0 || nextDist === null) return;
    const key = `approach:${nextIndex}`;
    if (nextDist > APPROACH_SPEAK_M || nextDist < 150 || spokenRef.current.has(key)) return;
    spokenRef.current.add(key);
    const n = ridersAt(nextIndex).reduce((sum, r) => sum + r.seats, 0);
    say(`Agla pickup ${nextPoint!.name}, ${(nextDist / 1000).toFixed(1)} kilometer. ${n} passenger.`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, voiceOn, nextIndex, nextDist === null ? null : Math.round(nextDist / 100)]);

  function fitAll() {
    if (!data) return;
    const coords: LatLng[] = [];
    if (carPos) coords.push(toLL(carPos));
    if (role === "passenger") {
      if (myPoint) coords.push(toLatLng(myPoint));
      if (myPos) coords.push(toLL(myPos));
    } else {
      Object.values(riderPos).forEach((p) => coords.push(toLL(p)));
      data.passengers.forEach((r) => {
        const pt = pointOf(points, r);
        if (pt) coords.push(toLatLng(pt));
      });
    }
    if (coords.length < 2) coords.push(...line);
    if (coords.length === 0) return;
    // Points all in one spot (car parked at the pickup, several riders at one
    // point) would zoom in to street level; keep at least a neighbourhood view.
    const lats = coords.map((c) => c.latitude);
    const lngs = coords.map((c) => c.longitude);
    const spread = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lngs) - Math.min(...lngs));
    if (spread < 0.006) {
      const center = {
        latitude: (Math.max(...lats) + Math.min(...lats)) / 2,
        longitude: (Math.max(...lngs) + Math.min(...lngs)) / 2,
      };
      mapRef.current?.animateToRegion({ ...center, latitudeDelta: 0.012, longitudeDelta: 0.012 }, 400);
    } else {
      mapRef.current?.fitToCoordinates(coords, { edgePadding: EDGE, animated: true });
    }
  }

  // Reframe as each person first shows up (the car, me, each passenger), so
  // everyone is in view. Later moves don't fight the user's panning.
  const seen = (carPos ? 1 : 0) + (myPos ? 1 : 0) + Object.keys(riderPos).length;
  const seenRef = useRef(0);
  useEffect(() => {
    if (seen <= seenRef.current) return;
    seenRef.current = seen;
    fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);

  // Follow everyone as they move, like WhatsApp live location, until the
  // user pans the map themselves; "Sab dikhao" turns following back on.
  const [follow, setFollow] = useState(true);
  const lastFollowFit = useRef(0);
  const moveKey = [carPos?.at, myPos?.at, ...Object.values(riderPos).map((p) => p.at)].join(",");
  useEffect(() => {
    if (!follow || Date.now() - lastFollowFit.current < 6000) return;
    lastFollowFit.current = Date.now();
    fitAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveKey, follow]);

  // People on the map right now (me included), for the chip over the map.
  const liveCount =
    (carPos ? 1 : 0) +
    (role === "passenger" && myPos ? 1 : 0) +
    (role === "driver" ? data?.passengers.filter((r) => riderPos[r.userId]).length ?? 0 : 0);

  function focus(p: { lat: number; lng: number }) {
    setFollow(false); // looking at one person: stop re-framing everyone
    mapRef.current?.animateToRegion({ ...toLL(p), latitudeDelta: 0.01, longitudeDelta: 0.01 }, 400);
  }

  function sendStatus(code: string) {
    const socket = socketRef.current;
    if (!socket) return;
    setSending(code);
    socket.emit("trip:status", { rideId, code }, () => setSending(null));
    setTimeout(() => setSending(null), 4000);
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  const myStatus = role ? Object.values(statuses).find((s) => s.role === role && (role === "driver" || s.userId === data.me?.userId)) : undefined;
  const driverStatus = Object.values(statuses).find((s) => s.role === "driver");

  return (
    <View style={styles.screen}>
      <View style={styles.mapArea}>
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          showsUserLocation={false}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onMapReady={fitAll}
          onPanDrag={() => follow && setFollow(false)}
        >
          {line.length >= 2 && <Polyline coordinates={line} strokeColor={colors.accent} strokeWidth={4} />}
          {toLLd && (
            <Marker coordinate={toLLd} anchor={{ x: 0.5, y: 0.5 }} title={data.ride.to.name}>
              <View style={styles.dropDot} />
            </Marker>
          )}
          {points.map((p, i) => {
            const mine = role === "passenger" && p === myPoint;
            return (
              <Marker
                key={`pt-${p._id || i}-${mine ? 1 : 0}`}
                coordinate={toLatLng(p)}
                anchor={{ x: 0.5, y: 0.5 }}
                title={`${i + 1}. ${p.name}`}
                description={formatTime(pickupTime(data.ride.departureAt, p.offsetMin))}
              >
                <View style={[styles.ptPin, mine && styles.ptPinMine]}>
                  <Text style={[styles.ptPinText, mine && styles.ptPinTextMine]}>{i + 1}</Text>
                </View>
              </Marker>
            );
          })}
          {role === "driver" &&
            data.passengers.map((r) => {
              const p = riderPos[r.userId];
              if (!p) return null;
              return (
                <Marker key={`r-${r.userId}`} coordinate={toLL(p)} anchor={{ x: 0.5, y: 0.32 }} zIndex={15}>
                  <PersonPin
                    name={r.name}
                    photo={r.photo}
                    label={(r.name ?? "Passenger").split(" ")[0]}
                    color={PERSON_COLORS.rider}
                    stale={now - p.at > STALE_MS}
                  />
                </Marker>
              );
            })}
          {role === "passenger" && myPos && (
            <Marker coordinate={toLL(myPos)} anchor={{ x: 0.5, y: 0.32 }} zIndex={18}>
              <PersonPin name={user?.name} photo={user?.photo} label="Aap" color={PERSON_COLORS.me} stale={!sharing} />
            </Marker>
          )}
          {carPos && (
            <Marker coordinate={toLL(carPos)} anchor={{ x: 0.5, y: 0.32 }} zIndex={20}>
              {/* Arrow around the photo shows the direction of travel. */}
              <PersonPin
                name={data.driver.name}
                photo={data.driver.photo}
                label={role === "driver" ? "Aap" : (data.driver.name ?? "Driver").split(" ")[0]}
                color={PERSON_COLORS.driver}
                stale={role === "passenger" && now - carPos.at > STALE_MS}
                car
                heading={carPos.heading}
              />
            </Marker>
          )}
        </MapView>

        <View style={[styles.connChip, connected ? styles.connOn : styles.connOff]}>
          <View style={[styles.connDot, { backgroundColor: connected ? colors.accent : colors.amber }]} />
          <Text style={styles.connText}>
            {!connected
              ? "Connect ho raha hai…"
              : phase !== "live"
              ? "Live trip"
              : `Live · ${liveCount} ${liveCount === 1 ? "insaan" : "log"} map par`}
          </Text>
        </View>
        {!follow && (
          <TouchableOpacity
            style={styles.recenter}
            onPress={() => {
              setFollow(true);
              lastFollowFit.current = Date.now();
              fitAll();
            }}
          >
            <PinIcon size={16} color={colors.accentDark} />
            <Text style={styles.recenterText}>Sab dikhao</Text>
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        style={styles.sheet}
        contentContainerStyle={{ padding: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md }}
      >
        {phase === "waiting" && (
          <View style={styles.banner}>
            <ClockIcon size={15} color={colors.amberDark} />
            <Text style={styles.bannerText}>
              Live location {formatTime(new Date(startsAt))} se shuru hogi (departure se 30 min pehle). Tab tak yeh screen khuli chhod sakte ho.
            </Text>
          </View>
        )}
        {phase === "ended" && (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>Yeh trip khatam ho gayi. Location sharing band hai.</Text>
          </View>
        )}
        {phase === "live" && permDenied && (
          <TouchableOpacity style={[styles.banner, styles.bannerDanger]} onPress={() => Linking.openSettings()}>
            <Text style={[styles.bannerText, { color: colors.dangerDark }]}>
              Location permission band hai, isliye aapki location share nahi ho rahi. Settings kholne ke liye tap karo.
            </Text>
          </TouchableOpacity>
        )}

        {role === "driver" && phase === "live" && (
          <NextPickupCard
            data={data}
            index={nextIndex}
            point={nextPoint}
            distanceM={nextDist}
            riders={nextIndex >= 0 ? ridersAt(nextIndex) : []}
            statuses={statuses}
            waitingUntil={
              driverSt?.code === "arrived" && driverSt.pointIndex === nextIndex
                ? driverSt.at + (data.ride.waitMin ?? 3) * 60_000
                : null
            }
            driving={driving}
          />
        )}

        {driving ? null : role === "passenger" ? (
          <PassengerPanel
            data={data}
            now={now}
            driverPos={driverPos}
            myPoint={myPoint}
            driverStatus={driverStatus}
            approach={approach && now - approach.at < 15 * 60_000 ? approach : null}
            live={phase === "live"}
            myPos={myPos}
            sharing={sharing && !permDenied}
            me={{ name: user?.name, photo: user?.photo }}
            onFocus={focus}
            onToggleShare={() => setSharing((v) => !v)}
            onChat={() => data.me && navigation.navigate("Chat", { bookingId: data.me.bookingId, otherUserName: data.driver.name })}
            onCall={() => data.me && contact.call(data.me.bookingId, data.driver.name)}
          />
        ) : (
          <DriverPanel
            data={data}
            now={now}
            points={points}
            riderPos={riderPos}
            statuses={statuses}
            myPos={myPos}
            onFocus={focus}
            onChat={(r) => navigation.navigate("Chat", { bookingId: r.bookingId, otherUserName: r.name })}
            onCall={(r) => contact.call(r.bookingId, r.name)}
          />
        )}

        {phase === "live" && !driving && (
          <>
            <Text style={styles.sectionLabel}>
              {role === "driver" ? "Zaroorat ho to ek tap me batao (pahunchna apne aap pata chalta hai)" : "Ek tap me batao"}
            </Text>
            <View style={styles.actions}>
              {(role === "driver" ? DRIVER_ACTIONS : PASSENGER_ACTIONS).map((a) => {
                const active = myStatus?.code === a.code;
                return (
                  <TouchableOpacity
                    key={a.code}
                    style={[styles.action, active && styles.actionActive]}
                    onPress={() => sendStatus(a.code)}
                    disabled={sending !== null}
                  >
                    {sending === a.code ? (
                      <ActivityIndicator size="small" color={active ? colors.white : colors.accent} />
                    ) : (
                      <Text style={[styles.actionText, active && styles.actionTextActive]}>{a.label}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {role === "driver" && (
            <TouchableOpacity style={styles.shareRow} onPress={() => setSharing((v) => !v)} activeOpacity={0.8}>
              <View style={{ flex: 1 }}>
                <Text style={styles.shareTitle}>Meri live location</Text>
                <Text style={styles.shareSub}>
                  {sharing
                    ? role === "driver"
                      ? "Confirmed passengers ko dikh rahi hai"
                      : "Sirf driver ko dikh rahi hai, doosre passengers ko nahi"
                    : "Band hai, kisi ko nahi dikh rahi"}
                </Text>
              </View>
              <View style={[styles.switchTrack, sharing && styles.switchTrackOn]}>
                <View style={[styles.switchThumb, sharing && styles.switchThumbOn]} />
              </View>
            </TouchableOpacity>
            )}

            {role === "driver" && (
              <TouchableOpacity style={[styles.shareRow, { marginTop: spacing.sm }]} onPress={() => setVoiceOn((v) => !v)} activeOpacity={0.8}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.shareTitle}>Awaaz me batao</Text>
                  <Text style={styles.shareSub}>Agla pickup aur passengers ke update bol kar sunayega</Text>
                </View>
                <View style={[styles.switchTrack, voiceOn && styles.switchTrackOn]}>
                  <View style={[styles.switchThumb, voiceOn && styles.switchThumbOn]} />
                </View>
              </TouchableOpacity>
            )}

            {role === "driver" &&
              canCompleteTrip(data.ride.departureAt, data.ride.status, data.passengers.length, now) && (
                <TouchableOpacity
                  style={styles.doneBtn}
                  onPress={() =>
                    confirmCompleteTrip(rideId, data.passengers.reduce((n, r) => n + r.seats, 0), () =>
                      navigation.replace("DriverRides")
                    )
                  }
                >
                  <Text style={styles.doneText}>✓  Trip poori ho gayi</Text>
                </TouchableOpacity>
              )}
            {role === "driver" && (
              <Text style={styles.safety}>
                Gaadi chalate waqt phone mat chalao. Pickup par pahunchna aur passengers ka aana app apne aap pata karke sabko bata deta hai.
              </Text>
            )}
          </>
        )}
      </ScrollView>
      {contact.sheet}
    </View>
  );
}

// Driver: one big, glanceable card for the next stop. While driving it is
// the only thing on the sheet.
function NextPickupCard({
  data,
  index,
  point,
  distanceM,
  riders,
  statuses,
  waitingUntil,
  driving,
}: {
  data: LiveData;
  index: number;
  point?: PickupPoint;
  distanceM: number | null;
  riders: Rider[];
  statuses: Record<string, TripStatus>;
  waitingUntil: number | null;
  driving: boolean;
}) {
  if (!point) {
    return (
      <View style={[styles.nextCard, driving && styles.nextCardDriving]}>
        <Text style={[styles.nextLabel, driving && styles.nextLabelDriving]}>Sab pickups ho gaye</Text>
        <Text style={[styles.nextTitle, driving && styles.nextTitleDriving]}>{data.ride.to.name} ki taraf chalo</Text>
      </View>
    );
  }
  return (
    <View style={[styles.nextCard, driving && styles.nextCardDriving]}>
      <Text style={[styles.nextLabel, driving && styles.nextLabelDriving]}>
        {driving ? "Driving mode · phone mat chhuo · " : ""}Agla pickup {index + 1}
      </Text>
      <Text style={[styles.nextTitle, driving && styles.nextTitleDriving]} numberOfLines={2}>
        {point.name}
      </Text>
      <Text style={[styles.nextMeta, driving && styles.nextMetaDriving]}>
        {distanceM === null
          ? formatTime(pickupTime(data.ride.departureAt, point.offsetMin))
          : distanceM < 120
          ? "Aap yahan pahunch gaye"
          : `${formatDistance(distanceM)} · lagbhag ${etaMinutes(distanceM)} min`}
      </Text>
      {waitingUntil && (
        <View style={styles.rowBetween}>
          <Text style={[styles.nextMeta, driving && styles.nextMetaDriving]}>Wait timer</Text>
          <Countdown until={waitingUntil} style={[styles.nextTimer, driving && styles.nextTitleDriving]} />
        </View>
      )}
      <View style={styles.nextRiders}>
        {riders.map((r) => {
          const st = statuses[r.userId];
          const here = st?.code === "at_pickup";
          return (
            <View key={r.userId} style={[styles.riderChip, here && styles.riderChipHere]}>
              <Text style={[styles.riderChipText, here && styles.riderChipTextHere]}>
                {here ? "✓ " : ""}
                {r.name ?? "Passenger"} ({r.seats}){st && !here ? ` · ${statusText(st)}` : ""}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function PassengerPanel({
  data,
  now,
  driverPos,
  myPoint,
  driverStatus,
  approach,
  live,
  myPos,
  sharing,
  me,
  onFocus,
  onToggleShare,
  onChat,
  onCall,
}: {
  data: LiveData;
  now: number;
  driverPos: Pos | null;
  myPoint?: PickupPoint;
  driverStatus?: TripStatus;
  approach: { distanceM: number } | null;
  live: boolean;
  myPos: Pos | null;
  sharing: boolean;
  me: { name?: string; photo?: string | null };
  onFocus: (p: Pos) => void;
  onToggleShare: () => void;
  onChat: () => void;
  onCall: () => void;
}) {
  const waitMin = data.ride.waitMin ?? 3;
  const myIndex = myPoint ? ridePickupPoints(data.ride).indexOf(myPoint) : -1;
  const arrivedHere = driverStatus?.code === "arrived" && driverStatus.pointIndex === myIndex;
  const waitUntil = arrivedHere ? driverStatus!.at + waitMin * 60_000 : null;
  const v = data.vehicle;
  const dist = driverPos && myPoint ? distanceMeters(toLL(driverPos), toLatLng(myPoint)) : null;
  const stale = driverPos ? now - driverPos.at > STALE_MS : false;
  const apart = driverPos && myPos ? distanceMeters(toLL(driverPos), toLL(myPos)) : null;
  return (
    <>
      {live && (
        <View style={styles.card}>
          <Text style={styles.sectionLabelTight}>Live location</Text>
          <PersonRow
            first
            name={data.driver.name}
            photo={data.driver.photo}
            color={PERSON_COLORS.driver}
            title={`${data.driver.name ?? "Driver"} · Driver`}
            live={!driverPos ? "off" : stale ? "stale" : "live"}
            status={
              !driverPos
                ? "Abhi location share nahi ki"
                : stale
                ? `Aakhri update ${formatTime(new Date(driverPos.at))} · network slow ho sakta hai`
                : `Live · update ${timeAgo(driverPos.at, now)}`
            }
            right={apart !== null ? <Text style={styles.apart}>aapse{"\n"}{formatDistance(apart)}</Text> : undefined}
            onPress={driverPos ? () => onFocus(driverPos) : undefined}
          />
          <PersonRow
            name={me.name}
            photo={me.photo}
            color={PERSON_COLORS.me}
            title="Aap"
            live={sharing && myPos ? "live" : "off"}
            status={
              sharing
                ? myPos
                  ? "Live · sirf aapke driver ko dikh rahi hai"
                  : "Aapki location dhoondh rahe hain…"
                : "Sharing band hai, driver ko nahi dikh rahi"
            }
            right={
              <TouchableOpacity onPress={onToggleShare} hitSlop={8}>
                <Text style={[styles.shareToggle, !sharing && { color: colors.accentDark }]}>
                  {sharing ? "Band karo" : "Share karo"}
                </Text>
              </TouchableOpacity>
            }
            onPress={myPos ? () => onFocus(myPos) : undefined}
          />
        </View>
      )}

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{data.driver.name ?? "Driver"}</Text>
            {v && (
              <Text style={styles.cardSub}>
                {[v.color, v.make, v.model].filter(Boolean).join(" ")}
              </Text>
            )}
          </View>
          {v?.plateNo && <Text style={styles.plate}>{v.plateNo}</Text>}
        </View>
        <View style={styles.hr} />
        {waitUntil && now < waitUntil ? (
          <View style={styles.arrivedBox}>
            <Text style={styles.arrivedTitle}>Driver aapke pickup point par hai</Text>
            <View style={styles.rowBetween}>
              <Text style={styles.arrivedSub}>Itni der aur rukega:</Text>
              <Countdown until={waitUntil} style={styles.arrivedTimer} />
            </View>
          </View>
        ) : approach && !arrivedHere ? (
          <View style={[styles.arrivedBox, { backgroundColor: colors.amberTint }]}>
            <Text style={[styles.arrivedTitle, { color: colors.amberDark }]}>Driver paas aa raha hai, pickup point par aa jao</Text>
          </View>
        ) : null}
        {driverStatus && <Text style={styles.statusLine}>● {statusText(driverStatus)} · {timeAgo(driverStatus.at, now)}</Text>}
        {driverPos ? (
          <>
            <Text style={styles.bigLine}>
              {dist !== null && dist < 80
                ? "Driver aapke pickup point par hai"
                : dist !== null
                ? `Pickup se ${formatDistance(dist)} door · lagbhag ${etaMinutes(dist)} min`
                : "Driver ki location mil gayi"}
            </Text>
            <Text style={[styles.cardSub, stale && { color: colors.amberDark }]}>
              Location update: {timeAgo(driverPos.at, now)}
              {stale ? " (network slow ho sakta hai)" : ""}
            </Text>
          </>
        ) : (
          <Text style={styles.cardSub}>Driver ne abhi live location share nahi ki. Share karte hi yahan dikhegi.</Text>
        )}
      </View>

      {myPoint && (
        <View style={styles.card}>
          <Text style={styles.sectionLabelTight}>Aapka pickup point</Text>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{myPoint.name}</Text>
              <Text style={styles.cardSub}>
                {formatTime(pickupTime(data.ride.departureAt, myPoint.offsetMin))}
                {myPoint.note ? ` · ${myPoint.note}` : ""}
              </Text>
              <Text style={styles.cardSub}>Driver yahan {waitMin} min tak rukega</Text>
            </View>
            <TouchableOpacity style={styles.smallBtn} onPress={() => openDirections(myPoint)}>
              <Text style={styles.smallBtnText}>Directions</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      <View style={styles.contactRow}>
        <TouchableOpacity style={styles.chatLink} onPress={onChat}>
          <ChatIcon size={15} color={colors.blue} />
          <Text style={styles.chatLinkText}>Message driver</Text>
        </TouchableOpacity>
        <View style={styles.contactDivider} />
        <TouchableOpacity style={styles.chatLink} onPress={onCall}>
          <PhoneIcon size={15} color={colors.accentDark} />
          <Text style={[styles.chatLinkText, { color: colors.accentDark }]}>Call driver</Text>
        </TouchableOpacity>
      </View>
    </>
  );
}

function DriverPanel({
  data,
  now,
  points,
  riderPos,
  statuses,
  myPos,
  onFocus,
  onChat,
  onCall,
}: {
  data: LiveData;
  now: number;
  points: PickupPoint[];
  riderPos: Record<string, Pos>;
  statuses: Record<string, TripStatus>;
  myPos: Pos | null;
  onFocus: (p: Pos) => void;
  onChat: (r: Rider) => void;
  onCall: (r: Rider) => void;
}) {
  if (data.passengers.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.cardSub}>Is ride me abhi koi confirmed passenger nahi hai.</Text>
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <Text style={styles.sectionLabelTight}>Passengers</Text>
      {data.passengers.map((r, idx) => {
        const pt = pointOf(points, r);
        const ptIndex = pt ? points.indexOf(pt) + 1 : 1;
        const pos = riderPos[r.userId];
        const st = statuses[r.userId];
        const dist = pos && pt ? distanceMeters(toLL(pos), toLatLng(pt)) : null;
        return (
          <View key={r.bookingId} style={[styles.riderRow, idx > 0 && styles.riderRowBorder]}>
            <View>
              <Avatar name={r.name} photo={r.photo} size={40} color={PERSON_COLORS.rider} />
              {pos && <View style={[styles.liveDot, now - pos.at > STALE_MS && { backgroundColor: colors.amber }]} />}
            </View>
            <TouchableOpacity style={{ flex: 1 }} disabled={!pos} onPress={() => pos && onFocus(pos)}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {r.name ?? "Passenger"} · {r.seats} seat
              </Text>
              <Text style={styles.cardSub} numberOfLines={1}>
                Pickup {ptIndex}: {pt?.name ?? data.ride.from.name}
                {pt ? ` · ${formatTime(pickupTime(data.ride.departureAt, pt.offsetMin))}` : ""}
              </Text>
              {st && <Text style={styles.statusLine}>● {statusText(st)} · {timeAgo(st.at, now)}</Text>}
              <Text style={styles.cardSub}>
                {pos
                  ? dist !== null && dist < 80
                    ? `Pickup point par hai · ${timeAgo(pos.at, now)}`
                    : `Pickup se ${formatDistance(dist ?? 0)} door${myPos ? ` · aapse ${formatDistance(distanceMeters(toLL(pos), toLL(myPos)))}` : ""} · ${timeAgo(pos.at, now)}`
                  : "Location share nahi ki"}
              </Text>
            </TouchableOpacity>
            <CallButton onPress={() => onCall(r)} />
            <TouchableOpacity style={styles.iconBtn} onPress={() => onChat(r)} hitSlop={6}>
              <ChatIcon size={16} color={colors.blue} />
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, backgroundColor: colors.bg },
  errorText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.ink700, textAlign: "center" },
  mapArea: { flex: 1, minHeight: 280 },
  connChip: {
    position: "absolute",
    top: spacing.md,
    left: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  connOn: {},
  connOff: {},
  connDot: { width: 8, height: 8, borderRadius: 4 },
  doneBtn: {
    marginTop: spacing.lg,
    paddingVertical: 14,
    borderRadius: radii.md,
    backgroundColor: colors.accent,
    alignItems: "center",
  },
  doneText: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.white },
  apart: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink700, textAlign: "right" },
  shareToggle: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.danger },
  liveDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: colors.white,
  },
  connText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.ink700 },
  recenter: {
    position: "absolute",
    right: spacing.md,
    bottom: spacing.xxl + spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  recenterText: { fontFamily: fonts.bold, fontSize: 12, color: colors.accentDark },
  sheet: {
    flexGrow: 0,
    maxHeight: "55%",
    backgroundColor: colors.bg,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    marginTop: -radii.xxl,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.amberTint,
    marginBottom: spacing.md,
  },
  bannerDanger: { backgroundColor: colors.dangerTint },
  bannerText: { flex: 1, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.amberDark },
  card: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  cardTitle: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink900 },
  cardSub: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  bigLine: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.ink900 },
  statusLine: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark, marginBottom: 4, marginTop: 2 },
  plate: {
    fontFamily: fonts.extrabold,
    fontSize: 13,
    letterSpacing: 0.6,
    color: colors.ink900,
    backgroundColor: colors.amberTint,
    borderWidth: 1.5,
    borderColor: colors.amber,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  hr: { height: 1, backgroundColor: colors.border, marginVertical: spacing.md },
  sectionLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  sectionLabelTight: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
  },
  smallBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.blueTint },
  smallBtnText: { fontFamily: fonts.bold, fontSize: 12, color: colors.blue },
  contactRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.lg, marginBottom: spacing.sm },
  contactDivider: { width: 1, height: 16, backgroundColor: colors.border },
  chatLink: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: spacing.sm, marginBottom: spacing.sm },
  chatLinkText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.blue },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md },
  action: {
    minWidth: 96,
    alignItems: "center",
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    borderWidth: 1.5,
    borderColor: colors.accent,
    backgroundColor: colors.surface,
  },
  actionActive: { backgroundColor: colors.accent },
  actionText: { fontFamily: fonts.bold, fontSize: 13, color: colors.accentDark },
  actionTextActive: { color: colors.white },
  shareRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
  },
  shareTitle: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  shareSub: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 2 },
  switchTrack: { width: 42, height: 25, borderRadius: 999, backgroundColor: colors.ink200, padding: 2.5, justifyContent: "center" },
  switchTrackOn: { backgroundColor: colors.accent },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.white },
  switchThumbOn: { transform: [{ translateX: 17 }] },
  safety: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: spacing.md, textAlign: "center" },
  riderRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: spacing.sm },
  riderRowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  riderAvatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" },
  riderAvatarText: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.white },
  iconBtn: { padding: 4 },
  dropDot: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.ink900, borderWidth: 3, borderColor: colors.white },
  ptPin: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  ptPinMine: { backgroundColor: colors.accent, borderColor: colors.accentDark, width: 30, height: 30, borderRadius: 15 },
  ptPinText: { fontFamily: fonts.extrabold, fontSize: 11, color: colors.accentDark },
  ptPinTextMine: { color: colors.white, fontSize: 13 },
  riderPin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.blue,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  riderPinText: { fontFamily: fonts.extrabold, fontSize: 12, color: colors.white },
  nextCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  nextCardDriving: { backgroundColor: colors.ink900, borderColor: colors.ink900, paddingVertical: spacing.xl },
  nextLabel: { fontFamily: fonts.bold, fontSize: 11, color: colors.ink500, textTransform: "uppercase", letterSpacing: 0.4 },
  nextLabelDriving: { color: "#3DDC97" },
  nextTitle: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.ink900, marginTop: 4 },
  nextTitleDriving: { color: colors.white, fontSize: 24 },
  nextMeta: { fontFamily: fonts.semibold, fontSize: 13, color: colors.ink500, marginTop: 4 },
  nextMetaDriving: { color: colors.ink200, fontSize: 16 },
  nextTimer: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.accentDark, marginTop: 4 },
  nextRiders: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginTop: spacing.md },
  riderChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.ink100 },
  riderChipHere: { backgroundColor: colors.accent },
  riderChipText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink700 },
  riderChipTextHere: { color: colors.white },
  arrivedBox: { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.accentTint, marginBottom: spacing.md },
  arrivedTitle: { fontFamily: fonts.extrabold, fontSize: 14.5, color: colors.accentDark },
  arrivedSub: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink700 },
  arrivedTimer: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.accentDark },
  carWrap: { width: 58, height: 58, alignItems: "center", justifyContent: "center" },
  headingRing: { position: "absolute", width: 58, height: 58, alignItems: "center" },
  headingArrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderBottomWidth: 10,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderBottomColor: colors.accent,
  },
  carPin: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.ink900,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
});
