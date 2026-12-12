import React, { useEffect, useRef, useState } from "react";
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { KeyboardLift } from "./KeyboardAware";
import { formatDistance, LatLng, pickupOffRouteBy, suggestedPickupOffsetMin } from "../utils/geo";
import { ClockIcon, PinIcon, XIcon } from "./icons";
import LocationAutocomplete from "./LocationAutocomplete";

// A stop on the ride: passengers get on or off here. timeAuto: the time
// was not set by hand, so it follows the route's driving times.
export type DraftPickupPoint = { name: string; note?: string; lat: number; lng: number; offsetMin: number; timeAuto?: boolean };

type Props = {
  visible: boolean;
  initial?: DraftPickupPoint | null; // set when editing a point
  start: LatLng; // where the map opens for a new point
  route?: LatLng[];
  // The real road route, for the time estimate and the "route will change"
  // note. Leave unset until it has loaded: a straight-line stand-in would
  // give false alarms.
  routeForCheck?: LatLng[];
  otherPoints: LatLng[];
  avgKmh?: number; // the route's average driving speed, for the time guess
  departureHour: number;
  departureMinute: number;
  defaultOffsetMin: number;
  onSave: (point: DraftPickupPoint) => void;
  onClose: () => void;
};

const OFFSET_STEP = 5;
const MAX_OFFSET = 12 * 60;
// A stop off the current road is fine (the route is fetched through every
// stop), but one this far away is almost certainly a mistake.
const MAX_DETOUR_M = 40_000;
const ZOOMED = { latitudeDelta: 0.008, longitudeDelta: 0.008 };

function clockLabel(hour: number, minute: number, offsetMin: number) {
  const total = (hour * 60 + minute + offsetMin) % (24 * 60);
  const d = new Date();
  d.setHours(Math.floor(total / 60), total % 60, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

// Full-screen map where the driver drags the map under a fixed centre pin to
// mark exactly where passengers should wait, names the spot, and sets when
// the car will be there.
export default function PickupPointPicker({
  visible,
  initial,
  start,
  route,
  routeForCheck,
  otherPoints,
  avgKmh,
  departureHour,
  departureMinute,
  defaultOffsetMin,
  onSave,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView>(null);
  const [center, setCenter] = useState<LatLng>(start);
  const [name, setName] = useState("");
  // True while the name came from a search pick, so a new pick can replace it.
  const nameFromSearch = useRef(false);
  const [note, setNote] = useState("");
  const [offsetMin, setOffsetMin] = useState(0);
  // New points start with a time worked out from the route; once the driver
  // changes it by hand, it stays as set.
  const [autoTime, setAutoTime] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!visible) return;
    const c = initial ? { latitude: initial.lat, longitude: initial.lng } : start;
    setCenter(c);
    setName(initial?.name ?? "");
    nameFromSearch.current = false;
    setNote(initial?.note ?? "");
    setOffsetMin(initial?.offsetMin ?? defaultOffsetMin);
    // New stops get Google's driving time once the route through them loads.
    setAutoTime(initial ? !!initial.timeAuto : true);
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const offBy = pickupOffRouteBy(center, routeForCheck);

  useEffect(() => {
    if (autoTime && routeForCheck) setOffsetMin(suggestedPickupOffsetMin(center, routeForCheck, avgKmh));
  }, [autoTime, center, routeForCheck, avgKmh]);

  function stepTime(delta: number) {
    setAutoTime(false);
    setOffsetMin((m) => Math.max(0, Math.min(MAX_OFFSET, m + delta)));
  }

  const tooFar = offBy !== null && offBy > MAX_DETOUR_M;

  function save() {
    if (tooFar) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Jagah ka naam likho, jaise \"Rajiv Chowk Metro Gate 2\"");
      return;
    }
    onSave({
      name: trimmed,
      note: note.trim() || undefined,
      lat: center.latitude,
      lng: center.longitude,
      offsetMin,
      timeAuto: autoTime,
    });
  }

  const initialRegion: Region = { ...(initial ? { latitude: initial.lat, longitude: initial.lng } : start), ...ZOOMED };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardLift style={styles.screen}>
        <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>{initial ? "Stop badlo" : "Stop lagao (pickup & drop)"}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <XIcon size={14} color={colors.ink700} />
            </TouchableOpacity>
          </View>
          <View style={styles.searchBox}>
            <LocationAutocomplete
              placeholder="Jagah search karo ya map sarkao"
              onSelect={(place) => {
                const c = { latitude: place.lat, longitude: place.lng };
                setCenter(c);
                mapRef.current?.animateToRegion({ ...c, ...ZOOMED }, 400);
                if (!name.trim() || nameFromSearch.current) {
                  setName(place.name);
                  nameFromSearch.current = true;
                }
              }}
            />
          </View>
        </View>

        <View style={styles.mapArea}>
          <MapView
            ref={mapRef}
            provider={PROVIDER_GOOGLE}
            style={StyleSheet.absoluteFill}
            initialRegion={initialRegion}
            toolbarEnabled={false}
            onRegionChangeComplete={(r) => setCenter({ latitude: r.latitude, longitude: r.longitude })}
          >
            {route && route.length >= 2 && <Polyline coordinates={route} strokeColor={colors.accent} strokeWidth={4} />}
            {otherPoints.map((p, i) => (
              <Marker key={i} coordinate={p} anchor={{ x: 0.5, y: 0.5 }}>
                <View style={styles.otherDot} />
              </Marker>
            ))}
          </MapView>
          {/* Fixed pin: the map moves under it, its tip marks the point. */}
          <View pointerEvents="none" style={styles.centerPin}>
            <View style={[styles.centerPinHead, tooFar && { backgroundColor: colors.danger }]}>
              <PinIcon size={18} color={colors.white} />
            </View>
            <View style={[styles.centerPinStem, tooFar && { backgroundColor: colors.dangerDark }]} />
            <View style={styles.centerPinShadow} />
          </View>
          <View pointerEvents="none" style={styles.hintChip}>
            <Text style={styles.hintText}>Map sarka kar pin ko sahi jagah par lao</Text>
          </View>
        </View>

        <ScrollView
          style={styles.sheet}
          contentContainerStyle={{ padding: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.md }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.label}>Jagah ka naam / landmark</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={(t) => {
              setName(t);
              nameFromSearch.current = false;
              setError("");
            }}
            placeholder="Jaise: Rajiv Chowk Metro Gate 2"
            placeholderTextColor={colors.ink300}
            maxLength={80}
          />
          <Text style={[styles.label, { marginTop: spacing.md }]}>Pehchaan (optional)</Text>
          <TextInput
            style={styles.input}
            value={note}
            onChangeText={setNote}
            placeholder="Jaise: HP petrol pump ke saamne"
            placeholderTextColor={colors.ink300}
            maxLength={120}
          />

          <View style={styles.timeRow}>
            <ClockIcon size={16} color={colors.ink500} />
            <View style={{ flex: 1 }}>
              <Text style={styles.timeLabel}>Yahan pahunchne ka time</Text>
              <Text style={styles.timeValue}>
                {clockLabel(departureHour, departureMinute, offsetMin)}
                <Text style={styles.timeOffset}>
                  {"  "}
                  {autoTime ? "· Google route ke hisaab se (auto)" : offsetMin === 0 ? "· departure par" : `· departure ke ${offsetMin} min baad`}
                </Text>
              </Text>
            </View>
            <TouchableOpacity style={styles.stepBtn} onPress={() => stepTime(-OFFSET_STEP)}>
              <Text style={styles.stepText}>−</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.stepBtn, styles.stepBtnAccent]}
              onPress={() => stepTime(OFFSET_STEP)}
            >
              <Text style={[styles.stepText, { color: colors.accentDark }]}>+</Text>
            </TouchableOpacity>
          </View>

          {tooFar ? (
            <Text style={styles.error}>
              Yeh jagah route se {formatDistance(offBy!)} door hai. Raste ke kisi shehar me stop lagao.
            </Text>
          ) : offBy !== null ? (
            <Text style={styles.note}>
              Yeh jagah abhi ki road se {formatDistance(offBy)} door hai. Route is stop se hokar jayega, aur distance aur price
              naye route ke hisaab se ho jayenge.
            </Text>
          ) : null}
          {!!error && <Text style={styles.error}>{error}</Text>}

          <TouchableOpacity style={[styles.saveBtn, tooFar && styles.saveBtnDisabled]} onPress={save} disabled={tooFar}>
            <Text style={styles.saveText}>Stop save karo</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardLift>
    </Modal>
  );
}

const PIN = 38;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    zIndex: 2,
  },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  title: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.ink900 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  searchBox: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
  },
  mapArea: { flex: 1, minHeight: 220 },
  centerPin: {
    position: "absolute",
    left: "50%",
    top: "50%",
    marginLeft: -PIN / 2,
    marginTop: -(PIN + 16),
    alignItems: "center",
  },
  centerPinHead: {
    width: PIN,
    height: PIN,
    borderRadius: PIN / 2,
    backgroundColor: colors.accent,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.button,
  },
  centerPinStem: { width: 3, height: 14, backgroundColor: colors.accentDark },
  centerPinShadow: { width: 10, height: 4, borderRadius: 5, backgroundColor: "rgba(21,34,32,0.3)" },
  hintChip: {
    position: "absolute",
    top: spacing.md,
    alignSelf: "center",
    backgroundColor: "rgba(21,34,32,0.78)",
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  hintText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.white },
  otherDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.ink400, borderWidth: 2, borderColor: colors.white },
  sheet: {
    flexGrow: 0,
    // Shrinks (and scrolls) when its content is taller than the space left
    // under the map, so the save button never ends up behind the system
    // navigation bar.
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xxl,
    borderTopRightRadius: radii.xxl,
    marginTop: -radii.xxl,
    ...shadow.card,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 11,
    color: colors.ink500,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginBottom: 6,
  },
  input: {
    fontFamily: fonts.bold,
    fontSize: 14.5,
    color: colors.ink900,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  timeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radii.md,
    backgroundColor: colors.bg,
  },
  timeLabel: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500 },
  timeValue: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.ink900, marginTop: 1 },
  timeOffset: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.ink500 },
  stepBtn: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  stepBtnAccent: { backgroundColor: colors.accentTint },
  stepText: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.ink700 },
  error: { fontFamily: fonts.semibold, fontSize: 12, color: colors.danger, marginTop: spacing.md },
  note: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 17, color: colors.amberDark, marginTop: spacing.md },
  saveBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.accent,
    borderRadius: radii.lg,
    paddingVertical: 15,
    alignItems: "center",
    ...shadow.button,
  },
  saveBtnDisabled: { backgroundColor: colors.ink300, shadowOpacity: 0, elevation: 0 },
  saveText: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
});
