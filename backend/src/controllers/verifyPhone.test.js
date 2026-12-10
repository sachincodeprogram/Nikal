import { jest } from "@jest/globals";

let decoded;
let takenBy = null;
jest.unstable_mockModule("../config/firebase.js", () => ({
  getFirebaseAdmin: () => ({
    auth: () => ({
      verifyIdToken: async (t) => {
        if (t === "bad") throw new Error("invalid");
        return decoded;
      },
    }),
  }),
}));
jest.unstable_mockModule("../models/User.js", () => ({
  default: { exists: async ({ phone }) => (takenBy === phone ? { _id: "other" } : null) },
  hasVerifiedDrivingLicence: () => false,
}));

const { verifyPhone } = await import("./userController.js");

function call(body, user) {
  return new Promise((resolve) => {
    let code = 200;
    const res = {
      status(c) {
        code = c;
        return res;
      },
      json(b) {
        resolve({ code, body: b });
        return res;
      },
    };
    verifyPhone({ body, user }, res, (err) => resolve({ code: 500, body: err }));
  });
}

const now = () => Math.floor(Date.now() / 1000);
const googleUser = () => ({ _id: "u1", email: "a@b.c", save: async function () {} });

beforeEach(() => {
  decoded = { phone_number: "+919000000009", auth_time: now() };
  takenBy = null;
});

test("saves the number from a fresh OTP token", async () => {
  const user = googleUser();
  const r = await call({ idToken: "ok" }, user);
  expect(r.code).toBe(200);
  expect(user.phone).toBe("+919000000009");
});

test("rejects an invalid token", async () => {
  const r = await call({ idToken: "bad" }, googleUser());
  expect(r.code).toBe(400);
});

test("rejects a token without a phone number", async () => {
  decoded = { email: "a@b.c", auth_time: now() };
  const user = googleUser();
  const r = await call({ idToken: "ok" }, user);
  expect(r.code).toBe(400);
  expect(user.phone).toBeUndefined();
});

test("rejects an old sign-in", async () => {
  decoded.auth_time = now() - 3600;
  const r = await call({ idToken: "ok" }, googleUser());
  expect(r.code).toBe(400);
});

test("refuses a number that belongs to another account", async () => {
  takenBy = "+919000000009";
  const user = googleUser();
  const r = await call({ idToken: "ok" }, user);
  expect(r.code).toBe(409);
  expect(user.phone).toBeUndefined();
});

test("does not replace an already verified number", async () => {
  const user = { ...googleUser(), phone: "+919000000001" };
  const r = await call({ idToken: "ok" }, user);
  expect(r.code).toBe(400);
  expect(user.phone).toBe("+919000000001");
});
