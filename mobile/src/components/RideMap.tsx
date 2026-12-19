import React, { useEffect, useRef, useState } from "react";
import {
  LayoutChangeEvent,
  Modal,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from "react-native-maps";
import { colors, fonts, radii } from "../theme";
import { LatLng } from "../utils/geo";

export type MapPoint = {
  key: string;
  coordinate: LatLng;
  label: string; // shown inside the numbered pin, e.g. "1"
  title: string;
  description?: string;
  // "drop": where the passenger gets off, drawn dark instead of green.
  tone?: "pickup" | "drop";
};

// One road the driver can take, drawn on the map and listed under it.
export type RouteChoice = {
  line: LatLng[];
  title: string; // e.g. "1 ghante 25 min"
  subtitle: string; // e.g. "51 km · via NH 334C · ₹180-₹220 / seat"
  tag?: string; // e.g. "Fastest"
};

type Props = {
  from?: LatLng;
  to?: LatLng;
  route?: LatLng[];
  points: MapPoint[];
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  style?: StyleProp<ViewStyle>;
  // Inside a scroll view: the map doesn't take pan/zoom gestures (so the page
  // scrolls), and a tap opens it full screen.
  preview?: boolean;
  expandTitle?: string;
  // Set on the full-screen copy: leaves room for the header above the points.
  edgePadding?: typeof EDGE_PADDING;
  // Alternative roads: all are drawn, the chosen one on top, and on the
  // full-screen map a tap on a road (or on its row below) picks it.
  routeChoices?: RouteChoice[];
  routeIndex?: number;
  onSelectRoute?: (index: number) => void;
  // Optional control of the full-screen copy (e.g. a "Route badlo" button).
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
};

const EDGE_PADDING = { top: 48, right: 40, bottom: 40, left: 40 };
// Roughly the middle of India: only seen if there is nothing to show yet.
const FALLBACK_REGION: Region = { latitude: 22.5, longitude: 79, latitudeDelta: 18, longitudeDelta: 18 };

// A region that holds every coordinate, so the map opens on the route even
// before (or without) fitToCoordinates working.
function regionFor(coords: LatLng[]): Region {
  if (coords.length === 0) return FALLBACK_REGION;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const c of coords) {
    minLat = Math.min(minLat, c.latitude);
    maxLat = Math.max(maxLat, c.latitude);
    minLng = Math.min(minLng, c.longitude);
    maxLng = Math.max(maxLng, c.longitude);
  }
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(0.02, (maxLat - minLat) * 1.5),
    longitudeDelta: Math.max(0.02, (maxLng - minLng) * 1.5),
  };
}

// The list of roads with a radio each, as under the map.
export function RouteChoiceList({
  choices,
  index,
  onSelect,
}: {
  choices: RouteChoice[];
  index: number;
  onSelect: (index: number) => void;
}) {
  return (
    <View>
      {choices.map((r, i) => {
        const active = i === index;
        return (
          <TouchableOpacity
            key={i}
            style={[styles.choice, i > 0 && styles.choiceBorder]}
            onPress={() => onSelect(i)}
            activeOpacity={0.7}
          >
            <View style={[styles.radio, active && styles.radioActive]}>{active && <View style={styles.radioDot} />}</View>
            <View style={{ flex: 1 }}>
              <View style={styles.choiceTitleRow}>
                <Text style={[styles.choiceTitle, active && styles.choiceTitleActive]} numberOfLines={1}>
                  {r.title}
                </Text>
                {r.tag && (
                  <View style={styles.choiceTag}>
                    <Text style={styles.choiceTagText}>{r.tag}</Text>
                  </View>
                )}
              </View>
              <Text style={styles.choiceSub} numberOfLines={2}>
                {r.subtitle}
              </Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// The ride's route with its start, destination and numbered pickup points.
// Zooms to fit everything whenever the set of points changes.
export default function RideMap(props: Props) {
  const {
    from,
    to,
    route,
    points,
    selectedKey,
    onSelect,
    style,
    preview,
    expandTitle,
    edgePadding,
    routeChoices,
    routeIndex = 0,
    onSelectRoute,
  } = props;
  const insets = useSafeAreaInsets();
  const [ownExpanded, setOwnExpanded] = useState(false);
  const expanded = props.expanded ?? ownExpanded;
  const setExpanded = (v: boolean) => {
    setOwnExpanded(v);
    props.onExpandedChange?.(v);
  };
  const mapRef = useRef<MapView>(null);
  const ready = useRef(false);
  const size = useRef({ width: 0, height: 0 });

  const choices = routeChoices && routeChoices.length > 1 ? routeChoices : null;
  const fitCoords = [
    ...(choices ? choices.flatMap((c) => c.line) : route ?? []),
    ...(from ? [from] : []),
    ...(to ? [to] : []),
    ...points.map((p) => p.coordinate),
  ];
  const fitKey = fitCoords.map((c) => `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`).join("|");
  const [initialRegion] = useState(() => regionFor(fitCoords));

  // Needs the map loaded and laid out: with a zero size (still in a
  // scroll view or modal being measured) Google Maps ignores the camera move.
  function fit() {
    if (!ready.current || fitCoords.length === 0) return;
    if (size.current.width === 0 || size.current.height === 0) return;
    if (fitCoords.length === 1) {
      mapRef.current?.animateToRegion({ ...fitCoords[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }, 300);
    } else {
      mapRef.current?.fitToCoordinates(fitCoords, { edgePadding: edgePadding ?? EDGE_PADDING, animated: true });
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [fitKey, edgePadding?.top, edgePadding?.bottom]);

  function onLayout(e: LayoutChangeEvent) {
    const { width, height } = e.nativeEvent.layout;
    const changed = width !== size.current.width || height !== size.current.height;
    size.current = { width, height };
    if (changed) fit();
  }

  const selectedLine = choices ? choices[routeIndex]?.line ?? route : route;
  const canPickRoute = !!choices && !preview && !!onSelectRoute;
  // The route sheet over the full-screen map, measured so the route fits above it.
  const [sheetHeight, setSheetHeight] = useState(0);

  return (
    <View style={[styles.wrap, style]} onLayout={onLayout}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        toolbarEnabled={false}
        showsPointsOfInterests={false}
        scrollEnabled={!preview}
        zoomEnabled={!preview}
        rotateEnabled={!preview}
        pitchEnabled={false}
        onPress={preview ? () => setExpanded(true) : undefined}
        onMapReady={() => {
          ready.current = true;
          fit();
        }}
        onMapLoaded={fit}
      >
        {/* The other roads: light, under the chosen one, tappable full screen. */}
        {choices?.map((c, i) =>
          i === routeIndex || c.line.length < 2 ? null : (
            <React.Fragment key={`alt-${i}`}>
              <Polyline coordinates={c.line} strokeColor={ALT_OUTLINE} strokeWidth={8} zIndex={1} />
              <Polyline
                coordinates={c.line}
                strokeColor={ALT_FILL}
                strokeWidth={5}
                zIndex={2}
                tappable={canPickRoute}
                onPress={canPickRoute ? () => onSelectRoute!(i) : undefined}
              />
            </React.Fragment>
          )
        )}
        {selectedLine && selectedLine.length >= 2 && (
          <>
            <Polyline
              key={`sel-outline-${routeIndex}`}
              coordinates={selectedLine}
              strokeColor={colors.accentDark}
              strokeWidth={choices ? 9 : 7}
              zIndex={3}
            />
            <Polyline
              key={`sel-${routeIndex}`}
              coordinates={selectedLine}
              strokeColor={colors.accent}
              strokeWidth={choices ? 6 : 4}
              zIndex={4}
            />
          </>
        )}
        {from && (
          <Marker coordinate={from} title="Start" anchor={{ x: 0.5, y: 0.5 }} zIndex={5}>
            <View style={styles.startDot} />
          </Marker>
        )}
        {to && (
          <Marker coordinate={to} title="Destination" anchor={{ x: 0.5, y: 0.5 }} zIndex={5}>
            <View style={styles.dropDot} />
          </Marker>
        )}
        {points.map((p) => {
          const active = p.key === selectedKey;
          const drop = p.tone === "drop";
          return (
            <Marker
              key={`${p.key}-${active ? 1 : 0}`}
              coordinate={p.coordinate}
              title={p.title}
              description={p.description}
              anchor={{ x: 0.5, y: 1 }}
              zIndex={active || drop ? 10 : 6}
              onPress={() => onSelect?.(p.key)}
            >
              <View style={styles.pinWrap}>
                <View style={[styles.pin, active && styles.pinActive, drop && styles.pinDrop]}>
                  <Text style={[styles.pinText, (active || drop) && styles.pinTextActive]}>{p.label}</Text>
                </View>
                <View style={[styles.pinTail, active && styles.pinTailActive, drop && styles.pinTailDrop]} />
              </View>
            </Marker>
          );
        })}
      </MapView>

      {preview && (
        <>
          <TouchableOpacity style={styles.expandBtn} onPress={() => setExpanded(true)} activeOpacity={0.85}>
            <Text style={styles.expandText}>{choices && onSelectRoute ? `${choices.length} raste · Bada map ⤢` : "Bada map ⤢"}</Text>
          </TouchableOpacity>
          <Modal visible={expanded} animationType="slide" onRequestClose={() => setExpanded(false)} statusBarTranslucent>
            <View style={styles.fullScreen}>
              <RideMap
                {...props}
                preview={false}
                expanded={undefined}
                onExpandedChange={undefined}
                style={styles.fullMap}
                edgePadding={{ top: insets.top + 90, right: 48, bottom: (sheetHeight || insets.bottom) + 40, left: 48 }}
              />
              <View style={[styles.fullHeader, { top: insets.top + 10 }]}>
                <Text style={styles.fullTitle} numberOfLines={1}>
                  {expandTitle ?? "Route aur pickup points"}
                </Text>
                <TouchableOpacity style={styles.closeBtn} onPress={() => setExpanded(false)} hitSlop={10}>
                  <Text style={styles.closeText}>Band karo</Text>
                </TouchableOpacity>
              </View>
              {choices && onSelectRoute && (
                <View
                  style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}
                  onLayout={(e) => setSheetHeight(Math.round(e.nativeEvent.layout.height))}
                >
                  <View style={styles.sheetHandle} />
                  <Text style={styles.sheetTitle}>Aapka route kaunsa hai?</Text>
                  <Text style={styles.sheetHint}>Map par raste ko ya neeche list me tap karo</Text>
                  <ScrollView style={{ maxHeight: 4 * 66 }} bounces={false}>
                    <RouteChoiceList choices={choices} index={routeIndex} onSelect={onSelectRoute} />
                  </ScrollView>
                  <TouchableOpacity style={styles.doneBtn} onPress={() => setExpanded(false)} activeOpacity={0.85}>
                    <Text style={styles.doneText}>Yeh route chuno</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </Modal>
        </>
      )}
    </View>
  );
}

const ALT_OUTLINE = "#8A9BB0";
const ALT_FILL = "#C9D3DF";

const styles = StyleSheet.create({
  expandBtn: {
    position: "absolute",
    right: 10,
    top: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: "rgba(21,34,32,0.82)",
  },
  expandText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.white },
  fullScreen: { flex: 1, backgroundColor: colors.ink100 },
  // Overrides the 240px preview height so the map fills the screen.
  fullMap: { flex: 1, height: undefined, borderRadius: 0 },
  fullHeader: {
    position: "absolute",
    left: 12,
    right: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    shadowColor: "#152220",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  fullTitle: { flex: 1, fontFamily: fonts.bold, fontSize: 13.5, color: colors.ink900 },
  closeBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radii.pill, backgroundColor: colors.ink100 },
  closeText: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.ink700 },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 8,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: colors.surface,
    shadowColor: "#152220",
    shadowOpacity: 0.14,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.ink200, marginBottom: 12 },
  sheetTitle: { fontFamily: fonts.extrabold, fontSize: 20, color: colors.ink900 },
  sheetHint: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2, marginBottom: 4 },
  doneBtn: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
    alignItems: "center",
  },
  doneText: { fontFamily: fonts.bold, fontSize: 15, color: colors.white },
  choice: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 12 },
  choiceBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.ink200 },
  choiceTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  choiceTitle: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink900, flexShrink: 1 },
  choiceTitleActive: { color: colors.accentDark },
  choiceSub: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.ink500, marginTop: 2 },
  choiceTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radii.pill, backgroundColor: colors.accentTint },
  choiceTagText: { fontFamily: fonts.bold, fontSize: 10, color: colors.accentDark, textTransform: "uppercase" },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.ink300,
    alignItems: "center",
    justifyContent: "center",
  },
  radioActive: { borderColor: colors.accent },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.accent },
  wrap: { height: 240, borderRadius: radii.xl, overflow: "hidden", backgroundColor: colors.ink100 },
  pinWrap: { alignItems: "center" },
  pin: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    backgroundColor: colors.white,
    borderWidth: 2.5,
    borderColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  pinActive: { backgroundColor: colors.accent, borderColor: colors.accentDark },
  pinText: { fontFamily: fonts.extrabold, fontSize: 12.5, color: colors.accentDark },
  pinTextActive: { color: colors.white },
  pinTail: {
    width: 0,
    height: 0,
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderTopWidth: 7,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
    borderTopColor: colors.accent,
    marginTop: -1,
  },
  pinTailActive: { borderTopColor: colors.accentDark },
  pinDrop: { backgroundColor: colors.ink900, borderColor: colors.ink900 },
  pinTailDrop: { borderTopColor: colors.ink900 },
  startDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.white,
    borderWidth: 4,
    borderColor: colors.accentDark,
  },
  dropDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.ink900,
    borderWidth: 3,
    borderColor: colors.white,
  },
});
