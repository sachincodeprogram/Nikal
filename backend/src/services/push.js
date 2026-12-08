// Push notifications straight through FCM (firebase-admin). The app saves
// its device token as `user.fcmToken` (PUT /users/me). Sending never throws:
// a failed push must not fail the request that triggered it.
import { getFirebaseAdmin } from "../config/firebase.js";
import User from "../models/User.js";

// FCM error codes meaning the token is gone for good (app uninstalled,
// token rolled) — clear it so we stop sending to it.
const DEAD_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

async function sendToTokens(tokens, { title, body, data = {} }) {
  if (tokens.length === 0) return;
  try {
    const result = await getFirebaseAdmin()
      .messaging()
      .sendEachForMulticast({
        tokens,
        notification: { title, body },
        data: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])),
        android: { priority: "high", notification: { channelId: "default" } },
      });
    const dead = tokens.filter((_, i) => DEAD_TOKEN_CODES.has(result.responses[i].error?.code));
    if (dead.length) await User.updateMany({ fcmToken: { $in: dead } }, { $unset: { fcmToken: 1 } });
  } catch (err) {
    console.error("Push failed:", err.message);
  }
}

// Callers fire these without awaiting, so they must never reject.
export async function notifyUser(userId, message) {
  try {
    const user = await User.findById(userId).select("fcmToken");
    if (user?.fcmToken) await sendToTokens([user.fcmToken], message);
  } catch (err) {
    console.error("Push failed:", err.message);
  }
}

export async function notifyAdmins(message) {
  try {
    const admins = await User.find({ isAdmin: true, fcmToken: { $exists: true, $ne: "" } }).select("fcmToken");
    await sendToTokens(
      admins.map((a) => a.fcmToken),
      message
    );
  } catch (err) {
    console.error("Push failed:", err.message);
  }
}
