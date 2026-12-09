import React, { useEffect, useRef, useState } from "react";
import { Modal, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from "react-native-maps";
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
};

const EDGE_PADDING = { top: 48, right: 40, bottom: 40, left: 40 };

// The ride's route with its start, destination and numbered pickup points.
// Zooms to fit everything whenever the set of points changes.
export default function RideMap(props: Props) {
  const { from, to, route, points, selectedKey, onSelect, style, preview, expandTitle, edgePadding } = props;
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(false);
  const mapRef = useRef<MapView>(null);
  const ready = useRef(false);

  const fitCoords = [
    ...(route ?? []),
    ...(from ? [from] : []),
    ...(to ? [to] : []),
    ...points.map((p) => p.coordinate),
  ];
  const fitKey = fitCoords.map((c) => `${c.latitude.toFixed(5)},${c.longitude.toFixed(5)}`).join("|");

  function fit() {
    if (!ready.current || fitCoords.length === 0) return;
    if (fitCoords.length === 1) {
      mapRef.current?.animateToRegion({ ...fitCoords[0], latitudeDelta: 0.02, longitudeDelta: 0.02 }, 300);
    } else {
      mapRef.current?.fitToCoordinates(fitCoords, { edgePadding: edgePadding ?? EDGE_PADDING, animated: true });
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(fit, [fitKey]);

  return (
    <View style={[styles.wrap, style]}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_GOOGLE}
        style={StyleSheet.absoluteFill}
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
      >
        {route && route.length >= 2 && (
          <Polyline coordinates={route} strokeColor={colors.accent} strokeWidth={4} />
        )}
        {to && (
          <Marker coordinate={to} title="Destination" anchor={{ x: 0.5, y: 0.5 }}>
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
              zIndex={active || drop ? 10 : 1}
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
            <Text style={styles.expandText}>Bada map ⤢</Text>
          </TouchableOpacity>
          <Modal visible={expanded} animationType="slide" onRequestClose={() => setExpanded(false)} statusBarTranslucent>
            <View style={styles.fullScreen}>
              <RideMap
                {...props}
                preview={false}
                style={styles.fullMap}
                edgePadding={{ top: insets.top + 90, right: 40, bottom: insets.bottom + 40, left: 40 }}
              />
              <View style={[styles.fullHeader, { top: insets.top + 10 }]}>
                <Text style={styles.fullTitle} numberOfLines={1}>
                  {expandTitle ?? "Route aur pickup points"}
                </Text>
                <TouchableOpacity style={styles.closeBtn} onPress={() => setExpanded(false)} hitSlop={10}>
                  <Text style={styles.closeText}>Band karo</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  expandBtn: {
    position: "absolute",
    right: 10,
    bottom: 10,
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
  dropDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.ink900,
    borderWidth: 3,
    borderColor: colors.white,
  },
});
