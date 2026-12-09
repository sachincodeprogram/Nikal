// Extends app.json with values that must not be committed. The Google Maps
// key (Maps SDK for Android) comes from the environment: a local .env file
// for `expo run:android`, or an EAS environment variable for EAS builds.
module.exports = ({ config }) => {
  const androidGoogleMapsApiKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  if (!androidGoogleMapsApiKey) {
    console.warn("GOOGLE_MAPS_ANDROID_API_KEY is not set: maps in the Android build will be blank.");
  }
  return {
    ...config,
    plugins: [...(config.plugins ?? []), ["react-native-maps", { androidGoogleMapsApiKey: androidGoogleMapsApiKey ?? "" }]],
  };
};
