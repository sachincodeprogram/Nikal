import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";
import * as Application from "expo-application";
import { Platform } from "react-native";

export const API_BASE_URL = "https://nikal-lapx.onrender.com";

// Which phone and app version a request comes from, so support can see it in
// the admin panel (never shown to other users).
const deviceModel = (Platform.constants as { Model?: string } | undefined)?.Model;
const deviceHeaders: Record<string, string> = {
  "X-Platform": Platform.OS,
  "X-OS-Version": String(Platform.Version),
  ...(deviceModel ? { "X-Device-Model": deviceModel } : {}),
  ...(Application.nativeApplicationVersion ? { "X-App-Version": Application.nativeApplicationVersion } : {}),
  ...(Application.nativeBuildVersion ? { "X-App-Build": Application.nativeBuildVersion } : {}),
};

export const api = axios.create({ baseURL: API_BASE_URL, headers: deviceHeaders });

const TOKEN_KEY = "nikal_auth_token";

export async function setAuthToken(token: string | null) {
  if (token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    await AsyncStorage.removeItem(TOKEN_KEY);
    delete api.defaults.headers.common.Authorization;
  }
}

export async function loadStoredToken(): Promise<string | null> {
  const token = await AsyncStorage.getItem(TOKEN_KEY);
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  return token;
}
