import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { api } from "../api/client";
import { colors, fonts, radii, shadow, spacing } from "../theme";
import { currentPlace, LocationError, NamedPlace, recentPlaces, rememberPlace } from "../utils/place";
import { ChevronRightIcon, ClockIcon, LocateIcon, PinIcon, XIcon } from "./icons";

type Prediction = { placeId: string; description: string; mainText?: string; secondaryText?: string };
export type Place = { name: string; lat: number; lng: number };

type Props = {
  placeholder: string;
  initialValue?: string; // text shown before anything is typed (e.g. a prefilled place)
  onSelect: (place: Place) => void;
  // Offer "Current location use karo" at the top of the list.
  currentLocation?: boolean;
};

// Splits "Chauhan Complex, Sector 44, Noida" into a title and a grey line.
function twoLines(text: string): [string, string | undefined] {
  const i = text.indexOf(", ");
  return i > 0 ? [text.slice(0, i), text.slice(i + 2)] : [text, undefined];
}

// Address search box backed by the backend's /places proxy (Google Places
// Autocomplete + Details). Before anything is typed it offers the phone's
// current location (optional) and the places picked lately.
export default function LocationAutocomplete({ placeholder, initialValue, onSelect, currentLocation }: Props) {
  const [query, setQuery] = useState(initialValue ?? "");
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [recents, setRecents] = useState<NamedPlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState("");
  const [locBlocked, setLocBlocked] = useState(false);
  const [open, setOpen] = useState(false);
  // True once the user has typed since focusing: until then the quick list
  // (current location + recent places) is shown, not search results.
  const [typed, setTyped] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestIdRef = useRef(0);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!typed || query.trim().length < 3) {
      requestIdRef.current++;
      setPredictions([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const requestId = ++requestIdRef.current;
    debounceRef.current = setTimeout(async () => {
      try {
        const { data } = await api.get("/places/autocomplete", { params: { input: query } });
        if (requestIdRef.current === requestId) setPredictions(data);
      } catch {
        if (requestIdRef.current === requestId) setPredictions([]);
      } finally {
        if (requestIdRef.current === requestId) setSearching(false);
      }
    }, 350);

    return () => clearTimeout(debounceRef.current);
  }, [query, typed]);

  function choose(place: Place) {
    setOpen(false);
    setTyped(false);
    Keyboard.dismiss();
    inputRef.current?.blur();
    setQuery(place.name);
    onSelect(place);
  }

  async function pick(prediction: Prediction) {
    setOpen(false);
    Keyboard.dismiss();
    setQuery(prediction.mainText ?? prediction.description);
    setResolving(true);
    try {
      const { data } = await api.get("/places/details", { params: { placeId: prediction.placeId } });
      choose(data);
      rememberPlace({ name: data.name, lat: data.lat, lng: data.lng, address: prediction.secondaryText ?? twoLines(prediction.description)[1] });
    } catch {
      // Keep the typed text and reopen the list so the user can try again.
      setOpen(true);
    } finally {
      setResolving(false);
    }
  }

  async function useCurrentLocation() {
    if (locBlocked) {
      Linking.openSettings();
      return;
    }
    setLocError("");
    setLocating(true);
    try {
      const place = await currentPlace();
      choose({ name: place.name, lat: place.lat, lng: place.lng });
    } catch (e) {
      setLocError(e instanceof LocationError ? e.message : "Abhi location nahi mil payi. Dobara try karo.");
      setLocBlocked(e instanceof LocationError && e.kind === "blocked");
    } finally {
      setLocating(false);
    }
  }

  // Before typing, and again once the box is cleared: current location and recent places.
  const showQuick = open && (!typed || query.trim() === "");
  const showResults = open && typed && predictions.length > 0;
  const noResults = open && typed && !searching && query.trim().length >= 3 && predictions.length === 0;

  return (
    <View>
      <View style={styles.inputRow}>
        <TextInput
          ref={inputRef}
          style={styles.input}
          placeholder={placeholder}
          placeholderTextColor={colors.ink300}
          value={query}
          onChangeText={(text) => {
            setQuery(text);
            setTyped(true);
            setOpen(true);
          }}
          onFocus={() => {
            setOpen(true);
            setTyped(false);
            setLocError("");
            setLocBlocked(false);
            recentPlaces().then(setRecents);
          }}
          onBlur={() => setOpen(false)}
        />
        {searching || resolving || locating ? (
          <ActivityIndicator size="small" color={colors.accent} />
        ) : open && query.length > 0 ? (
          <TouchableOpacity
            hitSlop={10}
            style={styles.clearBtn}
            onPress={() => {
              setQuery("");
              setTyped(true);
            }}
          >
            <XIcon size={10} color={colors.ink500} />
          </TouchableOpacity>
        ) : null}
      </View>

      {showQuick && (currentLocation || recents.length > 0) && (
        <View style={styles.dropdown}>
          {currentLocation && (
            <TouchableOpacity style={styles.row} onPress={useCurrentLocation} disabled={locating} activeOpacity={0.7}>
              <View style={[styles.rowIcon, styles.rowIconAccent]}>
                <LocateIcon size={18} color={colors.accentDark} />
              </View>
              <View style={styles.rowBody}>
                <Text style={[styles.rowTitle, { color: colors.accentDark }]}>
                  {locating ? "Location dhoondh rahe hain…" : "Current location use karo"}
                </Text>
                {!!locError && <Text style={styles.rowError}>{locError}</Text>}
              </View>
              {locating ? <ActivityIndicator size="small" color={colors.accent} /> : <ChevronRightIcon size={16} />}
            </TouchableOpacity>
          )}
          {recents.map((p, i) => {
            const address = p.address?.startsWith(`${p.name}, `) ? p.address.slice(p.name.length + 2) : p.address;
            const [title, sub] = address ? [p.name, address] : twoLines(p.name);
            return (
              <TouchableOpacity
                key={`${p.lat},${p.lng},${i}`}
                style={[styles.row, (currentLocation || i > 0) && styles.rowBorder]}
                onPress={() => {
                  choose({ name: p.name, lat: p.lat, lng: p.lng });
                  rememberPlace(p);
                }}
                activeOpacity={0.7}
              >
                <View style={styles.rowIcon}>
                  <ClockIcon size={17} color={colors.ink500} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {title}
                  </Text>
                  {!!sub && (
                    <Text style={styles.rowSub} numberOfLines={2}>
                      {sub}
                    </Text>
                  )}
                </View>
                <ChevronRightIcon size={16} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {showResults && (
        <View style={styles.dropdown}>
          {predictions.map((p, i) => {
            const [title, sub] = p.mainText ? [p.mainText, p.secondaryText] : twoLines(p.description);
            return (
              <TouchableOpacity
                key={p.placeId}
                style={[styles.row, i > 0 && styles.rowBorder]}
                onPress={() => pick(p)}
                activeOpacity={0.7}
              >
                <View style={styles.rowIcon}>
                  <PinIcon size={16} color={colors.ink500} />
                </View>
                <View style={styles.rowBody}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {title}
                  </Text>
                  {!!sub && (
                    <Text style={styles.rowSub} numberOfLines={2}>
                      {sub}
                    </Text>
                  )}
                </View>
                <ChevronRightIcon size={16} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {noResults && (
        <View style={[styles.dropdown, styles.empty]}>
          <Text style={styles.rowSub}>Koi jagah nahi mili. Shehar ya area ka naam bhi likho, jaise "Sector 44 Noida".</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inputRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  input: { flex: 1, fontFamily: fonts.bold, fontSize: 15, color: colors.ink900, paddingVertical: 4 },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.ink100,
    alignItems: "center",
    justifyContent: "center",
  },
  dropdown: {
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    overflow: "hidden",
    ...shadow.card,
  },
  empty: { padding: spacing.md },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  rowIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.ink100, alignItems: "center", justifyContent: "center" },
  rowIconAccent: { backgroundColor: colors.accentTint },
  rowBody: { flex: 1 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink900 },
  rowSub: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.ink500, marginTop: 1 },
  rowError: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.danger, marginTop: 2 },
});
