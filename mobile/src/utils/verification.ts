import { User, Vehicle } from "../types";

// Same rule as the server (backend/src/services/verification.js).
//
// Every member (passenger) needs two steps before searching or booking:
//   1. phone     mobile number verified by OTP
//   2. identity  a government ID + a selfie holding that ID, verified
// A driver also needs, before publishing a ride:
//   3. licence   a verified driving licence
//   4. vehicle   a verified vehicle (RC, insurance, selfie with number plate)
export type KycStep = "phone" | "identity" | "licence" | "vehicle";
export type KycMode = "passenger" | "driver";
// done: verified · review: submitted, our team is checking · rejected: send again · todo: not started
export type StepState = "done" | "review" | "rejected" | "todo";

const PASSENGER_STEPS: KycStep[] = ["phone", "identity"];
const DRIVER_STEPS: KycStep[] = ["phone", "identity", "licence", "vehicle"];

export function stepsFor(mode: KycMode): KycStep[] {
  return mode === "driver" ? DRIVER_STEPS : PASSENGER_STEPS;
}

// The two steps the server checks before search, booking and publishing.
export function missingKycSteps(user: User | null | undefined): KycStep[] {
  const missing: KycStep[] = [];
  if (!user?.phone) missing.push("phone");
  if (user?.kyc?.status !== "verified") missing.push("identity");
  return missing;
}

export function hasVerifiedLicence(user: User | null | undefined) {
  return (
    user?.drivingLicence?.status === "verified" ||
    (user?.kyc?.status === "verified" && user?.kyc?.docType === "driving_license")
  );
}

function fromStatus(status: string | undefined): StepState {
  if (status === "verified") return "done";
  if (status === "pending") return "review";
  if (status === "rejected") return "rejected";
  return "todo";
}

function vehicleState(vehicles: Vehicle[]): StepState {
  if (vehicles.some((v) => v.verified)) return "done";
  if (vehicles.some((v) => v.docsStatus === "pending")) return "review";
  if (vehicles.some((v) => v.docsStatus === "rejected")) return "rejected";
  return "todo";
}

export function stepState(step: KycStep, user: User | null | undefined, vehicles: Vehicle[] = []): StepState {
  switch (step) {
    case "phone":
      return user?.phone ? "done" : "todo";
    case "identity":
      return fromStatus(user?.kyc?.status);
    case "licence":
      return hasVerifiedLicence(user) ? "done" : fromStatus(user?.drivingLicence?.status);
    case "vehicle":
      return vehicleState(vehicles);
  }
}

export type StepStates = Partial<Record<KycStep, StepState>>;

export function stepStates(mode: KycMode, user: User | null | undefined, vehicles: Vehicle[] = []): StepStates {
  const states: StepStates = {};
  for (const step of stepsFor(mode)) states[step] = stepState(step, user, vehicles);
  return states;
}

export function isComplete(states: StepStates) {
  return Object.values(states).every((s) => s === "done");
}

// Nothing left for the user to do: everything is verified or being reviewed.
export function waitingOnReviewOnly(states: StepStates) {
  const values = Object.values(states);
  return !isComplete(states) && values.every((s) => s === "done" || s === "review");
}

export const STEP_INFO: Record<KycStep, { title: string; sub: string }> = {
  phone: { title: "Mobile number", sub: "Quick OTP verification" },
  identity: { title: "Government ID & selfie", sub: "Your ID, and a selfie holding it" },
  licence: { title: "Driving licence", sub: "Front and back photo" },
  vehicle: { title: "Vehicle details", sub: "RC, insurance & a selfie with the number plate" },
};

// True if the server refused because KYC is incomplete.
export function isKycError(err: any): boolean {
  return err?.response?.status === 403 && err?.response?.data?.code === "KYC_REQUIRED";
}
