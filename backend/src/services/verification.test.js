import { isKycComplete, kycMessage, missingKycSteps } from "./verification.js";

describe("missingKycSteps", () => {
  test("KYC needs both mobile OTP and ID verification", () => {
    expect(missingKycSteps({})).toEqual(["phone", "identity"]);
    expect(missingKycSteps({ phone: "+919000000001" })).toEqual(["identity"]);
    expect(missingKycSteps({ kyc: { status: "verified" } })).toEqual(["phone"]);
    expect(missingKycSteps({ phone: "+919000000001", kyc: { status: "verified" } })).toEqual([]);
  });

  test("pending or rejected ID is not enough", () => {
    expect(missingKycSteps({ phone: "+91900", kyc: { status: "pending" } })).toEqual(["identity"]);
    expect(missingKycSteps({ phone: "+91900", kyc: { status: "rejected" } })).toEqual(["identity"]);
  });

  test("isKycComplete", () => {
    expect(isKycComplete({ phone: "+91900", kyc: { status: "verified" } })).toBe(true);
    expect(isKycComplete({ kyc: { status: "verified" } })).toBe(false);
  });
});

describe("kycMessage", () => {
  test("names the missing KYC steps", () => {
    expect(kycMessage(["phone"], "publish a ride")).toBe(
      "For everyone's safety, please complete your KYC (mobile number OTP verification) before you publish a ride."
    );
    expect(kycMessage(["phone", "identity"], "book a ride")).toBe(
      "For everyone's safety, please complete your KYC (mobile number OTP verification and ID verification) before you book a ride."
    );
  });
});
