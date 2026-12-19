import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useEffect, useRef, useState } from "react";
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
import { BikeIcon, CalendarIcon, IdCardIcon, CarIcon, ClockIcon, MegaphoneIcon, PinIcon, PlusCircleIcon, XIcon } from "../components/icons";
import LocationAutocomplete, { Place } from "../components/LocationAutocomplete";
import PickupPointPicker, { DraftPickupPoint } from "../components/PickupPointPicker";
import RideMap, { RouteChoice, RouteChoiceList } from "../components/RideMap";
import { RootStackParamList } from "../navigation/RootNavigator";
import { useFreshUser } from "../utils/useFreshUser";
import { useKycGate } from "../components/KycGate";
import { isKycError, missingKycSteps } from "../utils/verification";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Vehicle } from "../types";
import { dateChoices, departureFor } from "../utils/dates";
import { distanceAlongRouteMeters, routeLine } from "../utils/geo";
import { KeyboardScroll } from "../components/KeyboardAware";

type Props = NativeStackScreenProps<RootStackParamList, "PublishRide">;

// One road the driver can take, with its price band.
// cap: the most a driver may ask on this route (set by Nikal), or null.
type RouteOption = {
  index: number;
  summary?: string;
  durationMin?: number;
  distanceKm: number;
  recommended: number;
  min: number;
  max: number;
  cap?: number | null;
  polyline?: string | null;
};

// routes: the roads to choose from (one, through the stops, once stops are
// placed). viaOrder/viaEtaMin: for each stop sent, its place on the route
// and when the car gets there (minutes after departure).
type PriceSuggestion = RouteOption & {
  routes?: RouteOption[];
  viaOrder?: number[] | null;
  viaEtaMin?: (number | null)[] | null;
};

const MAX_PICKUP_POINTS = 8;

// A stop being placed, with an id of its own: the list is re-ordered when the
// route through the stops comes back, so a position in it is not a stable
// way to say which stop is being edited or removed.
type DraftStop = DraftPickupPoint & { id: string };
let nextStopId = 1;
const withId = (p: DraftPickupPoint): DraftStop => ({ ...p, id: `s${nextStopId++}` });
const coordKey = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

function hoursLabel(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} ghante${m ? ` ${m} min` : ""}` : `${m} min`;
}
const WAIT_CHOICES = [2, 3, 5, 10];
const MIN_LEAD_MIN = 10; // same as the server: departure at least this far ahead

function clockAt(hour: number, minute: number, offsetMin: number) {
  const total = (hour * 60 + minute + offsetMin) % (24 * 60);
  const d = new Date();
  d.setHours(Math.floor(total / 60), total % 60, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

const DATE_CHOICE_COUNT = 21;
const PRICE_STEP = 10;
const MIN_PRICE = 20;

export default function PublishRideScreen({ navigation, route: navRoute }: Props) {
  // Set when the driver taps "Ride again" on a finished ride: everything is
  // filled in from that ride, and only the date(s) still need choosing.
  const repeat = navRoute.params?.repeat;
  const { user } = useFreshUser();
  const kycMissing = missingKycSteps(user);
  const kycGate = useKycGate();
  const insets = useSafeAreaInsets();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState<string | undefined>(repeat?.vehicleId);
  const [from, setFrom] = useState<Place | null>(repeat?.from ?? null);
  const [to, setTo] = useState<Place | null>(repeat?.to ?? null);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [hour, setHour] = useState(repeat?.hour ?? 8);
  const [minute, setMinute] = useState(repeat?.minute ?? 0);
  const [seatsTotal, setSeatsTotal] = useState(repeat?.seatsTotal ?? 2);
  const [pricePerSeat, setPricePerSeat] = useState(repeat?.pricePerSeat ?? 0);
  const [suggestion, setSuggestion] = useState<PriceSuggestion | null>(null);
  // Which of Google's alternative roads the driver picked (no stops yet).
  const [routeIndex, setRouteIndex] = useState(0);
  const repeatRoutePicked = useRef(false);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [priceTouched, setPriceTouched] = useState(!!repeat);
  const [autoConfirm, setAutoConfirm] = useState(repeat ? repeat.approval === "auto" : true);
  const [submitting, setSubmitting] = useState(false);
  const [pickupPoints, setPickupPoints] = useState<DraftStop[]>(() => (repeat?.pickupPoints ?? []).map(withId));
  const [waitMin, setWaitMin] = useState(repeat?.waitMin ?? 3);
  // null: picker closed; "new": adding a stop; otherwise the id of the stop being edited.
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = editingId && editingId !== "new" ? pickupPoints.find((p) => p.id === editingId) ?? null : null;

  const fromLatLng = from ? { latitude: from.lat, longitude: from.lng } : undefined;
  const toLatLng = to ? { latitude: to.lat, longitude: to.lng } : undefined;
  const routeOptions = suggestion?.routes?.length ? suggestion.routes : suggestion ? [suggestion] : [];
  const priceSuggestion: RouteOption | null = routeOptions[routeIndex] ?? routeOptions[0] ?? null;
  const route = fromLatLng && toLatLng ? routeLine(priceSuggestion?.polyline, fromLatLng, toLatLng) : undefined;
  // Google's alternative roads, to pick on the map. Only while no stop along
  // the way is placed: with stops the route goes through them.
  const canChooseRoute =
    !!from && routeOptions.length > 1 && pickupPoints.every((p) => coordKey(p) === coordKey(from));
  const routeChoices: RouteChoice[] | undefined =
    canChooseRoute && fromLatLng && toLatLng
      ? routeOptions.map((r, i) => ({
          line: routeLine(r.polyline, fromLatLng, toLatLng),
          title: r.durationMin ? hoursLabel(r.durationMin) : `Route ${i + 1}`,
          subtitle: [
            `${Math.round(r.distanceKm)} km`,
            r.summary ? `via ${r.summary}` : null,
            `₹${r.min}-₹${r.max} / seat`,
          ]
            .filter(Boolean)
            .join(" · "),
          tag: i === 0 ? "Fastest" : undefined,
        }))
      : undefined;
  const [mapOpen, setMapOpen] = useState(false);
  // The stops, as a set (order-free): the route is fetched again when one is
  // added, moved or removed, not when they are just put in order.
  const viaKey = pickupPoints.map(coordKey).sort().join("|");

  function savePickupPoint(point: DraftPickupPoint) {
    const id = editingId;
    setPickupPoints((prev) => {
      const next =
        id && id !== "new" && prev.some((p) => p.id === id)
          ? prev.map((p) => (p.id === id ? { ...point, id } : p))
          : [...prev, withId(point)];
      return next.sort((a, b) => a.offsetMin - b.offsetMin);
    });
    setEditingId(null);
  }

  function addStartAsPickup() {
    if (!from) return;
    setPickupPoints((prev) =>
      [withId({ name: from.name, lat: from.lat, lng: from.lng, offsetMin: 0 }), ...prev].sort((a, b) => a.offsetMin - b.offsetMin)
    );
  }

  // Seat price from the start to each stop, by distance: what a passenger
  // boarding at the start pays to get off there. Approximate (the server
  // also applies the minimum fare).
  function fareToStop(p: DraftPickupPoint) {
    if (!route || route.length < 2 || !priceSuggestion?.distanceKm || !pricePerSeat) return null;
    const km = distanceAlongRouteMeters({ latitude: p.lat, longitude: p.lng }, route) / 1000;
    return { km: Math.round(km), fare: Math.round((pricePerSeat * Math.min(1, km / priceSuggestion.distanceKm)) / 5) * 5 };
  }

  const startIsPickup = !!from && pickupPoints.some((p) => p.lat === from.lat && p.lng === from.lng);

  // The real road route, once it has loaded (for the picker's time guess).
  const routeForCheck = priceSuggestion?.polyline ? route : undefined;

  // Selected dates whose departure would already be in the past (or too soon).
  const tooSoonDates = selectedDates.filter(
    (k) => departureFor(k, hour, minute).getTime() < Date.now() + MIN_LEAD_MIN * 60_000
  );

  useEffect(() => {
    api.get("/vehicles").then(({ data }) => {
      setVehicles(data);
      // Keep the repeated ride's vehicle if the driver still has it.
      setVehicleId((cur) => (cur && data.some((v: Vehicle) => v._id === cur) ? cur : data[0]?._id));
    });
  }, []);

  useEffect(() => {
    if (!from || !to) {
      setSuggestion(null);
      return;
    }
    let cancelled = false;
    setSuggestionLoading(true);
    // The route goes through every stop; Google puts them in driving order.
    const sent = pickupPoints.map((p) => ({ lat: p.lat, lng: p.lng }));
    const timer = setTimeout(() => {
      api
        .get("/rides/price-suggestion", {
          params: {
            fromLat: from.lat,
            fromLng: from.lng,
            toLat: to.lat,
            toLng: to.lng,
            ...(sent.length ? { via: sent.map((p) => `${p.lat},${p.lng}`).join("|") } : {}),
          },
        })
        .then(({ data }: { data: PriceSuggestion }) => {
          if (cancelled) return;
          setSuggestion(data);
          const options = data.routes?.length ? data.routes : [data];
          // Stops along the way give one route through them; a stop only at
          // the start keeps the road the driver picked.
          let index = Math.min(routeIndex, options.length - 1);
          // Ride again: the road the original ride took, by its length.
          if (repeat?.distanceKm && !repeatRoutePicked.current && options.length > 1) {
            repeatRoutePicked.current = true;
            const diff = (o: RouteOption) => Math.abs(o.distanceKm - repeat.distanceKm!);
            const best = options.reduce((b, o, i) => (diff(o) < diff(options[b]) ? i : b), 0);
            if (diff(options[best]) <= 3) index = best;
          }
          if (index !== routeIndex) setRouteIndex(index);
          const chosen = options[index];
          if (!priceTouched) setPricePerSeat(chosen.recommended);
          else if (chosen.cap) setPricePerSeat((p) => Math.min(p, chosen.cap!));
          // Put the stops in route order, with Google's driving time for
          // every stop whose time was not set by hand.
          if (data.viaOrder && data.viaEtaMin) {
            const rank = new Map(sent.map((p, i) => [coordKey(p), data.viaOrder![i]]));
            const eta = new Map(sent.map((p, i) => [coordKey(p), data.viaEtaMin![i]]));
            setPickupPoints((prev) => {
              const timed = prev.map((p) => {
                const t = eta.get(coordKey(p));
                return p.timeAuto && t != null ? { ...p, offsetMin: Math.min(720, t), timeAuto: true } : p;
              });
              return timed.sort((a, b) => (rank.get(coordKey(a)) ?? 99) - (rank.get(coordKey(b)) ?? 99));
            });
          }
        })
        .catch(() => {
          if (!cancelled) setSuggestion(null);
        })
        .finally(() => {
          if (!cancelled) setSuggestionLoading(false);
        });
    }, sent.length ? 400 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, to?.lat, to?.lng, viaKey]);

  function chooseRoute(index: number) {
    setRouteIndex(index);
    const chosen = routeOptions[index];
    if (!chosen) return;
    if (!priceTouched) setPricePerSeat(chosen.recommended);
    else if (chosen.cap) setPricePerSeat((p) => Math.min(p, chosen.cap!));
  }

  function toggleDate(key: string) {
    setSelectedDates((prev) => (prev.includes(key) ? prev.filter((d) => d !== key) : [...prev, key]));
  }

  function priceState(): "low" | "good" | "high" | null {
    if (!priceSuggestion) return null;
    if (pricePerSeat < priceSuggestion.min) return "low";
    if (pricePerSeat > priceSuggestion.max) return "high";
    return "good";
  }

  async function publish() {
    if (!(await kycGate.ensure("driver"))) return;
    if (!vehicleId) {
      Alert.alert("Pehle ek vehicle add karo (Profile screen se)");
      return;
    }
    if (!from || !to) {
      Alert.alert("From/To address chunna zaroori hai");
      return;
    }
    if (pickupPoints.length === 0) {
      Alert.alert(
        "Stop zaroori hai",
        "Map par kam se kam ek stop lagao jahan passengers aapka intezaar karenge. Raste ke har shehar me stop lagao, taaki wahan ke passengers bhi ride dhoondh sakein."
      );
      return;
    }
    if (suggestionLoading) {
      Alert.alert("Route ban raha hai", "Ek second ruko, stops ke hisaab se route aur price update ho rahe hain.");
      return;
    }
    if (selectedDates.length === 0) {
      Alert.alert("Kam se kam ek date chuno");
      return;
    }
    if (tooSoonDates.length > 0) {
      Alert.alert(
        "Yeh time nikal chuka hai",
        `Aaj ke liye departure kam se kam ${MIN_LEAD_MIN} minute baad ka chuno, ya aaj ki date hata do.`
      );
      return;
    }
    if (!pricePerSeat) {
      Alert.alert("Price per seat set karo");
      return;
    }

    setSubmitting(true);
    let successCount = 0;
    let lastError = "";
    for (const dateKey of selectedDates) {
      try {
        await api.post("/rides", {
          vehicleId,
          from,
          to,
          departureAt: departureFor(dateKey, hour, minute).toISOString(),
          seatsTotal,
          pricePerSeat,
          approval: autoConfirm ? "auto" : "manual",
          pickupPoints: pickupPoints.map(({ timeAuto, id, ...p }) => p),
          waitMin,
          // The road picked from the alternatives (only matters without stops
          // along the way: with stops, the route goes through them).
          routeIndex: routeOptions.length > 1 ? routeIndex : undefined,
        });
        successCount += 1;
      } catch (err: any) {
        if (isKycError(err)) {
          setSubmitting(false);
          kycGate.show("driver");
          return;
        }
        lastError = err?.response?.data?.message ?? err.message;
      }
    }
    setSubmitting(false);

    if (successCount === selectedDates.length) {
      const msg = successCount > 1 ? `${successCount} rides publish ho gayi` : "Ride publish ho gayi";
      const when = selectedDates
        .map((d) => departureFor(d, hour, minute).toLocaleDateString([], { day: "numeric", month: "short" }))
        .join(", ");
      const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      Alert.alert(
        msg,
        `${from.name} → ${to.name}\n${when} · ${time}\n${seatsTotal} seat · ₹${pricePerSeat} / seat · ${pickupPoints.length} stop${pickupPoints.length > 1 ? "s" : ""}\n\n` +
          (autoConfirm
            ? "Passengers ki booking turant confirm hogi, aapko notification aayega."
            : "Har request par aapko notification aayega, My Published Rides me approve karna."),
        [
          { text: "Home", onPress: () => navigation.popTo("Home") },
          { text: "Meri rides dekho", onPress: () => navigation.replace("DriverRides") },
        ],
        // Closing the message also leaves the form, so the same ride is not
        // published twice by mistake.
        { cancelable: true, onDismiss: () => navigation.popTo("Home") }
      );
    } else if (successCount > 0) {
      Alert.alert(
        "Kuch rides publish nahi ho payi",
        `${successCount}/${selectedDates.length} publish hui. ${lastError}`,
        [{ text: "OK", onPress: () => navigation.navigate("Home") }]
      );
    } else {
      Alert.alert("Publish failed", lastError);
    }
  }

  const state = priceState();
  const badgeStyle =
    state === "good"
      ? styles.badgeGood
      : state === "low"
      ? styles.badgeLow
      : state === "high"
      ? styles.badgeHigh
      : styles.badgeNeutral;
  const badgeTextStyle =
    state === "good"
      ? styles.badgeTextGood
      : state === "low"
      ? styles.badgeTextLow
      : state === "high"
      ? styles.badgeTextHigh
      : styles.badgeTextNeutral;

  return (
    <KeyboardScroll
      style={styles.screen}
      contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom, spacing.xxl) + spacing.xxxl }]}
    >
      {repeat && (
        <View style={styles.repeatNotice}>
          <CalendarIcon size={20} color={colors.accentDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.repeatNoticeTitle}>Same ride, nayi date</Text>
            <Text style={styles.kycNoticeText}>
              {repeat.from.name} → {repeat.to.name} ki saari details bhar di gayi hain. Neeche nayi date chuno; time, seats ya
              price chaho to badal sakte ho.
            </Text>
          </View>
        </View>
      )}
      {kycMissing.length > 0 && (
        <TouchableOpacity style={styles.kycNotice} onPress={() => navigation.navigate("Kyc", { mode: "driver" })} activeOpacity={0.85}>
          <IdCardIcon size={20} color={colors.amberDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.kycNoticeTitle}>Complete your KYC to publish rides</Text>
            <Text style={styles.kycNoticeText}>
              Pending: {kycMissing.map((m) => (m === "phone" ? "mobile number OTP verification" : "ID verification")).join(" and ")}.
              Tap to complete verification.
            </Text>
          </View>
        </TouchableOpacity>
      )}
      <Text style={styles.label}>Vehicle</Text>
      {vehicles.length === 0 && (
        <Text style={styles.warn}>Aapke paas koi vehicle nahi hai. Pehle Profile screen se Car/Bike add karo.</Text>
      )}
      <View style={styles.chipRow}>
        {vehicles.map((v) => {
          const active = vehicleId === v._id;
          return (
            <TouchableOpacity
              key={v._id}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setVehicleId(v._id)}
            >
              {v.type === "BIKE" ? (
                <BikeIcon size={16} color={active ? colors.white : colors.accent} />
              ) : (
                <CarIcon size={16} color={active ? colors.white : colors.accent} />
              )}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {v.make} {v.model}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.label, { marginTop: spacing.xxl }]}>Route</Text>
      <View style={styles.routeCard}>
        <View style={styles.connector} />

        <View style={styles.routeRow}>
          <View style={[styles.pinBadge, { backgroundColor: colors.accentTint }]}>
            <PinIcon size={15} color={colors.accentDark} />
          </View>
          <View style={{ flex: 1 }}>
            <LocationAutocomplete
              placeholder="From (kahan se nikloge?)"
              initialValue={repeat?.from.name}
              onSelect={setFrom}
              currentLocation
            />
          </View>
        </View>

        <View style={styles.divider} />

        <View style={styles.routeRow}>
          <View style={[styles.pinBadge, { backgroundColor: colors.ink100 }]}>
            <PinIcon size={15} color={colors.ink700} />
          </View>
          <View style={{ flex: 1 }}>
            <LocationAutocomplete placeholder="To (jagah ka naam)" initialValue={repeat?.to.name} onSelect={setTo} />
          </View>
        </View>
      </View>

      <View style={styles.labelRow}>
        <Text style={styles.label}>Stops (pickup & drop)</Text>
        <Text style={styles.labelHint}>
          {pickupPoints.length}/{MAX_PICKUP_POINTS}
        </Text>
      </View>
      <Text style={styles.helperText}>
        Raste ke har shehar me ek stop lagao (jaise metro station, toll plaza, chowk). Passengers kisi bhi stop se baith sakte hain aur aage ke
        kisi bhi stop par utar sakte hain. Kiraya utna hi lagega jitni doori tay karenge.
      </Text>

      {!from || !to ? (
        <View style={styles.pickupEmpty}>
          <Text style={styles.pickupEmptyText}>Pehle From aur To chuno, phir map par stops lagao.</Text>
        </View>
      ) : (
        <View style={styles.pickupCard}>
          <RideMap
            preview
            style={styles.pickupMap}
            from={fromLatLng}
            to={toLatLng}
            route={route}
            points={pickupPoints.map((p, i) => ({
              key: p.id,
              coordinate: { latitude: p.lat, longitude: p.lng },
              label: String(i + 1),
              title: p.name,
              description: clockAt(hour, minute, p.offsetMin),
            }))}
            onSelect={(key) => setEditingId(key)}
            expandTitle={routeChoices ? "Route chuno aur stops dekho" : undefined}
            routeChoices={routeChoices}
            routeIndex={routeIndex}
            onSelectRoute={chooseRoute}
            expanded={mapOpen}
            onExpandedChange={setMapOpen}
          />

          {suggestionLoading && !priceSuggestion && (
            <View style={styles.routeUpdating}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.pickupMeta}>Raste dhoondh rahe hain…</Text>
            </View>
          )}

          {routeChoices && (
            <View style={styles.routePick}>
              <View style={styles.routePickHead}>
                <Text style={styles.routePickTitle}>Aapka route kaunsa hai?</Text>
                <TouchableOpacity onPress={() => setMapOpen(true)} hitSlop={8}>
                  <Text style={styles.routePickLink}>Map par chuno</Text>
                </TouchableOpacity>
              </View>
              <RouteChoiceList choices={routeChoices} index={routeIndex} onSelect={chooseRoute} />
              <Text style={styles.routePickHint}>Jis raste se jaoge woh chuno. Stops isi raste ke shehron me lagao.</Text>
            </View>
          )}

          {pickupPoints.map((p, i) => {
            const toStop = fareToStop(p);
            return (
              <View key={p.id} style={styles.pickupRow}>
                <View style={styles.pickupNum}>
                  <Text style={styles.pickupNumText}>{i + 1}</Text>
                </View>
                <TouchableOpacity style={{ flex: 1 }} onPress={() => setEditingId(p.id)}>
                  <Text style={styles.pickupName} numberOfLines={1}>
                    {p.name}
                  </Text>
                  <Text style={styles.pickupMeta} numberOfLines={1}>
                    {clockAt(hour, minute, p.offsetMin)}
                    {toStop && toStop.km > 0 ? ` · ${toStop.km} km` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                  </Text>
                </TouchableOpacity>
                {toStop && toStop.km > 0 && (
                  <View style={styles.stopFare}>
                    <Text style={styles.stopFareValue}>~₹{toStop.fare}</Text>
                    <Text style={styles.stopFareLabel}>start se</Text>
                  </View>
                )}
                <TouchableOpacity
                  hitSlop={8}
                  style={styles.pickupRemove}
                  onPress={() => setPickupPoints((prev) => prev.filter((x) => x.id !== p.id))}
                >
                  <XIcon size={11} color={colors.ink500} />
                </TouchableOpacity>
              </View>
            );
          })}

          {pickupPoints.length > 0 && to && (
            <View style={styles.pickupRow}>
              <View style={[styles.pickupNum, { backgroundColor: colors.ink700 }]}>
                <PinIcon size={12} color={colors.white} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.pickupName} numberOfLines={1}>
                  {to.name}
                </Text>
                <Text style={styles.pickupMeta} numberOfLines={1}>
                  Manzil (sirf drop){priceSuggestion ? ` · ${Math.round(priceSuggestion.distanceKm)} km` : ""}
                </Text>
              </View>
              {!!pricePerSeat && (
                <View style={styles.stopFare}>
                  <Text style={styles.stopFareValue}>₹{pricePerSeat}</Text>
                  <Text style={styles.stopFareLabel}>poora route</Text>
                </View>
              )}
            </View>
          )}

          {suggestionLoading && pickupPoints.length > 0 && (
            <View style={styles.routeUpdating}>
              <ActivityIndicator size="small" color={colors.accent} />
              <Text style={styles.pickupMeta}>Stops se hokar route aur time update ho rahe hain…</Text>
            </View>
          )}

          {pickupPoints.length < MAX_PICKUP_POINTS && (
            <View style={styles.pickupActions}>
              <TouchableOpacity style={styles.pickupAddBtn} onPress={() => setEditingId("new")}>
                <PlusCircleIcon size={16} color={colors.accentDark} />
                <Text style={styles.pickupAddText}>Map par stop lagao</Text>
              </TouchableOpacity>
              {!startIsPickup && (
                <TouchableOpacity style={styles.pickupQuickBtn} onPress={addStartAsPickup}>
                  <Text style={styles.pickupQuickText} numberOfLines={1}>
                    + Start location ({from.name})
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      )}

      {fromLatLng && (
        <PickupPointPicker
          visible={editingId !== null}
          initial={editing}
          start={
            pickupPoints.length
              ? { latitude: pickupPoints[pickupPoints.length - 1].lat, longitude: pickupPoints[pickupPoints.length - 1].lng }
              : fromLatLng
          }
          route={route}
          routeForCheck={routeForCheck}
          avgKmh={
            priceSuggestion?.durationMin ? Math.max(15, priceSuggestion.distanceKm / (priceSuggestion.durationMin / 60)) : undefined
          }
          otherPoints={pickupPoints
            .filter((p) => p.id !== editingId)
            .map((p) => ({ latitude: p.lat, longitude: p.lng }))}
          departureHour={hour}
          departureMinute={minute}
          defaultOffsetMin={pickupPoints.length ? pickupPoints[pickupPoints.length - 1].offsetMin + 10 : 0}
          onSave={savePickupPoint}
          onClose={() => setEditingId(null)}
        />
      )}

      {pickupPoints.length > 0 && (
        <>
          <Text style={[styles.label, { marginTop: spacing.xl }]}>Har stop par kitni der rukoge?</Text>
          <View style={styles.waitRow}>
            {WAIT_CHOICES.map((m) => {
              const active = waitMin === m;
              return (
                <TouchableOpacity key={m} style={[styles.waitChip, active && styles.waitChipActive]} onPress={() => setWaitMin(m)}>
                  <Text style={[styles.waitChipText, active && styles.waitChipTextActive]}>{m} min</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.helperText}>
            Passengers ko pehle se dikhega, isliye koi "ruk jao" bolne ke liye call nahi karega.
          </Text>
        </>
      )}

      <View style={styles.labelRow}>
        <Text style={styles.label}>Date(s)</Text>
        {selectedDates.length > 0 && (
          <Text style={styles.labelHint}>{selectedDates.length} din select kiye</Text>
        )}
      </View>
      <Text style={styles.helperText}>Ek se zyada date chuno agar roz yehi ride chalate ho</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateRow}>
        {dateChoices(DATE_CHOICE_COUNT).map(({ key, label }) => {
          const active = selectedDates.includes(key);
          return (
            <TouchableOpacity
              key={key}
              style={[styles.dateChip, active && styles.dateChipActive]}
              onPress={() => toggleDate(key)}
            >
              <CalendarIcon size={13} color={active ? colors.white : colors.amberDark} />
              <Text style={[styles.dateChipText, active && styles.dateChipTextActive]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={[styles.label, { marginTop: spacing.xxl }]}>Departure time (nikalne ka time)</Text>
      <View style={styles.timeRow}>
        <ClockIcon size={16} color={colors.ink500} />
        <View style={styles.timeStepper}>
          <TouchableOpacity style={styles.stepperBtn} onPress={() => setHour((h) => (h + 23) % 24)}>
            <Text style={styles.stepperBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={styles.timeValue}>{String(hour).padStart(2, "0")}</Text>
          <TouchableOpacity style={[styles.stepperBtn, styles.stepperBtnAccent]} onPress={() => setHour((h) => (h + 1) % 24)}>
            <Text style={[styles.stepperBtnText, { color: colors.accentDark }]}>+</Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.timeColon}>:</Text>
        <View style={styles.timeStepper}>
          <TouchableOpacity style={styles.stepperBtn} onPress={() => setMinute((m) => (m + 45) % 60)}>
            <Text style={styles.stepperBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={styles.timeValue}>{String(minute).padStart(2, "0")}</Text>
          <TouchableOpacity style={[styles.stepperBtn, styles.stepperBtnAccent]} onPress={() => setMinute((m) => (m + 15) % 60)}>
            <Text style={[styles.stepperBtnText, { color: colors.accentDark }]}>+</Text>
          </TouchableOpacity>
        </View>
      </View>
      {tooSoonDates.length > 0 && (
        <Text style={styles.timeWarn}>
          Aaj ke liye {String(hour).padStart(2, "0")}:{String(minute).padStart(2, "0")} nikal chuka hai. Aage ka time chuno ya aaj ki date hata do.
        </Text>
      )}

      <Text style={[styles.label, { marginTop: spacing.xxl }]}>Seats</Text>
      <View style={styles.stepperRow}>
        <TouchableOpacity style={styles.stepperBtn} onPress={() => setSeatsTotal((n) => Math.max(1, n - 1))}>
          <Text style={styles.stepperBtnText}>−</Text>
        </TouchableOpacity>
        <Text style={styles.stepperValue}>{seatsTotal}</Text>
        <TouchableOpacity style={[styles.stepperBtn, styles.stepperBtnAccent]} onPress={() => setSeatsTotal((n) => Math.min(8, n + 1))}>
          <Text style={[styles.stepperBtnText, { color: colors.accentDark }]}>+</Text>
        </TouchableOpacity>
      </View>

      <Text style={[styles.label, { marginTop: spacing.xxl }]}>Price / seat</Text>
      <View style={styles.priceCard}>
        <View style={styles.priceRow}>
          <TouchableOpacity
            style={styles.priceStepperBtn}
            onPress={() => {
              setPriceTouched(true);
              setPricePerSeat((p) => Math.max(MIN_PRICE, p - PRICE_STEP));
            }}
          >
            <Text style={styles.priceStepperBtnText}>−</Text>
          </TouchableOpacity>
          <Text style={[styles.priceValue, state === "high" && styles.priceValueHigh]}>
            ₹{pricePerSeat || 0}
          </Text>
          <TouchableOpacity
            style={[styles.priceStepperBtn, styles.priceStepperBtnAccent]}
            onPress={() => {
              setPriceTouched(true);
              const cap = priceSuggestion?.cap;
              setPricePerSeat((p) => (cap ? Math.min(cap, p + PRICE_STEP) : p + PRICE_STEP));
            }}
          >
            <Text style={[styles.priceStepperBtnText, { color: colors.accentDark }]}>+</Text>
          </TouchableOpacity>
        </View>

        {suggestionLoading && <ActivityIndicator style={{ marginTop: spacing.md }} color={colors.accent} />}

        {priceSuggestion && !suggestionLoading && (
          <>
            <View style={[styles.badge, badgeStyle]}>
              <Text style={[styles.badgeText, badgeTextStyle]}>
                Recommended price: ₹{priceSuggestion.min} - ₹{priceSuggestion.max}
              </Text>
            </View>
            <Text style={styles.priceHint}>
              {state === "good" && "Ye price theek hai — passengers jaldi milenge."}
              {state === "low" && "Ye price kaafi kam hai — chaho to badha sakte ho."}
              {state === "high" && "Ye price zyada hai — passengers doosri ride se compare kar sakte hain."}
            </Text>
            <Text style={styles.priceDistance}>
              Route distance: ~{priceSuggestion.distanceKm} km
              {priceSuggestion.cap ? ` · Zyada se zyada ₹${priceSuggestion.cap}` : ""}
            </Text>
          </>
        )}

        {!priceSuggestion && !suggestionLoading && (
          <Text style={styles.priceHint}>From aur To chuno taake price suggestion mil sake.</Text>
        )}
      </View>

      <TouchableOpacity style={styles.toggleRow} onPress={() => setAutoConfirm((v) => !v)} activeOpacity={0.8}>
        <View style={{ flex: 1 }}>
          <Text style={styles.toggleTitle}>Auto-confirm bookings</Text>
          <Text style={styles.toggleSub}>
            {autoConfirm ? "Passengers seat turant confirm ho jayegi" : "Off — har request khud review karoge"}
          </Text>
        </View>
        <View style={[styles.switchTrack, autoConfirm && styles.switchTrackOn]}>
          <View style={[styles.switchThumb, autoConfirm && styles.switchThumbOn]} />
        </View>
      </TouchableOpacity>

      <TouchableOpacity style={styles.button} onPress={publish} disabled={submitting}>
        {submitting ? (
          <ActivityIndicator color={colors.white} />
        ) : (
          <>
            <MegaphoneIcon size={18} color={colors.white} />
            <Text style={styles.buttonText}>
              {selectedDates.length > 1 ? `Publish ${selectedDates.length} Rides` : "Publish Ride"}
            </Text>
          </>
        )}
      </TouchableOpacity>
      {kycGate.sheet}
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  kycNotice: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.amberTint,
    borderWidth: 1,
    borderColor: colors.amber,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  repeatNotice: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.accentTint,
    borderWidth: 1,
    borderColor: colors.accent,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  repeatNoticeTitle: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.accentDark, marginBottom: 3 },
  kycNoticeTitle: { fontFamily: fonts.extrabold, fontSize: 14, color: colors.amberDark, marginBottom: 3 },
  kycNoticeText: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 18, color: colors.ink700 },
  container: { padding: spacing.xl, paddingBottom: spacing.xxxl },
  label: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: spacing.sm,
  },
  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.xxl },
  labelHint: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.accentDark, marginBottom: spacing.sm },
  helperText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: -4, marginBottom: spacing.sm },
  warn: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.danger, marginBottom: spacing.sm },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  chipTextActive: { color: colors.white },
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
  routeRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, paddingVertical: spacing.md },
  pinBadge: { width: 30, height: 30, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  divider: { height: 1, backgroundColor: colors.border, marginLeft: 44 },
  pickupEmpty: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.ink200,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  pickupEmptyText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500, textAlign: "center" },
  pickupCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xxl,
    padding: spacing.sm,
  },
  pickupMap: { height: 200, borderRadius: radii.xl, marginBottom: spacing.xs },
  pickupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pickupNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  pickupNumText: { fontFamily: fonts.extrabold, fontSize: 12, color: colors.white },
  pickupName: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  pickupMeta: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 1 },
  pickupRemove: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  pickupActions: { padding: spacing.sm, gap: spacing.sm },
  pickupAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.accentTint,
  },
  pickupAddText: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.accentDark },
  pickupQuickBtn: { paddingVertical: 8, alignItems: "center" },
  pickupQuickText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accent },
  routePick: { marginTop: spacing.sm, paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
  routePickHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
  routePickTitle: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.ink900 },
  routePickLink: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.accentDark },
  routePickHint: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: spacing.xs },
  stopFare: { alignItems: "flex-end", marginRight: spacing.xs },
  stopFareValue: { fontFamily: fonts.extrabold, fontSize: 13, color: colors.accentDark },
  stopFareLabel: { fontFamily: fonts.semibold, fontSize: 10, color: colors.ink400 },
  routeUpdating: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: spacing.md },
  dateRow: { gap: spacing.sm, paddingVertical: 2 },
  waitRow: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  waitChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  waitChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  waitChipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink700 },
  waitChipTextActive: { color: colors.white },
  timeWarn: { fontFamily: fonts.semibold, fontSize: 12, color: colors.danger, marginTop: spacing.sm },
  dateChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  dateChipActive: { backgroundColor: colors.amber, borderColor: colors.amber },
  dateChipText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink700 },
  dateChipTextActive: { color: colors.white },
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  timeStepper: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  timeValue: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink900, minWidth: 28, textAlign: "center" },
  timeColon: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink500 },
  stepperRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: 14,
  },
  stepperBtn: { width: 24, height: 24, borderRadius: 7, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  stepperBtnAccent: { backgroundColor: colors.accentTint },
  stepperBtnText: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.ink700 },
  stepperValue: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.ink900 },
  priceCard: {
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
  },
  priceRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xxl },
  priceStepperBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  priceStepperBtnAccent: {},
  priceStepperBtnText: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.accent },
  priceValue: { fontFamily: fonts.extrabold, fontSize: 32, color: colors.accentDark, minWidth: 100, textAlign: "center" },
  priceValueHigh: { color: colors.danger },
  badge: { alignSelf: "center", marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: 8, borderRadius: radii.pill },
  badgeNeutral: { backgroundColor: colors.ink100 },
  badgeGood: { backgroundColor: colors.accentTint },
  badgeLow: { backgroundColor: colors.amberTint },
  badgeHigh: { backgroundColor: colors.dangerTint },
  badgeText: { fontFamily: fonts.bold, fontSize: 12.5 },
  badgeTextNeutral: { color: colors.ink700 },
  badgeTextGood: { color: colors.accentDark },
  badgeTextLow: { color: colors.amberDark },
  badgeTextHigh: { color: colors.dangerDark },
  priceHint: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, textAlign: "center", marginTop: spacing.sm },
  priceDistance: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink400, textAlign: "center", marginTop: 4 },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.xxl,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
  },
  toggleTitle: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  toggleSub: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500, marginTop: 2 },
  switchTrack: { width: 42, height: 25, borderRadius: 999, backgroundColor: colors.ink200, padding: 2.5, justifyContent: "center" },
  switchTrackOn: { backgroundColor: colors.accent },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.white },
  switchThumbOn: { transform: [{ translateX: 17 }] },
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
