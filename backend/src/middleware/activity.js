import User from "../models/User.js";

// For the admin panel: when each user last used the app, and on which phone
// and app version. The mobile app sends these headers with every request
// (see mobile/src/api/client.ts); the admin website sends none.
const DEVICE_HEADERS = {
  platform: "x-platform",
  osVersion: "x-os-version",
  model: "x-device-model",
  appVersion: "x-app-version",
  appBuild: "x-app-build",
};

// Saving on every request would mean a database write per API call, so the
// "last active" time is only refreshed once it is this old.
export const ACTIVE_EVERY_MS = 5 * 60 * 1000;

const clean = (v) => (typeof v === "string" ? v.trim().slice(0, 60) : "");

// The device fields sent with this request that differ from what is stored.
export function deviceChanges(req, user) {
  const changes = {};
  for (const [field, header] of Object.entries(DEVICE_HEADERS)) {
    const value = clean(req.headers?.[header]);
    if (value && value !== user.device?.[field]) changes[`device.${field}`] = value;
  }
  return changes;
}

// The update to save for this request, or null when nothing is due.
export function activityUpdate(req, user, now = new Date()) {
  const changes = deviceChanges(req, user);
  const last = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
  if (now.getTime() - last >= ACTIVE_EVERY_MS) changes.lastActiveAt = now;
  return Object.keys(changes).length ? changes : null;
}

// Fire-and-forget: never slows down or fails the request it rides on.
export function trackActivity(req, user) {
  try {
    const update = activityUpdate(req, user);
    if (!update) return;
    Promise.resolve(User.updateOne({ _id: user._id }, { $set: update })).catch(() => {});
  } catch {
    // tracking is best-effort
  }
}
