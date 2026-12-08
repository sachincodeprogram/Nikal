import User from "../models/User.js";
import { faceMatch, verifyDrivingLicence } from "../services/cashfree.js";
import { createDigilockerRequest, getDigilockerStatus } from "../services/digilocker.js";
import { notifyAdmins } from "../services/push.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isStorageUrl } from "../utils/storage.js";

// DigiLocker's own login/consent screen redirects here when it's done — the
// app's WebView intercepts this custom-scheme URL before it actually loads,
// so nothing needs to be hosted at this address.
const DIGILOCKER_REDIRECT_URL = "nikal://digilocker-callback";

const EDITABLE_FIELDS = ["name", "photo", "bio", "gender", "fcmToken", "role"];

export const getMe = asyncHandler(async (req, res) => {
  res.json(req.user);
});

export const updateMe = asyncHandler(async (req, res) => {
  for (const key of EDITABLE_FIELDS) {
    if (key in req.body) req.user[key] = req.body[key];
  }
  // One phone, one account: if another account last used this device, stop
  // sending that account's notifications here.
  if (req.body.fcmToken) {
    await User.updateMany(
      { _id: { $ne: req.user._id }, fcmToken: req.body.fcmToken },
      { $unset: { fcmToken: 1 } }
    );
  }
  await req.user.save();
  res.json(req.user);
});

// Instant DL verification is offered only once Cashfree keys are set, so
// the app can run on manual (admin-reviewed) KYC alone until then.
export function instantKycEnabled() {
  return Boolean(process.env.CASHFREE_CLIENT_ID && process.env.CASHFREE_CLIENT_SECRET);
}

export const getKycOptions = (req, res) => {
  res.json({ instantKyc: instantKycEnabled() });
};

export const submitKyc = asyncHandler(async (req, res) => {
  const { docType, docPhoto, docPhotoBack, selfie } = req.body;
  let docNumber = String(req.body.docNumber ?? "").replace(/\s/g, "").toUpperCase();
  if (!docType || !docNumber || !isStorageUrl(docPhoto) || !isStorageUrl(selfie)) {
    return res.status(400).json({ message: "Document type, number, document photo aur selfie zaroori hain" });
  }
  if (docPhotoBack !== undefined && docPhotoBack !== null && !isStorageUrl(docPhotoBack)) {
    return res.status(400).json({ message: "Document ki peeche ki photo dobara lagao" });
  }
  if (req.user.kyc?.status === "verified") {
    return res.status(400).json({ message: "Already verified" });
  }
  // The law limits who may keep full Aadhaar numbers — store only the last 4.
  if (docType === "aadhaar") {
    if (!/^\d{12}$/.test(docNumber)) {
      return res.status(400).json({ message: "Aadhaar number 12 digit ka hona chahiye" });
    }
    docNumber = `XXXXXXXX${docNumber.slice(-4)}`;
  }

  req.user.kyc = {
    docType,
    docNumber,
    docPhoto,
    docPhotoBack: docPhotoBack || undefined,
    selfie,
    status: "pending",
    rejectionReason: undefined,
    submittedAt: new Date(),
    // Keep the paid-attempt count, or a manual submit would reset the cap.
    autoAttempts: req.user.kyc?.autoAttempts ?? 0,
  };
  await req.user.save();
  res.json(req.user);
  notifyAdmins({
    title: "Nayi KYC aayi hai",
    body: `${req.user.name} ne KYC documents bheje hain — review karo.`,
    data: { type: "kyc_submitted", userId: req.user._id },
  });
});

export const submitDrivingLicence = asyncHandler(async (req, res) => {
  const number = String(req.body.number ?? "").replace(/[\s-]/g, "").toUpperCase();
  const { photo, photoBack } = req.body;
  if (!/^[A-Z0-9]{8,20}$/.test(number)) {
    return res.status(400).json({ message: "Driving licence number sahi daalo" });
  }
  if (!isStorageUrl(photo) || !isStorageUrl(photoBack)) {
    return res.status(400).json({ message: "Licence ke aage aur peeche dono ki photo lagao" });
  }
  if (req.user.drivingLicence?.status === "verified") {
    return res.status(400).json({ message: "Driving licence pehle se verified hai" });
  }

  req.user.drivingLicence = { number, photo, photoBack, status: "pending", submittedAt: new Date() };
  await req.user.save();
  res.json(req.user);
  notifyAdmins({
    title: "Naya driving licence aaya hai",
    body: `${req.user.name} ne driving licence bheja hai — review karo.`,
    data: { type: "dl_submitted", userId: req.user._id },
  });
});

export const startDigilockerKyc = asyncHandler(async (req, res) => {
  if (req.user.kyc?.status === "verified") {
    return res.status(400).json({ message: "Already verified" });
  }

  const request = await createDigilockerRequest(DIGILOCKER_REDIRECT_URL);
  req.user.kyc.status = "pending";
  req.user.kyc.digilockerRequestId = request.id;
  await req.user.save();
  res.json({ url: request.url, id: request.id });
});

export const confirmDigilockerKyc = asyncHandler(async (req, res) => {
  const { id } = req.body;
  if (!id || id !== req.user.kyc?.digilockerRequestId) {
    return res.status(400).json({ message: "No matching DigiLocker request for this user" });
  }

  const status = await getDigilockerStatus(id);
  if (status.status !== "authenticated") {
    req.user.kyc.status = "rejected";
    req.user.kyc.rejectionReason = "DigiLocker consent was not completed";
    await req.user.save();
    return res.status(400).json({ message: "DigiLocker verification wasn't completed" });
  }

  req.user.isVerified = true;
  req.user.kyc.status = "verified";
  req.user.kyc.docType = "aadhaar";
  req.user.kyc.docNumber = status.digilockerUserDetails?.digilockerId;
  req.user.kyc.rejectionReason = undefined;
  await req.user.save();
  res.json(req.user);
});

// Each attempt costs a paid Cashfree call (licence check + face match), so
// cap them; past this the user can still use manual document upload.
const MAX_AUTO_KYC_ATTEMPTS = 5;

export const verifyDrivingLicenceKyc = asyncHandler(async (req, res) => {
  const dlNumber = String(req.body.dlNumber ?? "").replace(/[\s-]/g, "").toUpperCase();
  const { dob, selfie } = req.body;

  if (!/^[A-Z0-9]{8,20}$/.test(dlNumber)) {
    return res.status(400).json({ message: "Driving licence number sahi daalo" });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob ?? "")) {
    return res.status(400).json({ message: "Date of birth sahi daalo" });
  }
  if (!isStorageUrl(selfie)) {
    return res.status(400).json({ message: "Selfie lo" });
  }
  if (!instantKycEnabled()) {
    return res.status(503).json({ message: "Instant verification abhi band hai. Manual KYC kar do." });
  }
  if (req.user.kyc?.status === "verified") {
    return res.status(400).json({ message: "Already verified" });
  }
  if ((req.user.kyc?.autoAttempts ?? 0) >= MAX_AUTO_KYC_ATTEMPTS) {
    return res.status(429).json({
      message: "Instant verification ki limit khatam ho gayi. Neeche manual document upload kar do.",
    });
  }

  const taken = await User.exists({
    _id: { $ne: req.user._id },
    "kyc.status": "verified",
    "kyc.docType": "driving_license",
    "kyc.docNumber": dlNumber,
  });
  if (taken) {
    return res.status(409).json({ message: "Ye driving licence pehle se kisi aur account se verified hai" });
  }

  req.user.kyc.autoAttempts = (req.user.kyc.autoAttempts ?? 0) + 1;
  await req.user.save();

  const verificationId = `${req.user._id}-${Date.now()}`;
  let dl;
  let match;
  try {
    dl = await verifyDrivingLicence(`dl-${verificationId}`, dlNumber, dob);
    if (dl.status !== "VALID") {
      return res.status(400).json({ message: "Licence number aur date of birth record se match nahi hue" });
    }
    const licencePhoto = dl.details_of_driving_licence?.photo;
    if (!licencePhoto) {
      return res.status(400).json({
        message: "Licence record me photo nahi mili, isliye selfie match nahi ho saki. Manual upload kar do.",
      });
    }
    match = await faceMatch(`fm-${verificationId}`, licencePhoto, selfie);
  } catch (err) {
    console.error("Cashfree KYC failed:", err.message);
    return res.status(502).json({ message: "Verification service abhi kaam nahi kar rahi. Thodi der baad try karo." });
  }

  if (match.status === "MULTIPLE_FACE_DETECTED") {
    return res.status(400).json({ message: "Selfie me sirf aapka chehra hona chahiye. Dobara selfie lo." });
  }
  if (match.face_match_result !== "YES") {
    return res.status(400).json({ message: "Selfie licence ki photo se match nahi hui. Achhi roshni me dobara selfie lo." });
  }

  req.user.isVerified = true;
  req.user.kyc.status = "verified";
  req.user.kyc.docType = "driving_license";
  req.user.kyc.docNumber = dlNumber;
  req.user.kyc.docPhoto = undefined;
  req.user.kyc.docPhotoBack = undefined;
  req.user.kyc.selfie = selfie;
  req.user.kyc.verifiedVia = "cashfree_dl";
  req.user.kyc.verifiedName = dl.details_of_driving_licence?.name;
  req.user.kyc.rejectionReason = undefined;
  req.user.kyc.submittedAt = new Date();
  await req.user.save();
  res.json(req.user);
});

export const blockUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (id === req.user._id.toString()) {
    return res.status(400).json({ message: "You can't block yourself" });
  }
  await User.updateOne({ _id: req.user._id }, { $addToSet: { blocked: id } });
  res.json({ ok: true });
});

export const unblockUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  await User.updateOne({ _id: req.user._id }, { $pull: { blocked: id } });
  res.json({ ok: true });
});
