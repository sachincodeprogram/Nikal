import { decodePolyline } from "../utils/polyline.js";

const DIRECTIONS_URL = "https://maps.googleapis.com/maps/api/directions/json";

function shapeRoute(r) {
  const legs = r.legs.map((leg) => ({ distanceMeters: leg.distance.value, durationSec: leg.duration.value }));
  return {
    polyline: r.overview_polyline.points,
    points: decodePolyline(r.overview_polyline.points),
    distanceMeters: legs.reduce((sum, l) => sum + l.distanceMeters, 0),
    durationSec: legs.reduce((sum, l) => sum + l.durationSec, 0),
    summary: r.summary || "",
    legs,
    // With optimize: the order Google visits the via points in (indexes into `via`).
    order: r.waypoint_order ?? [],
  };
}

// Driving routes from the Google Directions API.
//
// via: points the route must pass through (the driver's stops), as
// stopovers, so the route goes through every stop and each leg has its own
// time. optimize lets Google put them in the best order (returned as order).
// alternatives: other roads between origin and destination. Google only
// gives alternatives for a route without via points.
// Returns [{ polyline, points, distanceMeters, durationSec, summary, legs, order }].
export async function fetchRoutes(origin, destination, { via = [], alternatives = false, optimize = false } = {}) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) {
    throw new Error("Google Directions API is not configured (missing GOOGLE_MAPS_API_KEY)");
  }

  const url = new URL(DIRECTIONS_URL);
  url.searchParams.set("origin", `${origin.lat},${origin.lng}`);
  url.searchParams.set("destination", `${destination.lat},${destination.lng}`);
  if (via.length) {
    const list = via.map((p) => `${p.lat},${p.lng}`);
    url.searchParams.set("waypoints", [...(optimize ? ["optimize:true"] : []), ...list].join("|"));
  } else if (alternatives) {
    url.searchParams.set("alternatives", "true");
  }
  url.searchParams.set("region", "in");
  url.searchParams.set("key", key);

  const response = await fetch(url);
  const data = await response.json();

  if (data.status !== "OK" || !data.routes?.length) {
    const detail = data.error_message ? ` - ${data.error_message}` : "";
    throw new Error(`Google Directions API error: ${data.status}${detail}`);
  }
  return data.routes.map(shapeRoute);
}

// The main driving route between two points: { polyline, points, distanceMeters, ... }.
export async function fetchRoute(origin, destination, options) {
  return (await fetchRoutes(origin, destination, options))[0];
}
