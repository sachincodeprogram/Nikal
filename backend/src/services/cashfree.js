// Cashfree Secure ID — Driving Licence verification against the government
// (Sarathi) record, plus a face match between the licence photo and a live
// selfie, so a user can't verify with someone else's licence number.
// API reference: https://www.cashfree.com/docs/api-reference/vrs/getting-started
//
// Cashfree requires the caller's IP to be whitelisted (sandbox and
// production) in the Secure ID dashboard > Two-Factor Authentication.

const BASE_URL = process.env.CASHFREE_VRS_BASE_URL || "https://sandbox.cashfree.com/verification";

function authHeaders() {
  return {
    "x-client-id": process.env.CASHFREE_CLIENT_ID,
    "x-client-secret": process.env.CASHFREE_CLIENT_SECRET,
  };
}

async function cashfreeFetch(path, { headers, ...options }) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: { ...authHeaders(), ...headers },
  });
  const raw = await res.text();
  let data = {};
  try {
    data = JSON.parse(raw);
  } catch {
    // non-JSON body (proxy/WAF error page) — surfaced raw below.
  }
  if (!res.ok) {
    const detail = data?.message || raw.slice(0, 300) || "no response body";
    const err = new Error(`Cashfree request failed (${res.status}${data?.code ? `, ${data.code}` : ""}): ${detail}`);
    // Not `err.status`: the error handler would pass Cashfree's 401/403
    // straight to the app, which reads a 401 as "your session expired".
    err.cashfreeStatus = res.status;
    err.cashfreeCode = data?.code;
    throw err;
  }
  return data;
}

// `dob` must be YYYY-MM-DD. Resolves to Cashfree's response: `status` is
// "VALID" or "INVALID"; holder details are in `details_of_driving_licence`
// (its `photo` is a pre-signed URL that expires in 24h).
export function verifyDrivingLicence(verificationId, dlNumber, dob) {
  return cashfreeFetch("/driving-license", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ verification_id: verificationId, dl_number: dlNumber, dob }),
  });
}

async function downloadImage(url, label) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download ${label} (${res.status})`);
  const type = res.headers.get("content-type") || "image/jpeg";
  return new Blob([await res.arrayBuffer()], { type });
}

// Compares two faces given as image URLs. Resolves to Cashfree's response:
// `face_match_result` is "YES" or "NO", `face_match_score` is 0–1, and
// `status` may be "MULTIPLE_FACE_DETECTED".
export async function faceMatch(verificationId, firstImageUrl, secondImageUrl) {
  const [first, second] = await Promise.all([
    downloadImage(firstImageUrl, "licence photo"),
    downloadImage(secondImageUrl, "selfie"),
  ]);
  const form = new FormData();
  form.append("verification_id", verificationId);
  form.append("first_image", first, "licence.jpg");
  form.append("second_image", second, "selfie.jpg");
  // fetch sets the multipart Content-Type (with boundary) itself.
  return cashfreeFetch("/face-match", { method: "POST", body: form });
}
