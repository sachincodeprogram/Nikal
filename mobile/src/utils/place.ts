import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { api } from "../api/client";

export type NamedPlace = { name: string; lat: number; lng: number; address?: string };

// Drops a leading plus code ("CMXX+2C7, ") that geocoders put in addresses.
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3},?\s*/i;
const tidy = (address?: string | null) => (address ? address.replace(PLUS_CODE, "").trim() || undefined : undefined);

// A short name for a point ("Sector 44, Noida"): the backend's Google
// lookup first, then the phone's own geocoder. null if neither knows.
export async function placeNameAt(lat: number, lng: number): Promise<NamedPlace | null> {
  try {
    const { data } = await api.get("/places/reverse", { params: { lat, lng }, timeout: 8000 });
    if (data?.name) return { name: data.name, address: tidy(data.address), lat, lng };
  } catch {
    // fall back to the phone's geocoder
  }
  try {
    const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (a) {
      // Not a house number ("17") or a plus code ("GFMP+Q8H").
      const readable = (n?: string | null) => !!n && /[a-z]{3}/i.test(n) && !/^[a-z]?-?\d/i.test(n) && !n.includes("+");
      const spot = [a.name, a.district, a.street].find(readable);
      const parts = [...new Set([spot, a.city || a.subregion].filter((x): x is string => !!x))];
      if (parts.length) return { name: parts.join(", "), address: tidy(a.formattedAddress), lat, lng };
    }
  } catch {
    // no geocoder on this phone, or offline
  }
  return null;
}

export class LocationError extends Error {
  constructor(message: string, public kind: "denied" | "blocked" | "off" | "failed") {
    super(message);
  }
}

// Where the phone is now, with a name. Asks for permission if needed.
// A recent last-known fix is used at once so the user isn't kept waiting.
export async function currentPlace(): Promise<NamedPlace> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") {
    // blocked: Android won't ask again, only the app's settings can allow it.
    throw perm.canAskAgain
      ? new LocationError("Location ki permission nahi mili. Dobara tap karke Allow chuno.", "denied")
      : new LocationError("Location band hai. Tap karke Settings kholo aur Nikal ko location allow karo.", "blocked");
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    throw new LocationError("Phone ki location (GPS) band hai. Use on karke dobara try karo.", "off");
  }
  let pos = await Location.getLastKnownPositionAsync({ maxAge: 2 * 60_000, requiredAccuracy: 200 }).catch(() => null);
  if (!pos) {
    pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
    ]).catch(() => null);
  }
  if (!pos) throw new LocationError("Abhi location nahi mil payi. Khuli jagah par dobara try karo.", "failed");
  const { latitude: lat, longitude: lng } = pos.coords;
  const named = await placeNameAt(lat, lng);
  return named ?? { name: "Meri location", lat, lng };
}

// Places the user picked lately, newest first, shown before they type.
const RECENT_KEY = "nikal_recent_places";
const MAX_RECENT = 6;

export async function recentPlaces(): Promise<NamedPlace[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((p) => p && typeof p.name === "string" && Number.isFinite(p.lat)) : [];
  } catch {
    return [];
  }
}

export async function rememberPlace(place: NamedPlace) {
  const same = (p: NamedPlace) => p.name === place.name || (Math.abs(p.lat - place.lat) < 1e-4 && Math.abs(p.lng - place.lng) < 1e-4);
  const list = [place, ...(await recentPlaces()).filter((p) => !same(p))].slice(0, MAX_RECENT);
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(list)).catch(() => {});
}
