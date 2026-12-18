import Vehicle from "../models/Vehicle.js";
import { notifyAdmins } from "../services/push.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { isStorageUrl } from "../utils/storage.js";

function notifyAdminsOfDocs(user, vehicle) {
  notifyAdmins({
    title: "Gaadi ke documents aaye hain",
    body: `${user.name} ne ${vehicle.make} ${vehicle.model} (${vehicle.plateNo}) ke RC, insurance aur number plate selfie bheje hain.`,
    data: { type: "vehicle_docs_submitted", vehicleId: vehicle._id },
  });
}

const PLATE_SELFIE_MISSING =
  "Please take a selfie with your vehicle, with its number plate clearly visible. (Update the app if you don't see this option.)";

export const createVehicle = asyncHandler(async (req, res) => {
  const { type, make, model, color, plateNo, seats, photo, rcPhoto, insurancePhoto, plateSelfie } = req.body;
  if (!isStorageUrl(rcPhoto) || !isStorageUrl(insurancePhoto)) {
    return res.status(400).json({ message: "RC aur insurance dono ki photo lagao" });
  }
  if (!isStorageUrl(plateSelfie)) {
    return res.status(400).json({ message: PLATE_SELFIE_MISSING });
  }
  const vehicle = await Vehicle.create({
    userId: req.user._id,
    type,
    make,
    model,
    color,
    plateNo,
    seats,
    photo,
    rcPhoto,
    insurancePhoto,
    plateSelfie,
    docsStatus: "pending",
  });
  res.status(201).json(vehicle);
  notifyAdminsOfDocs(req.user, vehicle);
});

// Re-send RC/insurance/plate selfie after a rejection (or for a vehicle added before
// documents were required).
export const updateVehicleDocuments = asyncHandler(async (req, res) => {
  const { rcPhoto, insurancePhoto, plateSelfie } = req.body;
  if (!isStorageUrl(rcPhoto) || !isStorageUrl(insurancePhoto)) {
    return res.status(400).json({ message: "RC aur insurance dono ki photo lagao" });
  }
  if (!isStorageUrl(plateSelfie)) {
    return res.status(400).json({ message: PLATE_SELFIE_MISSING });
  }
  const vehicle = await Vehicle.findOne({ _id: req.params.id, userId: req.user._id });
  if (!vehicle) return res.status(404).json({ message: "Vehicle not found" });
  if (vehicle.verified) return res.status(400).json({ message: "Ye vehicle pehle se verified hai" });

  vehicle.rcPhoto = rcPhoto;
  vehicle.insurancePhoto = insurancePhoto;
  vehicle.plateSelfie = plateSelfie;
  vehicle.docsStatus = "pending";
  vehicle.rejectionReason = undefined;
  await vehicle.save();
  res.json(vehicle);
  notifyAdminsOfDocs(req.user, vehicle);
});

export const getMyVehicles = asyncHandler(async (req, res) => {
  const vehicles = await Vehicle.find({ userId: req.user._id }).sort({ createdAt: -1 });
  res.json(vehicles);
});
