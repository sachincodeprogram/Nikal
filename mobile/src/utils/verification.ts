import { Alert } from "react-native";
import { User } from "../types";

// Same rule as the server (backend/src/services/verification.js). KYC has
// two steps and is complete only when both are done:
//   1. mobile number verified by OTP
//   2. ID verified
// Passengers need complete KYC to book; drivers need it to publish.
export type KycStep = "phone" | "identity";

export function missingKycSteps(user: User | null | undefined): KycStep[] {
  const missing: KycStep[] = [];
  if (!user?.phone) missing.push("phone");
  if (user?.kyc?.status !== "verified") missing.push("identity");
  return missing;
}

const STEPS: Record<KycStep, string> = {
  phone: "Step 1: Verify your mobile number with OTP",
  identity: "Step 2: Complete your ID verification",
};

// Explains which KYC steps are left and offers to open the Profile screen.
export function promptKyc(missing: KycStep[], action: string, openProfile: () => void) {
  const steps = missing.map((m) => `• ${STEPS[m]}`).join("\n");
  Alert.alert(
    "Complete your KYC",
    `For everyone's safety, KYC must be completed before you ${action}. Still pending:\n\n${steps}`,
    [
      { text: "Not now", style: "cancel" },
      { text: "Complete KYC", onPress: openProfile },
    ]
  );
}

// True if the server refused because KYC is incomplete; shows the prompt.
export function handleKycError(err: any, action: string, openProfile: () => void): boolean {
  const data = err?.response?.data;
  if (err?.response?.status === 403 && data?.code === "KYC_REQUIRED") {
    promptKyc(data.missing ?? [], action, openProfile);
    return true;
  }
  return false;
}
