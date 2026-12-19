import { autocompletePlaces, getPlaceDetails, reverseGeocode } from "../services/places.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const searchPlaces = asyncHandler(async (req, res) => {
  const input = req.query.input?.trim();
  if (!input || input.length < 3) {
    return res.json([]);
  }
  const predictions = await autocompletePlaces(input);
  res.json(predictions);
});

export const getPlace = asyncHandler(async (req, res) => {
  const { placeId } = req.query;
  if (!placeId) {
    return res.status(400).json({ message: "placeId is required" });
  }
  const place = await getPlaceDetails(placeId);
  res.json(place);
});

export const reversePlace = asyncHandler(async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ message: "lat and lng are required numbers" });
  }
  res.json(await reverseGeocode(lat, lng));
});
