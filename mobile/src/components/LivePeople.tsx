import React, { useState } from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { colors, fonts, radii, shadow } from "../theme";
import { CarIcon } from "./icons";

// WhatsApp-style live location: each person is their photo (or initial) on
// the map with their name under it, and a row in the list below the map.

export const PERSON_COLORS = {
  driver: colors.accent,
  me: colors.blue,
  rider: "#7A4FD6",
};

export function Avatar({
  name,
  photo,
  size = 40,
  color,
}: {
  name?: string;
  photo?: string | null;
  size?: number;
  color: string;
}) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photo && !failed) {
    return (
      <Image
        source={{ uri: photo }}
        style={[box, { backgroundColor: color }]}
        fadeDuration={0}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <View style={[box, styles.initialBox, { backgroundColor: color }]}>
      <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{(name ?? "?").trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

// The map pin: photo in a coloured ring, a car badge for the driver, an arrow
// for the direction of travel, and the name underneath. Faded when old.
export function PersonPin({
  name,
  photo,
  label,
  color,
  stale,
  car,
  heading,
}: {
  name?: string;
  photo?: string | null;
  label: string;
  color: string;
  stale?: boolean;
  car?: boolean;
  heading?: number | null;
}) {
  return (
    <View style={[styles.pin, stale && styles.pinStale]}>
      <View style={styles.ringWrap}>
        {heading != null && heading >= 0 && (
          <View style={[styles.headingRing, { transform: [{ rotate: `${heading}deg` }] }]}>
            <View style={[styles.headingArrow, { borderBottomColor: color }]} />
          </View>
        )}
        <View style={[styles.ring, { borderColor: color }]}>
          {/* Initials, not the photo: Android map pins are snapshots and a
              photo that loads later never shows up in them. */}
          <Avatar name={name} size={38} color={color} />
        </View>
        {car && (
          <View style={[styles.carBadge, { backgroundColor: color }]}>
            <CarIcon size={11} color={colors.white} />
          </View>
        )}
      </View>
      <View style={[styles.label, { backgroundColor: color }]}>
        <Text style={styles.labelText} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </View>
  );
}

// One person in the live list: who, how fresh, how far. Tap shows them on the map.
export function PersonRow({
  name,
  photo,
  color,
  title,
  status,
  live,
  right,
  onPress,
  first,
}: {
  name?: string;
  photo?: string | null;
  color: string;
  title: string;
  status: string;
  live: "live" | "stale" | "off";
  right?: React.ReactNode;
  onPress?: () => void;
  first?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.row, !first && styles.rowBorder]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.7}
    >
      <View>
        <Avatar name={name} photo={photo} size={42} color={color} />
        {live !== "off" && <View style={[styles.liveDot, live === "stale" && styles.liveDotStale]} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.rowStatus, live === "live" && styles.rowStatusLive, live === "stale" && styles.rowStatusStale]} numberOfLines={2}>
          {status}
        </Text>
      </View>
      {right}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  initialBox: { alignItems: "center", justifyContent: "center" },
  initial: { fontFamily: fonts.extrabold, color: colors.white },
  pin: { alignItems: "center", width: 96 },
  pinStale: { opacity: 0.55 },
  ringWrap: { width: 60, height: 60, alignItems: "center", justifyContent: "center" },
  ring: { borderWidth: 3, borderRadius: 24, backgroundColor: colors.white, padding: 1, ...shadow.card },
  headingRing: { position: "absolute", width: 60, height: 60, alignItems: "center" },
  headingArrow: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderBottomWidth: 9,
    borderLeftColor: "transparent",
    borderRightColor: "transparent",
  },
  carBadge: {
    position: "absolute",
    right: 4,
    bottom: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { marginTop: -2, maxWidth: 96, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radii.pill },
  labelText: { fontFamily: fonts.bold, fontSize: 11, color: colors.white },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  liveDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: "#22C55E",
    borderWidth: 2,
    borderColor: colors.white,
  },
  liveDotStale: { backgroundColor: colors.amber },
  rowTitle: { fontFamily: fonts.bold, fontSize: 14.5, color: colors.ink900 },
  rowStatus: { fontFamily: fonts.semibold, fontSize: 12, color: colors.ink500, marginTop: 2 },
  rowStatusLive: { color: colors.accentDark },
  rowStatusStale: { color: colors.amberDark },
});
