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
import { BikeIcon, CalendarIcon, IdCardIcon, CarIcon, ClockIcon, MegaphoneIcon, PinIcon, PlusCircleIcon, XIcon } from "../components/icons";
import LocationAutocomplete, { Place } from "../components/LocationAutocomplete";
import PickupPointPicker, { DraftPickupPoint } from "../components/PickupPointPicker";
import RideMap from "../components/RideMap";
import { RootStackParamList } from "../navigation/RootNavigator";
import { useFreshUser } from "../utils/useFreshUser";
import { handleKycError, missingKycSteps, promptKyc } from "../utils/verification";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { Vehicle } from "../types";
import { dateChoices, departureFor } from "../utils/dates";
import { formatDistance, pickupOffRouteBy, routeLine } from "../utils/geo";
import { KeyboardScroll } from "../components/KeyboardAware";

type Props = NativeStackScreenProps<RootStackParamList, "PublishRide">;

// cap: the most a driver may ask on this route (set by Nikal), or null.
type PriceSuggestion = {
  distanceKm: number;
  recommended: number;
  min: number;
  max: number;
  cap?: number | null;
  polyline?: string | null;
};

const MAX_PICKUP_POINTS = 5;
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
  const [priceSuggestion, setPriceSuggestion] = useState<PriceSuggestion | null>(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const [priceTouched, setPriceTouched] = useState(!!repeat);
  const [autoConfirm, setAutoConfirm] = useState(repeat ? repeat.approval === "auto" : true);
  const [submitting, setSubmitting] = useState(false);
  const [pickupPoints, setPickupPoints] = useState<DraftPickupPoint[]>(repeat?.pickupPoints ?? []);
  const [waitMin, setWaitMin] = useState(repeat?.waitMin ?? 3);
  // null: picker closed; -1: adding a new point; otherwise the index being edited.
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const fromLatLng = from ? { latitude: from.lat, longitude: from.lng } : undefined;
  const toLatLng = to ? { latitude: to.lat, longitude: to.lng } : undefined;
  const route = fromLatLng && toLatLng ? routeLine(priceSuggestion?.polyline, fromLatLng, toLatLng) : undefined;

  function savePickupPoint(point: DraftPickupPoint) {
    setPickupPoints((prev) => {
      const next = editingIndex !== null && editingIndex >= 0 ? prev.map((p, i) => (i === editingIndex ? point : p)) : [...prev, point];
      return next.sort((a, b) => a.offsetMin - b.offsetMin);
    });
    setEditingIndex(null);
  }

  function addStartAsPickup() {
    if (!from) return;
    setPickupPoints((prev) =>
      [{ name: from.name, lat: from.lat, lng: from.lng, offsetMin: 0 }, ...prev].sort((a, b) => a.offsetMin - b.offsetMin)
    );
  }

  const startIsPickup = !!from && pickupPoints.some((p) => p.lat === from.lat && p.lng === from.lng);

  // Check points against the real road route only, once it has loaded.
  const routeForCheck = priceSuggestion?.polyline ? route : undefined;
  const offRoute = pickupPoints.map((p) => pickupOffRouteBy({ latitude: p.lat, longitude: p.lng }, routeForCheck));
  const offRouteCount = offRoute.filter((d) => d !== null).length;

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
      setPriceSuggestion(null);
      return;
    }
    let cancelled = false;
    setSuggestionLoading(true);
    api
      .get("/rides/price-suggestion", {
        params: { fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng },
      })
      .then(({ data }) => {
        if (cancelled) return;
        setPriceSuggestion(data);
        if (!priceTouched) setPricePerSeat(data.recommended);
        else if (data.cap) setPricePerSeat((p) => Math.min(p, data.cap));
      })
      .catch(() => {
        if (!cancelled) setPriceSuggestion(null);
      })
      .finally(() => {
        if (!cancelled) setSuggestionLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from?.lat, from?.lng, to?.lat, to?.lng]);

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
    if (kycMissing.length) {
      promptKyc(kycMissing, "publish a ride", () => navigation.navigate("Profile"));
      return;
    }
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
        "Pickup point zaroori hai",
        "Map par kam se kam ek jagah lagao jahan passengers aapka intezaar karenge. Isse raste me call nahi aayenge."
      );
      return;
    }
    if (offRouteCount > 0) {
      Alert.alert("Pickup point route se door hai", "Laal nishaan wale pickup point ko route ke paas le jao ya hata do.");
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
          pickupPoints,
          waitMin,
        });
        successCount += 1;
      } catch (err: any) {
        if (handleKycError(err, "publish a ride", () => navigation.navigate("Profile"))) {
          setSubmitting(false);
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
        `${from.name} → ${to.name}\n${when} · ${time}\n${seatsTotal} seat · ₹${pricePerSeat} / seat · ${pickupPoints.length} pickup point\n\n` +
          (autoConfirm
            ? "Passengers ki booking turant confirm hogi, aapko notification aayega."
            : "Har request par aapko notification aayega, My Published Rides me approve karna."),
        [
          { text: "Home", onPress: () => navigation.navigate("Home") },
          { text: "Meri rides dekho", onPress: () => navigation.navigate("DriverRides") },
        ]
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
        <TouchableOpacity style={styles.kycNotice} onPress={() => navigation.navigate("Profile")} activeOpacity={0.85}>
          <IdCardIcon size={20} color={colors.amberDark} />
          <View style={{ flex: 1 }}>
            <Text style={styles.kycNoticeTitle}>Complete your KYC to publish rides</Text>
            <Text style={styles.kycNoticeText}>
              Pending: {kycMissing.map((m) => (m === "phone" ? "mobile number OTP verification" : "ID verification")).join(" and ")}.
              Tap to complete it in your Profile.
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
            <LocationAutocomplete placeholder="From (jagah ka naam)" initialValue={repeat?.from.name} onSelect={setFrom} />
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
        <Text style={styles.label}>Pickup points</Text>
        <Text style={styles.labelHint}>
          {pickupPoints.length}/{MAX_PICKUP_POINTS}
        </Text>
      </View>
      <Text style={styles.helperText}>
        Passengers inhi jagah par aapka intezaar karenge, isliye raste me call karne ki zaroorat nahi padegi. Kam se kam 1 zaroori hai.
      </Text>

      {!from || !to ? (
        <View style={styles.pickupEmpty}>
          <Text style={styles.pickupEmptyText}>Pehle From aur To chuno, phir map par pickup points lagao.</Text>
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
              key: String(i),
              coordinate: { latitude: p.lat, longitude: p.lng },
              label: String(i + 1),
              title: p.name,
              description: clockAt(hour, minute, p.offsetMin),
            }))}
            onSelect={(key) => setEditingIndex(Number(key))}
          />

          {pickupPoints.map((p, i) => (
            <View key={`${p.lat},${p.lng},${i}`} style={styles.pickupRow}>
              <View style={[styles.pickupNum, offRoute[i] !== null && { backgroundColor: colors.danger }]}>
                <Text style={styles.pickupNumText}>{i + 1}</Text>
              </View>
              <TouchableOpacity style={{ flex: 1 }} onPress={() => setEditingIndex(i)}>
                <Text style={styles.pickupName} numberOfLines={1}>
                  {p.name}
                </Text>
                {offRoute[i] !== null ? (
                  <Text style={[styles.pickupMeta, { color: colors.danger }]} numberOfLines={1}>
                    Route se {formatDistance(offRoute[i]!)} door. Tap karke badlo
                  </Text>
                ) : (
                  <Text style={styles.pickupMeta} numberOfLines={1}>
                    {clockAt(hour, minute, p.offsetMin)}
                    {p.note ? ` · ${p.note}` : ""}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                hitSlop={8}
                style={styles.pickupRemove}
                onPress={() => setPickupPoints((prev) => prev.filter((_, j) => j !== i))}
              >
                <XIcon size={11} color={colors.ink500} />
              </TouchableOpacity>
            </View>
          ))}

          {pickupPoints.length < MAX_PICKUP_POINTS && (
            <View style={styles.pickupActions}>
              <TouchableOpacity style={styles.pickupAddBtn} onPress={() => setEditingIndex(-1)}>
                <PlusCircleIcon size={16} color={colors.accentDark} />
                <Text style={styles.pickupAddText}>Map par pickup point lagao</Text>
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
          visible={editingIndex !== null}
          initial={editingIndex !== null && editingIndex >= 0 ? pickupPoints[editingIndex] : null}
          start={
            pickupPoints.length
              ? { latitude: pickupPoints[pickupPoints.length - 1].lat, longitude: pickupPoints[pickupPoints.length - 1].lng }
              : fromLatLng
          }
          route={route}
          routeForCheck={routeForCheck}
          otherPoints={pickupPoints
            .filter((_, i) => i !== editingIndex)
            .map((p) => ({ latitude: p.lat, longitude: p.lng }))}
          departureHour={hour}
          departureMinute={minute}
          defaultOffsetMin={pickupPoints.length ? pickupPoints[pickupPoints.length - 1].offsetMin + 10 : 0}
          onSave={savePickupPoint}
          onClose={() => setEditingIndex(null)}
        />
      )}

      {pickupPoints.length > 0 && (
        <>
          <Text style={[styles.label, { marginTop: spacing.xl }]}>Har pickup par kitni der rukoge?</Text>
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
