const AUTOCOMPLETE_URL = "https://maps.googleapis.com/maps/api/place/autocomplete/json";
const DETAILS_URL = "https://maps.googleapis.com/maps/api/place/details/json";
const GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json";

function requireKey() {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    throw new Error("Google Places API is not configured (missing GOOGLE_MAPS_API_KEY)");
  }
  return key;
}

// Wraps Google's Places Autocomplete so the mobile app can type an address
// instead of entering lat/lng by hand.
export async function autocompletePlaces(input) {
  const key = requireKey();
  const url = new URL(AUTOCOMPLETE_URL);
  url.searchParams.set("input", input);
  url.searchParams.set("key", key);

  const response = await fetch(url);
  const data = await response.json();

  if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
    const detail = data.error_message ? ` - ${data.error_message}` : "";
    throw new Error(`Google Places API error: ${data.status}${detail}`);
  }

  return (data.predictions || []).map((p) => ({
    placeId: p.place_id,
    description: p.description,
    // For a two-line row: "Chauhan Complex" / "Sector 44, Noida, Uttar Pradesh".
    mainText: p.structured_formatting?.main_text,
    secondaryText: p.structured_formatting?.secondary_text,
  }));
}

// Resolves a place_id (from autocompletePlaces) to a lat/lng point.
export async function getPlaceDetails(placeId) {
  const key = requireKey();
  const url = new URL(DETAILS_URL);
  url.searchParams.set("place_id", placeId);
  url.searchParams.set("fields", "geometry,name,formatted_address");
  url.searchParams.set("key", key);

  const response = await fetch(url);
  const data = await response.json();

  if (data.status !== "OK") {
    const detail = data.error_message ? ` - ${data.error_message}` : "";
    throw new Error(`Google Places API error: ${data.status}${detail}`);
  }

  const { result } = data;
  return {
    name: result.name || result.formatted_address,
    lat: result.geometry.location.lat,
    lng: result.geometry.location.lng,
  };
}

// A short, readable name for a point (e.g. "Sector 44, Noida"), for "use
// current location" and for a stop dropped on the map. Uses the Geocoding API.
export async function reverseGeocode(lat, lng) {
  const key = requireKey();
  const url = new URL(GEOCODE_URL);
  url.searchParams.set("latlng", `${lat},${lng}`);
  url.searchParams.set("language", "en");
  url.searchParams.set("region", "in");
  url.searchParams.set("key", key);

  const response = await fetch(url);
  const data = await response.json();

  if (data.status === "ZERO_RESULTS") return { name: null, address: null, lat, lng };
  if (data.status !== "OK") {
    const detail = data.error_message ? ` - ${data.error_message}` : "";
    throw new Error(`Google Geocoding API error: ${data.status}${detail}`);
  }

  // Plus codes ("H86Q+CJ5") are not names people recognise.
  const results = data.results.filter((r) => !r.types?.includes("plus_code"));
  // A name people can recognise: not a house or plot number ("17", "B-12").
  const readable = (name) => /[a-z]{3}/i.test(name) && !/^[a-z]?-?\d/i.test(name);
  const comp = (type) => {
    for (const r of results) {
      const c = r.address_components?.find((a) => a.types.includes(type) && readable(a.long_name));
      if (c) return c.long_name;
    }
    return null;
  };
  const spot = comp("point_of_interest") || comp("establishment") || comp("premise") || comp("neighborhood");
  const area = comp("sublocality_level_1") || comp("sublocality") || comp("route");
  const city = comp("locality") || comp("administrative_area_level_3") || comp("administrative_area_level_2");
  const parts = [...new Set([spot || area, city].filter(Boolean))];
  return {
    name: parts.join(", ") || results[0]?.formatted_address || null,
    address: results[0]?.formatted_address ?? null,
    lat,
    lng,
  };
}
