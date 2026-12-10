import { Router } from "express";
import {
  banUser,
  dismissReport,
  getStats,
  getUserDetail,
  unbanUser,
  listBookings,
  listDrivingLicences,
  listVehicles,
  rejectDrivingLicence,
  rejectVehicle,
  verifyDrivingLicence,
  listPayouts,
  listReports,
  listRatings,
  listRides,
  listUsers,
  markPayoutPaid,
  rejectUserKyc,
  resolveReport,
  verifyUser,
  verifyVehicle,
} from "../controllers/adminController.js";
import {
  getPricingSettings,
  listRidePrices,
  updatePricingSettings,
  updateRidePrice,
} from "../controllers/adminPricingController.js";
import { adminOnly, auth } from "../middleware/auth.js";

const router = Router();

router.use(auth, adminOnly);

router.get("/stats", getStats);
router.get("/users", listUsers);
router.get("/users/:id", getUserDetail);
router.patch("/users/:id/unban", unbanUser);
router.patch("/reports/:id/dismiss", dismissReport);
router.patch("/users/:id/verify", verifyUser);
router.patch("/users/:id/reject-kyc", rejectUserKyc);
router.patch("/users/:id/ban", banUser);
router.get("/vehicles", listVehicles);
router.patch("/vehicles/:id/verify", verifyVehicle);
router.patch("/vehicles/:id/reject", rejectVehicle);
router.get("/driving-licences", listDrivingLicences);
router.patch("/users/:id/verify-dl", verifyDrivingLicence);
router.patch("/users/:id/reject-dl", rejectDrivingLicence);

router.get("/rides", listRides);
router.get("/ratings", listRatings);
router.get("/pricing", getPricingSettings);
router.patch("/pricing", updatePricingSettings);
router.get("/pricing/rides", listRidePrices);
router.patch("/rides/:id/price", updateRidePrice);
router.get("/bookings", listBookings);

router.get("/reports", listReports);
router.patch("/reports/:id/resolve", resolveReport);

router.get("/payouts", listPayouts);
router.patch("/payouts/:id/mark-paid", markPayoutPaid);

export default router;
